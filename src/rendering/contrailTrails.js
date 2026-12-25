// contrailTrails.js
// TODO: FEAT-9477cb920f3d4ce88a415cbda99849ca
// Decorative condensation trails behind the existing jet map sprites
// (F-22 Raptor and F-35). Presentation-only and client-local: the renderer
// samples already-rendered jet poses into a bounded ring buffer per aircraft
// and strokes smooth fading segments beneath the aircraft artwork.
//
// Nothing here writes to gameState, saves, replays or the network, and no
// flight, targeting, weapons, damage, pathfinding or tactical behaviour is
// touched. Only already-visible local-owner poses are read. Disabling the setting clears the whole
// history and renders nothing; the trail length setting bounds the ring.

import { TILE_SIZE } from '../config.js'
import { getStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'
import { addMapReplacedListener } from './prepared/mapMutationNotifier.js'

// The jet map sprites that carry contrails (f22ImageRenderer.js,
// f35ImageRenderer.js). Helicopters and transports keep their existing art.
export const CONTRAIL_JET_TYPES = new Set(['f22Raptor', 'f35'])

// Spatial emission step and dissolution time of one trail point.
export const CONTRAIL_POINT_STEP_PX = 14
export const CONTRAIL_POINT_LIFETIME_MS = 5200
// Hard memory bounds: fixed ring per aircraft and a capped aircraft count.
export const CONTRAIL_MAX_POINTS_PER_UNIT = 64
export const CONTRAIL_MAX_TRAIL_UNITS = 32
// A jump larger than this (respawn, load, network snap) restarts the trail
// instead of drawing a line across the map. The bound stays far above any
// single-frame flight step (top jet speed at maximum simulation speed), so
// laggy frames never cut a false teleport.
export const CONTRAIL_TELEPORT_PX = TILE_SIZE * 4

export const CONTRAIL_MIN_LENGTH_TILES = 2
export const CONTRAIL_MAX_LENGTH_TILES = 24
export const DEFAULT_CONTRAIL_LENGTH_TILES = 8

// Sprite lift offset applied by the unit renderer to f22/f35 artwork.
const CONTRAIL_LIFT_FACTOR = 0.4
// Bounds the worst-case work of one very fast (accelerated) simulation frame.
const CONTRAIL_MAX_EMISSIONS_PER_FRAME = 12
// Stroke styles are precomputed once; per-frame rendering never allocates.
const CONTRAIL_ALPHA_LEVELS = 24
const CONTRAIL_MAX_ALPHA = 0.5
const CONTRAIL_WIDTH_NEAR_PX = 4.25
const CONTRAIL_WIDTH_FAR_PX = 1.25
const CONTRAIL_VIEW_MARGIN_PX = CONTRAIL_WIDTH_NEAR_PX + 8
// Points keep full opacity until this fraction of their lifetime has passed,
// then dissolve with a smoothstep so the tail never pops out of existence.
const CONTRAIL_AGE_FADE_START = 0.55

// Settings persist like the other presentation settings (track marks).
const KEY_ENABLED = 'rts_contrail_trails_enabled'
const KEY_LENGTH = 'rts_contrail_trail_length_tiles'

export const contrailTrailSettings = {
  enabled: true,
  lengthTiles: DEFAULT_CONTRAIL_LENGTH_TILES
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value))
}

function smoothstep(value) {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

function clampLengthTiles(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return DEFAULT_CONTRAIL_LENGTH_TILES
  return Math.max(CONTRAIL_MIN_LENGTH_TILES, Math.min(CONTRAIL_MAX_LENGTH_TILES, Math.round(numeric)))
}

export function loadContrailTrailSettings() {
  try {
    const enabled = getStoredItem(KEY_ENABLED)
    if (enabled !== null) contrailTrailSettings.enabled = enabled !== 'false'
    const length = getStoredItem(KEY_LENGTH)
    if (length !== null) contrailTrailSettings.lengthTiles = clampLengthTiles(length)
  } catch (error) {
    window.logger?.warn?.('Failed to load contrail trail settings:', error)
  }
  if (!contrailTrailSettings.enabled) contrailTrails.clear()
  return contrailTrailSettings
}

function persist(key, value) {
  try { setStoredItem(key, String(value)) } catch (error) { window.logger?.warn?.('Failed to save contrail trail setting:', error) }
}

/** Ring capacity implied by the configured trail length, always bounded. */
export function getContrailMaxPoints(settings = contrailTrailSettings) {
  const points = Math.round((clampLengthTiles(settings.lengthTiles) * TILE_SIZE) / CONTRAIL_POINT_STEP_PX) + 1
  return Math.max(2, Math.min(CONTRAIL_MAX_POINTS_PER_UNIT, points))
}

export function setContrailTrailsEnabled(enabled) {
  contrailTrailSettings.enabled = Boolean(enabled)
  persist(KEY_ENABLED, contrailTrailSettings.enabled)
  // Disabling removes the effect cleanly: no history, no strokes.
  if (!contrailTrailSettings.enabled) contrailTrails.clear()
}

export function setContrailTrailLengthTiles(tiles) {
  contrailTrailSettings.lengthTiles = clampLengthTiles(tiles)
  persist(KEY_LENGTH, contrailTrailSettings.lengthTiles)
  const maxPoints = getContrailMaxPoints()
  for (const state of contrailTrails.values()) state.trimTo(maxPoints)
}

/** Stylised 0..1 intensity of one trail point; 0 once fully dissolved. */
export function getContrailPointAlpha(ageMs, tailProgress) {
  if (!Number.isFinite(ageMs) || ageMs >= CONTRAIL_POINT_LIFETIME_MS) return 0
  const ageRatio = Math.max(0, ageMs) / CONTRAIL_POINT_LIFETIME_MS
  const ageFade = ageRatio <= CONTRAIL_AGE_FADE_START
    ? 1
    : smoothstep((1 - ageRatio) / (1 - CONTRAIL_AGE_FADE_START))
  return smoothstep(tailProgress) * ageFade
}

// ---------------------------------------------------------------------------
// Bounded presentation history

class ContrailTrailState {
  constructor(id) {
    this.id = id
    this.xs = new Float32Array(CONTRAIL_MAX_POINTS_PER_UNIT)
    this.ys = new Float32Array(CONTRAIL_MAX_POINTS_PER_UNIT)
    this.lifts = new Float32Array(CONTRAIL_MAX_POINTS_PER_UNIT)
    this.births = new Float64Array(CONTRAIL_MAX_POINTS_PER_UNIT)
    this.head = 0 // next write slot
    this.count = 0
    this.hasAnchor = false
    this.lastX = 0
    this.lastY = 0
    this.lastLift = 0
    this.seenAt = 0
  }

  /** Slot index of the i-th oldest point (0 = oldest). Ring order == birth order. */
  slotAt(i) {
    return (this.head - this.count + i + CONTRAIL_MAX_POINTS_PER_UNIT) % CONTRAIL_MAX_POINTS_PER_UNIT
  }

  add(x, y, lift, now) {
    const slot = this.head
    this.xs[slot] = x
    this.ys[slot] = y
    this.lifts[slot] = lift
    this.births[slot] = now
    this.head = (this.head + 1) % CONTRAIL_MAX_POINTS_PER_UNIT
    if (this.count < CONTRAIL_MAX_POINTS_PER_UNIT) this.count++
  }

  /** Oldest points sit at the ring tail; shrinking the window drops them. */
  dropOldest(n) {
    this.count = Math.max(0, this.count - Math.min(n, this.count))
  }

  trimTo(maxPoints) {
    if (this.count > maxPoints) this.dropOldest(this.count - maxPoints)
  }

  emit(x, y, lift, now, maxPoints) {
    if (this.count >= maxPoints) this.dropOldest(1)
    this.add(x, y, lift, now)
  }

  expire(now) {
    if (this.count === 0) return
    let expired = 0
    while (expired < this.count && now - this.births[this.slotAt(expired)] >= CONTRAIL_POINT_LIFETIME_MS) expired++
    if (expired > 0) this.dropOldest(expired)
    if (this.count === 0) this.hasAnchor = false
  }

  clear() {
    this.head = 0
    this.count = 0
    this.hasAnchor = false
  }
}

export const contrailTrails = new Map()
let trailFrameStamp = 0
let visibleOwner = null
let lastSampleTime = null

/** Drop every stored trail. Called on each whole-map replacement. */
export function clearContrailTrails() {
  contrailTrails.clear()
  trailFrameStamp = 0
  visibleOwner = null
  lastSampleTime = null
}

addMapReplacedListener(clearContrailTrails)

function evictLeastRecentlySeen() {
  let oldestId = null
  let oldestStamp = Infinity
  for (const [id, state] of contrailTrails) {
    if (state.seenAt < oldestStamp) {
      oldestStamp = state.seenAt
      oldestId = id
    }
  }
  if (oldestId !== null) contrailTrails.delete(oldestId)
}

function isContrailJet(unit) {
  if (!unit || !CONTRAIL_JET_TYPES.has(unit.type) || typeof unit.id !== 'string' || !unit.id ||
    !Number.isFinite(unit.x) || !Number.isFinite(unit.y)) return false
  // Only true flight states emit; takeoff rolls and landing approaches stay
  // clean, and a trail dissolves on its own after touchdown.
  if (unit.flightState !== 'airborne') return false
  if (unit.health !== undefined && unit.health <= 0) return false
  return true
}

function sampleJetTrail(unit, now, maxPoints) {
  const centerX = unit.x + TILE_SIZE / 2
  const centerY = unit.y + TILE_SIZE / 2
  const lift = (Number.isFinite(unit.altitude) ? unit.altitude : 0) * CONTRAIL_LIFT_FACTOR
  let state = contrailTrails.get(unit.id)
  if (!state) {
    if (contrailTrails.size >= CONTRAIL_MAX_TRAIL_UNITS) evictLeastRecentlySeen()
    state = new ContrailTrailState(unit.id)
    contrailTrails.set(unit.id, state)
  }
  state.seenAt = trailFrameStamp
  const jumped = state.hasAnchor && Math.hypot(centerX - state.lastX, centerY - state.lastY) > CONTRAIL_TELEPORT_PX
  if (!state.hasAnchor || jumped) {
    // Spawn, load, respawn or network snap: restart without a connecting line.
    state.clear()
    state.hasAnchor = true
    state.lastX = centerX
    state.lastY = centerY
    state.lastLift = lift
    state.emit(centerX, centerY, lift, now, maxPoints)
    return
  }
  let emissions = CONTRAIL_MAX_EMISSIONS_PER_FRAME
  while (emissions-- > 0) {
    const dx = centerX - state.lastX
    const dy = centerY - state.lastY
    const dist = Math.hypot(dx, dy)
    if (dist < CONTRAIL_POINT_STEP_PX) break
    const scale = CONTRAIL_POINT_STEP_PX / dist
    state.lastX += dx * scale
    state.lastY += dy * scale
    state.lastLift += (lift - state.lastLift) * scale
    state.emit(state.lastX, state.lastY, state.lastLift, now, maxPoints)
  }
}

/**
 * Feed the current visible local-owner jet poses into the bounded history and dissolve
 * aged points. Reads unit poses only; never mutates a unit or game state.
 * Called once per rendered frame with simulation time, so pausing freezes
 * trails together with the rest of the simulation.
 */
export function updateContrailTrails(units, now, owner) {
  if (!contrailTrailSettings.enabled) return
  const normalizedOwner = owner === 'player' ? 'player1' : owner
  if (typeof normalizedOwner !== 'string' || !normalizedOwner) { clearContrailTrails(); return }
  const time = Number.isFinite(now) ? now : 0
  if (normalizedOwner !== visibleOwner || (lastSampleTime !== null && time < lastSampleTime)) clearContrailTrails()
  visibleOwner = normalizedOwner
  lastSampleTime = time
  if (Array.isArray(units) && units.length > 0) {
    trailFrameStamp++
    const maxPoints = getContrailMaxPoints()
    for (let i = 0; i < units.length; i++) {
      const unit = units[i]
      if (!isContrailJet(unit) || (unit.owner === 'player' ? 'player1' : unit.owner) !== normalizedOwner) continue
      sampleJetTrail(unit, time, maxPoints)
    }
  }
  // Trails of jets that stopped sampling (landed, destroyed) keep dissolving.
  for (const state of contrailTrails.values()) state.expire(time)
}

// ---------------------------------------------------------------------------
// Rendering

const CONTRAIL_STYLES = []
for (let level = 0; level <= CONTRAIL_ALPHA_LEVELS; level++) {
  CONTRAIL_STYLES.push(`rgba(245, 250, 255, ${((level / CONTRAIL_ALPHA_LEVELS) * CONTRAIL_MAX_ALPHA).toFixed(4)})`)
}

function quantizedTrailWidth(tailProgress) {
  const width = CONTRAIL_WIDTH_FAR_PX + (CONTRAIL_WIDTH_NEAR_PX - CONTRAIL_WIDTH_FAR_PX) * tailProgress
  return Math.round(width * 4) / 4
}

/**
 * Stroke the stylised trails beneath the aircraft artwork. Segments fully
 * outside the viewport are culled; stroke styles come from a bounded cache so
 * the per-frame pass performs no allocation and no shadow/blur raster work.
 */
export function renderContrailTrails(ctx, scrollOffset, viewWidth, viewHeight, now) {
  if (!contrailTrailSettings.enabled || contrailTrails.size === 0) return
  const time = Number.isFinite(now) ? now : 0
  const margin = CONTRAIL_VIEW_MARGIN_PX
  const left = -margin
  const top = -margin
  const right = (Number.isFinite(viewWidth) ? viewWidth : 0) + margin
  const bottom = (Number.isFinite(viewHeight) ? viewHeight : 0) + margin
  const scrollX = scrollOffset?.x || 0
  const scrollY = scrollOffset?.y || 0
  ctx.save()
  // Butt ends avoid doubled translucent caps at every sampled point.
  ctx.lineCap = 'butt'
  ctx.lineJoin = 'round'
  for (const state of contrailTrails.values()) {
    if (state.count < 2) continue
    const oldest = state.slotAt(0)
    let previousX = state.xs[oldest] - scrollX
    let previousY = state.ys[oldest] - scrollY - state.lifts[oldest]
    for (let i = 1; i < state.count; i++) {
      const slot = state.slotAt(i)
      const x = state.xs[slot] - scrollX
      const y = state.ys[slot] - scrollY - state.lifts[slot]
      const segmentVisible =
        (x >= left && x <= right && y >= top && y <= bottom) ||
        (previousX >= left && previousX <= right && previousY >= top && previousY <= bottom)
      if (segmentVisible) {
        const tailProgress = i / (state.count - 1)
        const intensity = getContrailPointAlpha(time - state.births[slot], tailProgress)
        if (intensity > 0.004) {
          ctx.strokeStyle = CONTRAIL_STYLES[Math.round(intensity * CONTRAIL_ALPHA_LEVELS)]
          ctx.lineWidth = quantizedTrailWidth(tailProgress)
          ctx.beginPath()
          ctx.moveTo(previousX, previousY)
          ctx.lineTo(x, y)
          ctx.stroke()
        }
      }
      previousX = x
      previousY = y
    }
  }
  ctx.restore()
}

export function resetContrailTrailsForTests() {
  clearContrailTrails()
  contrailTrailSettings.enabled = true
  contrailTrailSettings.lengthTiles = DEFAULT_CONTRAIL_LENGTH_TILES
}

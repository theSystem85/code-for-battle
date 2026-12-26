import { FIRE_DAMAGE_PER_SECOND, FIRE_EXTINGUISH_SECONDS, TILE_SIZE } from '../config.js'
import { getNavalRenderLengthTiles, isNavalUnitType } from '../utils/navalUtils.js'
import { isCrewlessOffline, isCrewlessUpgrading } from './crewlessRetrofits.js'
import { isReturningForSupplies, normalizeServiceOwner } from './serviceUnitIndex.js'
import { isMultiplayerActive } from '../pwa/liveUpdate.js'

// Fictional status only: no projectile, attack, terrain ignition or real
// vessel/fuel models. One episode per red-health crossing, bounded to 30 s.
export const NAVAL_FIRE_DURATION_MS = 30000
export const NAVAL_FIRE_NEXT_SEGMENT_MS = 2000
const MAX_SEGMENTS = 5

// The status is a local-only game feature. No remote state, replay,
// connected guest, map editor, or spectator integration is implied.
export function isLocalNavalFireScope(state) {
  const session = state?.multiplayerSession
  return Boolean(state?.gameStarted === true && !isMultiplayerActive(state) &&
    !state.replayMode && !state.replay?.recordingActive && !state.mapEditMode && !state.isSpectator &&
    (!session || (session.localRole === 'host' && session.isRemote !== true && session.status === 'idle')))
}

export function isSurfaceFireEligible(unit) {
  return Boolean(unit && unit.health > 0 && isNavalUnitType(unit.type) && !unit.factoryExit &&
    !unit.embarkedOnId && (unit.type !== 'submarine' || !unit.depthState || unit.depthState === 'surfaced'))
}

export function navalFireSegmentCount(unit) {
  return Math.min(MAX_SEGMENTS, Math.max(1, Math.floor(getNavalRenderLengthTiles(unit.type) / 2)))
}

export function navalFireActiveMask(unit, now) {
  if (!isSurfaceFireEligible(unit) || !Number.isFinite(unit.navalFireStartedAt)) return 0
  const age = now - unit.navalFireStartedAt
  if (age < 0 || age >= NAVAL_FIRE_DURATION_MS) return 0
  const count = Math.min(navalFireSegmentCount(unit), 1 + Math.floor(age / NAVAL_FIRE_NEXT_SEGMENT_MS))
  return ((1 << count) - 1) & ~(unit.navalFireClearedMask || 0)
}

function resetEpisode(unit) {
  unit.navalFireStartedAt = null
  unit.navalFireClearedMask = 0
  unit.navalFireSuppressionMs = 0
}

export function readNavalFireState(unit) {
  if (!isNavalUnitType(unit.type)) return {}
  return {
    navalFireStartedAt: Number.isFinite(unit.navalFireStartedAt) ? unit.navalFireStartedAt : null,
    navalFireEpisodeSeen: unit.navalFireEpisodeSeen === true,
    navalFireClearedMask: (unit.navalFireClearedMask | 0) & ((1 << navalFireSegmentCount(unit)) - 1),
    navalFireSuppressionMs: Math.max(0, Math.min(FIRE_EXTINGUISH_SECONDS * 1000, Number(unit.navalFireSuppressionMs) || 0))
  }
}

// Save only the local game state, never carry an earlier local episode into
// a host/peer save after joining another game mode.
export function serializeLocalNavalFireState(unit, state) {
  return isLocalNavalFireScope(state) ? readNavalFireState(unit) : {}
}

// 60Hz: one O(units) scan, no spatial/weapon queries, no allocations in the
// normal per-unit path. At most five virtual segments per active ship.
export function updateNavalFireStatuses(units, state, delta) {
  const seconds = Math.max(0, delta) / 1000
  if (!seconds || !isLocalNavalFireScope(state)) return
  const now = state.simulationTime || 0
  for (const unit of units) {
    if (!isNavalUnitType(unit?.type)) continue
    if (!isSurfaceFireEligible(unit)) {
      if (Number.isFinite(unit.navalFireStartedAt)) resetEpisode(unit)
      continue
    }
    const ratio = unit.health / unit.maxHealth
    if (ratio > 0.25) unit.navalFireEpisodeSeen = false
    if (ratio >= 1 && Number.isFinite(unit.navalFireStartedAt)) resetEpisode(unit)
    if (ratio <= 0.25 && !unit.navalFireEpisodeSeen) {
      unit.navalFireEpisodeSeen = true
      if (!Number.isFinite(unit.navalFireStartedAt)) {
        unit.navalFireStartedAt = now
        unit.navalFireClearedMask = 0
        unit.navalFireSuppressionMs = 0
      }
    }
    if (!Number.isFinite(unit.navalFireStartedAt)) continue
    const active = navalFireActiveMask(unit, now)
    if (!active) {
      resetEpisode(unit)
      continue
    }
    let count = 0
    for (let bits = active; bits; bits &= bits - 1) count++
    let loss = count * FIRE_DAMAGE_PER_SECOND * seconds
    if (unit.owner === state.humanPlayer && globalThis.window?.cheatSystem) loss = window.cheatSystem.preventDamage(unit, loss)
    if (loss > 0) unit.health = Math.max(0, unit.health - loss)
    if (unit.health <= 0) resetEpisode(unit)
  }
}

function canSupplyShipExtinguish(supplier, recipient) {
  return Boolean(supplier?.type === 'supplyShip' && supplier.isNaval === true && recipient?.isNaval === true && supplier !== recipient && supplier.health > 0 &&
    typeof supplier.owner === 'string' && supplier.owner.length && !supplier.factoryExit && !supplier.embarkedOnId &&
    !isCrewlessOffline(supplier) && !isCrewlessUpgrading(supplier) &&
    isSurfaceFireEligible(recipient) && normalizeServiceOwner(supplier.owner) === normalizeServiceOwner(recipient.owner) &&
    Number.isFinite(recipient.navalFireStartedAt))
}

function suppressNavalFire(supplier, recipient, delta, now) {
  if (!canSupplyShipExtinguish(supplier, recipient)) return false
  let active = navalFireActiveMask(recipient, now)
  if (!active) return false
  let budget = Math.max(0, delta) + (recipient.navalFireSuppressionMs || 0)
  const interval = FIRE_EXTINGUISH_SECONDS * 1000
  const first = 31 - Math.clz32(active & -active)
  // Reuse the same object each tick; it contains only a visual service link.
  supplier.navalFireHose ||= {}
  supplier.navalFireHose.targetId = recipient.id
  supplier.navalFireHose.segment = first
  while (active && budget >= interval) {
    budget -= interval
    const bit = active & -active
    recipient.navalFireClearedMask = (recipient.navalFireClearedMask || 0) | bit
    active &= ~bit
  }
  if (!active) resetEpisode(recipient)
  else recipient.navalFireSuppressionMs = budget
  return true
}

export function navalFireSegmentOffset(type, segment, count) {
  const length = getNavalRenderLengthTiles(type) * TILE_SIZE
  // Visual anchors inside the stylized hull artwork, independent of collision.
  return count <= 1 ? 0 : length * 0.64 * (segment / (count - 1) - 0.5)
}

export function readNavalFireHose(unit) {
  const hose = unit?.navalFireHose
  if (unit?.type !== 'supplyShip' || !hose || (typeof hose.targetId !== 'string' && !Number.isSafeInteger(hose.targetId)) ||
    !Number.isInteger(hose.segment) || hose.segment < 0 || hose.segment >= MAX_SEGMENTS) return null
  return { targetId: hose.targetId, segment: hose.segment }
}

const SERVICE_CELL = TILE_SIZE * 3
const DEFAULT_SERVICE_RADIUS = 2.66 * TILE_SIZE
const activeFireCells = new Map()
const reusableLists = []
const localSuppliers = []
const stationary = unit => !unit.movement?.isMoving && (unit.movement?.currentSpeed || 0) <= 0.01
const key = (owner, x, y) => owner + ':' + x + ':' + y

// Ordinary local fire-rescue only. It never invokes or alters the shipyard
// resupply systems, movement, production, existing crew or cargo allocation.
// One reusable spatial bucket index of active fires; bounded nearby cells per
// supplier, and no search of distant ships per supplier.
export function updateLocalNavalFireService(units, state, delta) {
  if (!(delta > 0) || !isLocalNavalFireScope(state)) return
  const now = state.simulationTime || 0
  localSuppliers.length = 0
  for (const list of activeFireCells.values()) {
    list.length = 0
    reusableLists.push(list)
  }
  activeFireCells.clear()
  for (const unit of units) {
    if (!unit) continue
    if (unit.type === 'supplyShip') {
      if (unit.navalFireHose) unit.navalFireHose.targetId = null
      if (unit.isNaval && unit.health > 0 && stationary(unit) && !isReturningForSupplies(unit) &&
        !unit.factoryExit && !unit.embarkedOnId && !isCrewlessOffline(unit) && !isCrewlessUpgrading(unit)) {
        localSuppliers.push(unit)
      }
    }
    if (!unit.isNaval || !stationary(unit) || !navalFireActiveMask(unit, now)) continue
    const owner = normalizeServiceOwner(unit.owner)
    if (typeof owner !== 'string' || !owner) continue
    const cell = key(owner, Math.floor(unit.x / SERVICE_CELL), Math.floor(unit.y / SERVICE_CELL))
    let list = activeFireCells.get(cell)
    if (!list) {
      list = reusableLists.pop() || []
      activeFireCells.set(cell, list)
    }
    list.push(unit)
  }
  if (!activeFireCells.size) return
  for (const supplier of localSuppliers) {
    const owner = normalizeServiceOwner(supplier.owner)
    if (typeof owner !== 'string' || !owner) continue
    const radius = Number.isFinite(supplier.supplyRadiusTiles) && supplier.supplyRadiusTiles > 0
      ? Math.min(SERVICE_CELL * 2, supplier.supplyRadiusTiles * TILE_SIZE) : DEFAULT_SERVICE_RADIUS
    const fromX = Math.floor((supplier.x - radius) / SERVICE_CELL)
    const toX = Math.floor((supplier.x + radius) / SERVICE_CELL)
    const fromY = Math.floor((supplier.y - radius) / SERVICE_CELL)
    const toY = Math.floor((supplier.y + radius) / SERVICE_CELL)
    let recipient = null
    let bestDistance = Infinity
    for (let y = fromY; y <= toY; y++) {
      for (let x = fromX; x <= toX; x++) {
        const list = activeFireCells.get(key(owner, x, y))
        if (!list) continue
        for (const target of list) {
          if (!canSupplyShipExtinguish(supplier, target) || !navalFireActiveMask(target, now)) continue
          const distance = Math.max(Math.abs(target.x - supplier.x), Math.abs(target.y - supplier.y))
          if (distance <= radius && distance < bestDistance) {
            recipient = target
            bestDistance = distance
          }
        }
      }
    }
    if (recipient) suppressNavalFire(supplier, recipient, delta, now)
  }
}

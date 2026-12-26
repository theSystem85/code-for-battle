import { buildingPerspective } from './buildingPerspective.js'
// FEAT-e011701c0c9e413aa30ac08afd441cd1, IMP-f5f6568459694eb793967f938a9757dc
// Local authored visual test. No gameplay or actual rocket guidance.
import { getSimulationTime } from '../game/time.js'
import { ORBITAL_RETURN_SEQUENCE_SECONDS } from '../game/orbitalReturnTiming.js'
import { SMOKE_RENDERING_ENABLED, TILE_SIZE } from '../config.js'
import { getDevicePixelRatio } from './renderingUtils.js'
import { createCivilianLaunchAudio } from '../audio/civilianLaunchAudio.js'
import { subscribeCivilianOrbitalPayloadCompletion } from '../game/civilianOrbitalCompletionEvents.js'
import { guestOrbitalLaunchConnectionEpoch } from '../game/guestOrbitalLaunchPresentation.js'

// Authored visual timeline in playback seconds (IMP-f5f6568459694eb793967f938a9757dc).
// The two flight segments and both arrivals run at half the original speed:
// the climb gathers speed over 10 s and each catch brakes over 12 s, while
// the door sequence, the top hovers and the hidden orbital gap keep their
// original lengths (the gap stays 173 s). Purely decorative; no gameplay.
const LAUNCH_END = 14              // outbound phase ends (was 9)
const BOOSTER = 27                 // booster catch (was 16)
const SHIP = 213                   // ship catch (was 196)
const END = ORBITAL_RETURN_SEQUENCE_SECONDS // same authored wait as abstract purchase cooldown
const SHIP_APPROACH = SHIP - 13    // ship phase starts (was SHIP - 7)
const ASCENT = 10                  // visible climb duration (was 5)
const DESCENT = 12                 // each arrival duration (was 6)
const PAD_SMOKE_LIFETIME = 4.2
const SCALE_STEPS = 12
const MAX_SCALE = 1.55
const SMOKE_SCALES = [0.55, 0.75, 0.95, 1.15, 1.35]
// Decorative exhaust flame: prepared longer (1.6×) and broader (1.3×) than
// the docked sprite crop so both spacecraft show a prominent plume.
const PLUME_WIDTH_SCALE = 1.3
const PLUME_HEIGHT_SCALE = 1.6
let preview = null
const launchAudio = createCivilianLaunchAudio()
// Live ordinary payload completions are presentation notifications only.
// A single tower shows successive sequences in completion order; nothing
// here controls production, movement, or any persistent game state.
let automaticState = null
let unsubscribeAutomatic = null
let pendingAutomatic = []
let automaticPreparing = false
let automaticGeneration = 0
let automaticSession = null
let automaticConnectionEpoch = undefined
let automaticMap = null
let automaticPrepared = null
let automaticRatio = null

const sameOwner = (a, b) => (a === 'player' ? 'player1' : a) === (b === 'player' ? 'player1' : b)
const usableBase = (building, state) => building?.type === 'rocketLaunchBase' &&
  sameOwner(building.owner, state.humanPlayer) && building.constructionFinished !== false &&
  !building.isBeingSold && building.health > 0

function playbackGuestEpoch(state) {
  const epoch = guestOrbitalLaunchConnectionEpoch(state)
  if (epoch === undefined) return undefined
  const own = state?.remoteOrbitalPurchaseView
  return epoch !== null && own?.instance === state.gameInstanceId && own?.view?.owner === state.humanPlayer ? epoch : null
}

export function registerCivilianLaunchPlayback(state, subscribe = subscribeCivilianOrbitalPayloadCompletion) {
  if (automaticState === state) return
  unsubscribeAutomatic?.()
  automaticState = state
  automaticSession = state?.currentSessionId
  automaticConnectionEpoch = playbackGuestEpoch(state)
  automaticMap = state?.mapGrid
  pendingAutomatic = []
  automaticGeneration++
  automaticPreparing = false
  if (preview?.automatic) resetPreview()
  if (!state) { unsubscribeAutomatic = null; return }
  unsubscribeAutomatic = subscribe(event => {
    if (event?.kind !== 'civilian-orbital-payload-completed' || !state?.gameStarted || state.gameOver || state.replayMode ||
        !sameOwner(event?.owner, state.humanPlayer) || !event.launchBase?.id) return
    const epoch = playbackGuestEpoch(state)
    if (epoch === null) return
    // A changed match or guest connection drops the old visual queue.
    if (automaticSession !== state.currentSessionId || automaticMap !== state.mapGrid || automaticConnectionEpoch !== epoch) resetAutomaticMatch(state)
    pendingAutomatic.push({ baseId: event.launchBase.id, start: Number.isFinite(event.simulationTime) ? event.simulationTime : null })
  })
}

function resetAutomaticMatch(state) {
  automaticGeneration++
  automaticPreparing = false
  pendingAutomatic = []
  automaticSession = state?.currentSessionId
  automaticConnectionEpoch = playbackGuestEpoch(state)
  automaticMap = state?.mapGrid
  if (preview?.automatic) resetPreview()
}

export function tickCivilianLaunchPlayback(state, scrollOffset) {
  if (!automaticState || automaticState !== state) return
  const epoch = playbackGuestEpoch(state)
  if (automaticSession !== state.currentSessionId || automaticMap !== state.mapGrid || automaticConnectionEpoch !== epoch ||
      !state.gameStarted || state.gameOver || state.replayMode) {
    resetAutomaticMatch(state)
    return
  }
  if (epoch === null) return
  if (preview?.automatic) {
    const elapsed = (getSimulationTime(state) - preview.start) / 1000
    if (elapsed < 0 || elapsed >= END || !usableBase(preview.base, state) ||
        !state.buildings?.includes(preview.base) || preview.ratio !== pixelRatio()) resetPreview()
  }
  if (preview || automaticPreparing || !pendingAutomatic.length) return
  const queued = pendingAutomatic.shift()
  const { baseId } = queued
  const start = queued.start ?? getSimulationTime(state)
  const base = state.buildings?.find(b => b.id === baseId && usableBase(b, state))
  if (!base) return
  const ratio = pixelRatio()
  if (!automaticPrepared || automaticRatio !== ratio) {
    automaticRatio = ratio
    automaticPrepared = prepare(ratio)
  }
  automaticPreparing = true
  const generation = automaticGeneration
  Promise.resolve(automaticPrepared).then(layers => {
    if (generation !== automaticGeneration) return
    automaticPreparing = false
    if (preview) { pendingAutomatic.unshift(queued); return }
    if (!usableBase(base, state) || !state.buildings?.includes(base)) return
    const top = state.scrollOffset?.y ?? scrollOffset?.y
    preview = { base, layers, ratio, until: END, automatic: true,
      tops: [Number.isFinite(top) ? top : null, null, null], start }
  }).catch(() => {
    if (generation !== automaticGeneration) return
    automaticPreparing = false
    automaticPrepared = null
  })
}


function resetPreview() {
  preview = null
  launchAudio.clear()
}

// The atlas uses the original 96px scene. Scale every layer, pivot and
// world-to-scene projection together, including the captured camera edge.
const tower = buildingPerspective.rocketLaunchBase
const sceneScale = tower.width
const originX = 96 * tower.x
const originY = 48 + 96 * tower.y

export function hasLaunchPreview(building) {
  return preview?.base === building
}

function pixelRatio() {
  return Math.min(4, getDevicePixelRatio()) * sceneScale
}

// Trimmed atlas cells and authored map dimensions. Every animated size is
// prepared up front, including the soft-edged grey-only smoke crop.
const cells = [
  [0, 0, 340, 530, 57, 92],
  [340, 0, 154, 396, 14, 40],
  // Restore the missing visual length of the upper-stage artwork while
  // preserving its width and the lower-stage geometry.
  [494, 0, 176, 332, 16, 40.5],
  [812, 20, 188, 280, 14, 25],
  [0, 530, 427, 225, 31, 15],
  [430, 530, 455, 256, 30, 16],
  [714, 300, 372, 191, 44, 27]
]
const scaleAt = index => 1 + (MAX_SCALE - 1) * index / (SCALE_STEPS - 1)

function prepareLayer(atlas, index, ratio, scale = 1, verticalScale = scale) {
  const [x, y, w, h, width, height] = cells[index]
  const layer = document.createElement('canvas')
  layer.width = Math.round(width * ratio * scale)
  layer.height = Math.round(height * ratio * verticalScale)
  const ctx = layer.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(atlas, x, y, w, h, 0, 0, layer.width, layer.height)
  if (index === 3 || index === 6) {
    // Feather the new crop's edges once, not on the animation hot path.
    ctx.save()
    ctx.translate(layer.width / 2, layer.height / 2)
    ctx.scale(layer.width / 2, layer.height / 2)
    const mask = ctx.createRadialGradient(0, 0, 0.16, 0, 0, 1)
    mask.addColorStop(0, '#fff')
    mask.addColorStop(0.52, '#fff')
    mask.addColorStop(1, 'transparent')
    ctx.globalCompositeOperation = 'destination-in'
    ctx.fillStyle = mask
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  return layer
}

async function prepare(ratio) {
  const atlas = new Image()
  atlas.src = '/images/map/buildings/civilian_launch.webp'
  await atlas.decode()
  return {
    pad: prepareLayer(atlas, 0, ratio),
    lower: Array.from({ length: SCALE_STEPS }, (_, i) => prepareLayer(atlas, 1, ratio, scaleAt(i))),
    upper: Array.from({ length: SCALE_STEPS }, (_, i) => prepareLayer(atlas, 2, ratio, scaleAt(i))),
    plume: prepareLayer(atlas, 3, ratio, PLUME_WIDTH_SCALE, PLUME_HEIGHT_SCALE),
    front: prepareLayer(atlas, 4, ratio),
    rear: prepareLayer(atlas, 5, ratio),
    smoke: SMOKE_SCALES.map(scale => prepareLayer(atlas, 6, ratio, scale))
  }
}

function ease(t) {
  const u = Math.max(0, Math.min(1, t))
  return u * u * (3 - 2 * u)
}

// Quadratic curve for the visible flight motion. The outbound climb passes
// the elapsed flight fraction, so it lifts off gently and visibly accelerates;
// each arrival passes the remaining fraction, so it enters fast and visibly
// brakes into its catch.
function flightEase(fraction) {
  const u = Math.max(0, Math.min(1, fraction))
  return u * u
}

function flightPhase(t) {
  return t < LAUNCH_END ? 0 : t < BOOSTER ? 1 : t < SHIP_APPROACH ? -1 : 2
}

// Store the upper world-space viewport boundary once for each phase. Camera
// movement later changes only the projection, not the authored destination.
function phaseTop(current, t, viewportTop) {
  const phase = flightPhase(t)
  if (phase < 0) return viewportTop
  if (current.tops[phase] === null) current.tops[phase] = viewportTop
  return current.tops[phase]
}

function flightEndY(phase, top, baseY) {
  const dockY = phase === 2 ? 33 : 69
  return Math.min(dockY - 20, (top - baseY - originY) / sceneScale - 14)
}

function arm(ctx, image, ratio, y, angle, height) {
  ctx.save()
  ctx.translate(60 * ratio, y * ratio)
  ctx.rotate(angle)
  ctx.drawImage(image, -29 * ratio, -height * ratio)
  ctx.restore()
}

function drawShip(ctx, layers, phase, x, y, travel, ratio) {
  const index = Math.round(travel * (SCALE_STEPS - 1))
  const lower = layers.lower[index]
  const upper = layers.upper[index]
  const lean = (phase === 2 ? -1 : 1) * 0.16 * travel
  ctx.save()
  ctx.translate(x * ratio, y * ratio)
  ctx.rotate(lean)
  if (phase !== 2) ctx.drawImage(lower, -lower.width / 2, -lower.height)
  if (phase === 0 || phase === 2) {
    // The upper stage remains registered to the booster seam at every
    // prepared size. Its extra length extends upward, not into the pad.
    const top = phase === 0 ? -lower.height - upper.height + Math.round(4 * scaleAt(index) * ratio) : -upper.height
    ctx.drawImage(upper, -upper.width / 2, top)
  }
  ctx.restore()
}

// A deterministic fan of soft puffs bursts from the pad, spreads outward
// with per-puff drift and an accelerating billow, grows in cached tiers and
// dissolves. Bounded count and cached tiers only: no match RNG, particles,
// timers or unbounded state.
function drawPadSmoke(ctx, smoke, t, start, ratio, alpha, count) {
  for (let i = 0; i < count; i++) {
    const age = (t - start - i * 0.14) / PAD_SMOKE_LIFETIME
    if (age <= 0 || age >= 1) continue
    const direction = i % 2 === 0 ? -1 : 1
    const image = smoke[Math.min(smoke.length - 1, Math.floor(age * smoke.length))]
    const x = 46 + direction * (4 + age * (20 + (i % 4) * 8) + age * age * 12)
    const y = 72 - age * (5 + (i % 3) * 4) + Math.sin(age * 5 + i) * (2 + age * 2)
    ctx.globalAlpha = alpha * 0.55 * ease(age / 0.17) * (1 - ease((age - 0.42) / 0.58))
    ctx.drawImage(image, x * ratio - image.width / 2, y * ratio - image.height / 2)
  }
}

// A few moving exhaust-cloud sprites add motion without building a real
// propulsion or particle simulation. The bright plume art is independent of
// the optional grey smoke.
function drawExhaust(ctx, layers, t, x, y, ratio, alpha, mist) {
  if (mist <= 0 || alpha <= 0) return
  if (SMOKE_RENDERING_ENABLED) {
    for (let i = 0; i < 3; i++) {
      const age = ((t * 1.5 + i / 3) % 1 + 1) % 1
      const image = layers.smoke[Math.min(layers.smoke.length - 1, Math.floor(age * layers.smoke.length))]
      ctx.globalAlpha = alpha * mist * 0.45 * ease(age / 0.15) * (1 - age)
      ctx.drawImage(image, (x + Math.sin(i * 3 + age * 4) * age * 10) * ratio - image.width / 2,
        (y + 3 + age * 30) * ratio - image.height / 2)
    }
  }
  // The prepared plume is longer and broader than the sprite crop; the
  // slightly brighter flicker keeps it prominent for both spacecraft.
  ctx.globalAlpha = alpha * mist * (0.92 + 0.06 * Math.sin(t * 19))
  ctx.drawImage(layers.plume, x * ratio - layers.plume.width / 2, (y - 2) * ratio)
}

function paint(ctx, layers, t, ratio, top, baseY, pass) {
  const outbound = t < LAUNCH_END
  const returningShip = t >= SHIP_APPROACH
  const phase = flightPhase(t)
  const arrival = returningShip ? SHIP : BOOSTER
  const travel = phase < 0 ? 0 : outbound ? flightEase((t - 2) / ASCENT) : flightEase((arrival - t) / DESCENT)
  const open = outbound ? ease((t - 0.4) / 1.4) : ease((arrival - t) / 1.3)
  const dockY = returningShip ? 33 : 69
  const endY = flightEndY(phase, top, baseY)
  const y = dockY + (endY - dockY) * travel
  const incline = (returningShip ? -1 : 1) * Math.min(58, 12 + (dockY - endY) * 0.12)
  const x = 46 + incline * travel
  const rail = 35 - 20 * ease((t - SHIP_APPROACH) / 2)
  const alpha = ctx.globalAlpha
  // Fade at the original boundary, measured in world pixels rather than
  // extending the movement when the player pans upwards.
  const aircraftAlpha = alpha * ease((y - endY) / 36)
  ctx.scale(sceneScale / ratio, sceneScale / ratio)
  if (pass !== 'foreground') {
    ctx.drawImage(layers.pad, 19 * ratio, 2 * ratio)
    arm(ctx, layers.rear, ratio, rail + 3, open * 0.88, 14)
    if (SMOKE_RENDERING_ENABLED) {
      if (outbound) drawPadSmoke(ctx, layers.smoke, t, 1.15, ratio, alpha, 12)
      else if (phase >= 0) drawPadSmoke(ctx, layers.smoke, t, arrival - 1.7, ratio, alpha, 6)
    }
    ctx.globalAlpha = alpha
    if (returningShip || (!outbound && t >= BOOSTER)) {
      ctx.drawImage(layers.lower[0], 39 * ratio, 29 * ratio)
    }
    if (pass.startsWith('base')) return
  }
  // The burn envelopes follow the doubled flight windows: the climb burn
  // fades with the exit, and each arrival brakes under its plume.
  const mist = outbound
    ? ease((t - 1.3) / 0.9) * (1 - ease((t - LAUNCH_END + 1.7) / 1.1))
    : ease((t - arrival + 9) / 2.8) * (1 - ease((t - arrival + 1.8) / 1.8))
  if (phase >= 0) drawExhaust(ctx, layers, t, x, y, ratio, aircraftAlpha, mist)

  ctx.globalAlpha = alpha
  if (phase >= 0 && aircraftAlpha > 0) {
    ctx.globalAlpha = aircraftAlpha
    drawShip(ctx, layers, phase, x, y, travel, ratio)
  }
  ctx.globalAlpha = alpha
  arm(ctx, layers.front, ratio, rail, -open * 0.88, 3)
}

// A launch may remain on-screen above an off-screen pad. Only the single
// active owner preview can extend the ordinary building frustum.
export function isCivilianLaunchArtworkVisible(building, state, scrollOffset, width, height) {
  if (!preview || preview.base !== building) return false
  if (!usableBase(building, state)) {
    resetPreview()
    return false
  }
  const t = Math.min(preview.until, (getSimulationTime(state) - preview.start) / 1000)
  if (t < 0 || t >= END || preview.ratio !== pixelRatio()) {
    resetPreview()
    return false
  }
  const phase = flightPhase(t)
  if (phase < 0) return false
  const top = phaseTop(preview, t, scrollOffset.y)
  const baseX = building.x * TILE_SIZE
  const baseY = building.y * TILE_SIZE
  const screenX = baseX - scrollOffset.x
  const screenY = baseY - scrollOffset.y
  // Conservative small sprite bounds; never extend to unrelated buildings.
  return screenX + originX + 150 * sceneScale > 0 && screenX + originX - 40 * sceneScale < width &&
    screenY + originY + 110 * sceneScale > 0 &&
    screenY + originY + (flightEndY(phase, top, baseY) - 110) * sceneScale < height
}

export function drawCivilianLaunch(ctx, building, state, x, y, pass = 'all') {
  if (!preview || preview.base !== building || !sameOwner(building.owner, state.humanPlayer)) return false
  const t = Math.min(preview.until, (getSimulationTime(state) - preview.start) / 1000)
  if (t < 0 || t >= END || preview.ratio !== pixelRatio()) {
    resetPreview()
    return false
  }
  // Existing decorative sequence timings only. Fixed positional playback
  // is client-local and happens once per phase, not on every draw.
  const baseY = building.y * TILE_SIZE
  const soundX = building.x * TILE_SIZE + 48, soundY = baseY + 48
  if (pass !== 'base-upper') {
    if (t >= 1.3 && t < LAUNCH_END) launchAudio.cue('departure', soundX, soundY)
    else if (t >= BOOSTER - DESCENT && t <= BOOSTER) launchAudio.cue('booster', soundX, soundY)
    else if (t >= SHIP_APPROACH && t <= SHIP) launchAudio.cue('ship', soundX, soundY)
    else launchAudio.clear()
  }
  const top = phaseTop(preview, t, baseY - y)
  ctx.save()
  if (pass === 'base-lower' || pass === 'base-upper') {
    // One authored scene, two non-overlapping visual regions. Clip only the
    // bounded sprite/particle area, not the viewport or a gameplay footprint.
    const extent = 300 * sceneScale
    ctx.beginPath()
    ctx.rect(x + originX - extent, pass === 'base-upper' ? y - extent : y, extent * 2, extent)
    ctx.clip()
  }
  ctx.translate(x + originX, y + originY)
  paint(ctx, preview.layers, t, preview.ratio, top, baseY, pass)
  ctx.restore()
  if (pass === 'base' || pass === 'base-lower') preview.foregroundFrame = { state, x, y, t, top, baseY }
  return true
}

// Draw the moving artwork once, after all ordinary map sprites (including
// airborne units), then the frontcatch arm. The ground pass still owns the
// pad, rear arm and pad smoke. This consumes a frame prepared by the building
// renderer, so a hidden/culled/unavailable base cannot leave a stale overlay.
export function drawCivilianLaunchForeground(ctx, state) {
  const frame = preview?.foregroundFrame
  if (!frame) return false
  preview.foregroundFrame = null
  if (frame.state !== state || !usableBase(preview.base, state)) return false
  ctx.save()
  ctx.translate(frame.x + originX, frame.y + originY)
  paint(ctx, preview.layers, frame.t, preview.ratio, frame.top, frame.baseY, 'foreground')
  ctx.restore()
  return true
}

export function installCivilianLaunchTest(state) {
  const panel = document.createElement('div')
  panel.style.cssText = 'position:fixed;right:12px;bottom:32%;z-index:1000;background:#171c20ee;color:white;padding:8px;border-radius:6px;font:12px system-ui'
  const label = document.createElement('div')
  label.textContent = 'Civilian launch · owner visual test'
  panel.append(label)
  let request = 0
  let prepared
  let ratio
  for (const [title, offset, until = END] of [['Replay', 0], ['Launch', 0, LAUNCH_END - 0.2], ['Booster', BOOSTER - DESCENT, BOOSTER], ['Ship', SHIP_APPROACH, SHIP], ['Stop', -1]]) {
    const button = document.createElement('button')
    button.textContent = title
    button.style.cssText = 'margin:6px 2px 0;padding:7px 5px;color:white;background:#38444b;border:1px solid #687980;border-radius:3px'
    button.onclick = async() => {
      const current = ++request
      if (preview?.automatic && preview.base?.id) pendingAutomatic.unshift({ baseId: preview.base.id, start: preview.start })
      resetPreview()
      label.textContent = 'Civilian launch · owner visual test'
      if (offset === -1) return
      const base = state.buildings?.find(b => b.type === 'rocketLaunchBase' && b.owner === state.humanPlayer &&
        b.constructionFinished !== false && !b.isBeingSold && b.health > 0)
      if (!base) {
        label.textContent = 'Visual test · own a completed launch base first'
        return
      }
      try {
        if (!prepared || ratio !== pixelRatio()) {
          ratio = pixelRatio()
          prepared = prepare(ratio)
        }
        const layers = await prepared
        if (current !== request) return
        const tops = [null, null, null]
        const phase = flightPhase(offset)
        if (phase >= 0 && Number.isFinite(state.scrollOffset?.y)) tops[phase] = state.scrollOffset.y
        preview = { base, layers, ratio, until, tops, start: getSimulationTime(state) - offset * 1000 }
      } catch {
        if (current !== request) return
        prepared = null
        label.textContent = 'Visual test · artwork unavailable'
      }
    }
    panel.append(button)
  }
  document.body.append(panel)
}

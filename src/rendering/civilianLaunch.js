// FEAT-e011701c0c9e413aa30ac08afd441cd1, IMP-f5f6568459694eb793967f938a9757dc
// Local authored visual test. No gameplay or actual rocket guidance.
import { getSimulationTime } from '../game/time.js'
import { SMOKE_RENDERING_ENABLED, TILE_SIZE } from '../config.js'
import { getDevicePixelRatio } from './renderingUtils.js'
import { createCivilianLaunchAudio } from '../audio/civilianLaunchAudio.js'
import { subscribeCivilianOrbitalPayloadCompletion } from '../game/civilianOrbitalCompletionEvents.js'

const BOOSTER = 16
const SHIP = BOOSTER + 180
const END = SHIP + 5
const LAUNCH_END = 9
const SCALE_STEPS = 12
const MAX_SCALE = 1.55
const SMOKE_SCALES = [0.55, 0.75, 0.95, 1.15, 1.35]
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
let automaticMap = null
let automaticPrepared = null
let automaticRatio = null

const sameOwner = (a, b) => (a === 'player' ? 'player1' : a) === (b === 'player' ? 'player1' : b)
const usableBase = (building, state) => building?.type === 'rocketLaunchBase' &&
  sameOwner(building.owner, state.humanPlayer) && building.constructionFinished !== false &&
  !building.isBeingSold && building.health > 0

export function registerCivilianLaunchPlayback(state, subscribe = subscribeCivilianOrbitalPayloadCompletion) {
  if (automaticState === state) return
  unsubscribeAutomatic?.()
  automaticState = state
  automaticSession = state?.currentSessionId
  automaticMap = state?.mapGrid
  pendingAutomatic = []
  automaticGeneration++
  automaticPreparing = false
  if (preview?.automatic) resetPreview()
  if (!state) { unsubscribeAutomatic = null; return }
  unsubscribeAutomatic = subscribe(event => {
    if (event?.kind !== 'civilian-orbital-payload-completed' || !state?.gameStarted || state.gameOver || state.replayMode ||
        !sameOwner(event?.owner, state.humanPlayer) || !event.launchBase?.id) return
    // A changed match drops the old presentation-only queue, not game state.
    if (automaticSession !== state.currentSessionId || automaticMap !== state.mapGrid) resetAutomaticMatch(state)
    pendingAutomatic.push(event.launchBase.id)
  })
}

function resetAutomaticMatch(state) {
  automaticGeneration++
  automaticPreparing = false
  pendingAutomatic = []
  automaticSession = state?.currentSessionId
  automaticMap = state?.mapGrid
  if (preview?.automatic) resetPreview()
}

export function tickCivilianLaunchPlayback(state, scrollOffset) {
  if (!automaticState || automaticState !== state) return
  if (automaticSession !== state.currentSessionId || automaticMap !== state.mapGrid ||
      !state.gameStarted || state.gameOver || state.replayMode) {
    resetAutomaticMatch(state)
    return
  }
  if (preview?.automatic) {
    const elapsed = (getSimulationTime(state) - preview.start) / 1000
    if (elapsed < 0 || elapsed >= END || !usableBase(preview.base, state) ||
        !state.buildings?.includes(preview.base) || preview.ratio !== pixelRatio()) resetPreview()
  }
  if (preview || automaticPreparing || !pendingAutomatic.length) return
  const baseId = pendingAutomatic.shift()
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
    if (preview) { pendingAutomatic.unshift(baseId); return }
    if (!usableBase(base, state) || !state.buildings?.includes(base)) return
    const top = state.scrollOffset?.y ?? scrollOffset?.y
    preview = { base, layers, ratio, until: END, automatic: true,
      tops: [Number.isFinite(top) ? top : null, null, null], start: getSimulationTime(state) }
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

function pixelRatio() {
  return Math.min(4, getDevicePixelRatio())
}

// Trimmed atlas cells and authored map dimensions. Every animated size is
// prepared up front, including the soft-edged grey-only smoke crop.
const cells = [
  [0, 0, 340, 530, 57, 92],
  [340, 0, 154, 396, 14, 40],
  [494, 0, 176, 332, 16, 27],
  [812, 20, 188, 280, 14, 25],
  [0, 530, 427, 225, 31, 15],
  [430, 530, 455, 256, 30, 16],
  [714, 300, 372, 191, 44, 27]
]
const scaleAt = index => 1 + (MAX_SCALE - 1) * index / (SCALE_STEPS - 1)

function prepareLayer(atlas, index, ratio, scale = 1) {
  const [x, y, w, h, width, height] = cells[index]
  const layer = document.createElement('canvas')
  layer.width = Math.round(width * ratio * scale)
  layer.height = Math.round(height * ratio * scale)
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
    plume: prepareLayer(atlas, 3, ratio),
    front: prepareLayer(atlas, 4, ratio),
    rear: prepareLayer(atlas, 5, ratio),
    smoke: SMOKE_SCALES.map(scale => prepareLayer(atlas, 6, ratio, scale))
  }
}

function ease(t) {
  const u = Math.max(0, Math.min(1, t))
  return u * u * (3 - 2 * u)
}

function flightPhase(t) {
  return t < LAUNCH_END ? 0 : t < BOOSTER ? 1 : t < SHIP - 7 ? -1 : 2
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
  return Math.min(dockY - 20, top - baseY - 14)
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
    const top = phase === 0 ? -63 * scaleAt(index) * ratio : -upper.height
    ctx.drawImage(upper, -upper.width / 2, top)
  }
  ctx.restore()
}

// A deterministic handful of soft puffs fan out from the pad, grow in cached
// tiers, and dissolve. No match RNG, particles, timers or unbounded state.
function drawPadSmoke(ctx, smoke, t, start, ratio, alpha, count) {
  for (let i = 0; i < count; i++) {
    const age = (t - start - i * 0.20) / 3.2
    if (age <= 0 || age >= 1) continue
    const direction = i % 2 === 0 ? -1 : 1
    const image = smoke[Math.min(smoke.length - 1, Math.floor(age * smoke.length))]
    const x = 46 + direction * (5 + age * (26 + i * 3))
    const y = 72 - age * (5 + i % 3 * 3) + Math.sin(age * 5 + i) * 3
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
  ctx.globalAlpha = alpha * mist * (0.88 + 0.07 * Math.sin(t * 19))
  ctx.drawImage(layers.plume, x * ratio - layers.plume.width / 2, (y - 2) * ratio)
}

function paint(ctx, layers, t, ratio, top, baseY) {
  const outbound = t < LAUNCH_END
  const returningShip = t >= SHIP - 7
  const phase = flightPhase(t)
  const arrival = returningShip ? SHIP : BOOSTER
  const travel = phase < 0 ? 0 : outbound ? ease((t - 2) / 5) : ease((arrival - t) / 6)
  const open = outbound ? ease((t - 0.4) / 1.4) : ease((arrival - t) / 1.3)
  const dockY = returningShip ? 33 : 69
  const endY = flightEndY(phase, top, baseY)
  const y = dockY + (endY - dockY) * travel
  const incline = (returningShip ? -1 : 1) * Math.min(58, 12 + (dockY - endY) * 0.12)
  const x = 46 + incline * travel
  const rail = 35 - 20 * ease((t - SHIP + 7) / 2)
  const alpha = ctx.globalAlpha
  // Fade at the original boundary, measured in world pixels rather than
  // extending the movement when the player pans upwards.
  const aircraftAlpha = alpha * ease((y - endY) / 36)
  ctx.scale(1 / ratio, 1 / ratio)
  ctx.drawImage(layers.pad, 19 * ratio, 2 * ratio)
  arm(ctx, layers.rear, ratio, rail + 3, open * 0.88, 14)

  if (SMOKE_RENDERING_ENABLED) {
    if (outbound) drawPadSmoke(ctx, layers.smoke, t, 1.15, ratio, alpha, 8)
    else if (phase >= 0) drawPadSmoke(ctx, layers.smoke, t, arrival - 1.7, ratio, alpha, 4)
  }
  const mist = outbound
    ? ease((t - 1.3) / 0.9) * (1 - ease((t - 7.3) / 1.1))
    : ease((t - arrival + 4.5) / 1.4) * (1 - ease((t - arrival + 0.9) / 0.9))
  if (phase >= 0) drawExhaust(ctx, layers, t, x, y, ratio, aircraftAlpha, mist)

  ctx.globalAlpha = alpha
  if (returningShip || (!outbound && t >= BOOSTER)) {
    ctx.drawImage(layers.lower[0], 39 * ratio, 29 * ratio)
  }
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
  if (building.owner !== state.humanPlayer || building.constructionFinished === false || building.isBeingSold || building.health <= 0) {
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
  return screenX + 150 > 0 && screenX - 40 < width &&
    screenY + 110 > 0 && baseY + flightEndY(phase, top, baseY) - 110 - scrollOffset.y < height
}

export function drawCivilianLaunch(ctx, building, state, x, y) {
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
  if (t >= 1.3 && t < LAUNCH_END) launchAudio.cue('departure', soundX, soundY)
  else if (t >= BOOSTER - 6 && t <= BOOSTER) launchAudio.cue('booster', soundX, soundY)
  else if (t >= SHIP - 7 && t <= SHIP) launchAudio.cue('ship', soundX, soundY)
  else launchAudio.clear()
  const top = phaseTop(preview, t, baseY - y)
  ctx.save()
  ctx.translate(x, y)
  paint(ctx, preview.layers, t, preview.ratio, top, baseY)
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
  for (const [title, offset, until = END] of [['Replay', 0], ['Launch', 0, 8.8], ['Booster', BOOSTER - 6, BOOSTER], ['Ship', SHIP - 7, SHIP], ['Stop', -1]]) {
    const button = document.createElement('button')
    button.textContent = title
    button.style.cssText = 'margin:6px 2px 0;padding:7px 5px;color:white;background:#38444b;border:1px solid #687980;border-radius:3px'
    button.onclick = async() => {
      const current = ++request
      if (preview?.automatic && preview.base?.id) pendingAutomatic.unshift(preview.base.id)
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

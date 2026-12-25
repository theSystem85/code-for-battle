// FEAT-e011701c0c9e413aa30ac08afd441cd1 — local visual test only.
// Coordinates are authored in the existing 96 × 96 building footprint.
import { getSimulationTime } from '../game/time.js'
import { getDevicePixelRatio } from './renderingUtils.js'

const BOOSTER = 16
const SHIP = BOOSTER + 180
const END = SHIP + 5
let preview = null

// Bound the six prepared layers to < 600 KiB even on very dense displays.
function pixelRatio() {
  return Math.min(4, getDevicePixelRatio())
}

// Trimmed atlas cells and final logical sizes. Prepare only on explicit request.
const cells = [
  [0, 0, 340, 530, 57, 92],
  [340, 0, 154, 396, 14, 40],
  [494, 0, 176, 332, 16, 27],
  [670, 0, 464, 496, 40, 42],
  [0, 530, 427, 225, 31, 15],
  [430, 530, 455, 256, 30, 16]
]

async function prepare(ratio) {
  const atlas = new Image()
  atlas.src = '/images/map/buildings/civilian_launch.webp'
  await atlas.decode()
  return cells.map(([x, y, w, h, width, height], index) => {
    const layer = document.createElement('canvas')
    layer.width = Math.round(width * ratio)
    layer.height = Math.round(height * ratio)
    const ctx = layer.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(atlas, x, y, w, h, 0, 0, layer.width, layer.height)
    if (index === 3) {
      // Feather the open edge of the painted smoke once, outside rendering.
      const mask = ctx.createLinearGradient(0, 0, 0, layer.height)
      mask.addColorStop(0.48, '#fff')
      mask.addColorStop(1, 'transparent')
      ctx.globalCompositeOperation = 'destination-in'
      ctx.fillStyle = mask
      ctx.fillRect(0, 0, layer.width, layer.height)
    }
    return layer
  })
}

function ease(t) {
  const u = Math.max(0, Math.min(1, t))
  return u * u * (3 - 2 * u)
}

function arm(ctx, image, ratio, y, angle, height) {
  ctx.save()
  ctx.translate(60 * ratio, y * ratio)
  ctx.rotate(angle)
  ctx.drawImage(image, -29 * ratio, -height * ratio)
  ctx.restore()
}

function paint(ctx, layers, t, ratio) {
  const [pad, lower, upper, cloud, front, rear] = layers
  const outbound = t < 9
  const returningShip = t >= SHIP - 7
  const arrival = returningShip ? SHIP : BOOSTER
  const travel = outbound ? ease((t - 2) / 5) : ease((arrival - t) / 6)
  const open = outbound ? ease((t - 0.4) / 1.4) : ease((arrival - t) / 1.3)
  const lift = returningShip ? 36 : 0
  const y = 69 - lift - 116 * travel
  const x = 46 + (returningShip ? -22 : 9) * travel
  const rail = 35 - 20 * ease((t - SHIP + 7) / 2)
  const alpha = ctx.globalAlpha
  ctx.scale(1 / ratio, 1 / ratio)
  ctx.drawImage(pad, 19 * ratio, 2 * ratio)
  arm(ctx, rear, ratio, rail + 3, open * 0.88, 14)

  if (returningShip || (!outbound && t >= BOOSTER)) {
    ctx.drawImage(lower, 39 * ratio, 29 * ratio)
  }
  ctx.globalAlpha = alpha * (1 - ease((travel - 0.72) / 0.28))
  if (outbound || (!returningShip && t < BOOSTER)) {
    ctx.drawImage(lower, (x - 7) * ratio, (y - 40) * ratio)
  }
  if (outbound || returningShip) {
    ctx.drawImage(upper, (x - 8) * ratio, (y - (outbound ? 63 : 27)) * ratio)
  }
  const mist = outbound
    ? ease((t - 1.3) / 0.9) * (1 - ease((t - 5) / 1.6))
    : ease((t - arrival + 5) / 2) * (1 - ease((t - arrival + 1.6) / 1.6))
  if (mist > 0) {
    ctx.globalAlpha *= mist * (0.82 + 0.1 * Math.sin(t * 19))
    ctx.drawImage(cloud, (x - 20) * ratio, (y - 5) * ratio)
  }
  ctx.globalAlpha = alpha
  arm(ctx, front, ratio, rail, -open * 0.88, 3)
}

export function drawCivilianLaunch(ctx, building, state, x, y) {
  if (!preview || preview.base !== building || building.owner !== state.humanPlayer) return false
  const t = Math.min(preview.until, (getSimulationTime(state) - preview.start) / 1000)
  if (t < 0 || t >= END || preview.ratio !== pixelRatio()) {
    preview = null
    return false
  }
  ctx.save()
  ctx.translate(x, y)
  paint(ctx, preview.layers, t, preview.ratio)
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
  for (const [title, offset, until = END] of [['Replay', 0], ['Launch', 0, 3.4], ['Booster', BOOSTER - 6, BOOSTER], ['Ship', SHIP - 7, SHIP], ['Stop', -1]]) {
    const button = document.createElement('button')
    button.textContent = title
    button.style.cssText = 'margin:6px 2px 0;padding:7px 5px;color:white;background:#38444b;border:1px solid #687980;border-radius:3px'
    button.onclick = async() => {
      const current = ++request
      preview = null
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
        preview = { base, layers, ratio, until, start: getSimulationTime(state) - offset * 1000 }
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

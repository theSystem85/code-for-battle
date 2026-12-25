import { getFireSprites } from './fireSprites.js'
import { isDecalBlockedTile } from '../game/tileDecals.js'
import { getRegisteredDecorationLayout } from '../game/decorationLayoutRegistry.js'
import { FIRE_DETAIL, FIRE_EXTINGUISH_SECONDS, TILE_SIZE } from '../config.js'
import { getOilTrailAt } from '../game/oilTrails.js'
import { getCanvasLogicalSize } from './renderingUtils.js'

// FEAT-ab812e8e21be481eb8d04867a3f084db. Eight irregular oil pools, their
// burning counterparts and four directional drips. All DPRs total <3 MiB.
const CELL = 48
const sheets = []
const links = [[1, 0], [0, 1], [1, 1], [-1, 1]]

function pool(ctx, seed, burning) {
  // Local seed only. Preparing artwork must never advance the match RNG.
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  ctx.save()
  ctx.translate(random() * 4 - 2, random() * 4 - 2)
  if (burning) {
    const light = ctx.createRadialGradient(0, 0, 2, 0, 0, 22)
    light.addColorStop(0, '#ffef82')
    light.addColorStop(0.48, '#ff7406ac')
    light.addColorStop(1, '#ff340000')
    ctx.fillStyle = light
    ctx.fillRect(-22, -22, 44, 44)
  }
  const shape = new globalThis.Path2D()
  const phase = random() * Math.PI * 2
  for (let i = 0; i < 96; i++) {
    const a = i * Math.PI / 48
    const radius = 10 + 1.8 * Math.sin(3 * a + phase) + 1.25 * Math.sin(5 * a - phase) +
      0.9 * Math.sin(9 * a + phase * 3) + random() * 0.65
    shape.lineTo(Math.cos(a) * radius * 1.12, Math.sin(a) * radius * 0.84)
  }
  shape.closePath()
  for (let i = 0; i < 13; i++) {
    const a = random() * Math.PI * 2
    const r = 11 + random() * 6
    const size = 0.45 + random() ** 2 * 1.65
    const dx = Math.cos(a) * r, dy = Math.sin(a) * r * 0.78
    shape.moveTo(dx + size, dy)
    shape.ellipse(dx, dy, size, size * 0.8, 0, 0, 2 * Math.PI)
  }
  const film = ctx.createLinearGradient(-3, -9, 3, 10)
  const tones = burning
    ? ['#250f0b', '#a3320c', '#451714', '#ff9123', '#710e04', '#32140f', '#210e0b']
    : ['#111521', '#384356', '#171824', '#080a11', '#242333', '#0b1018', '#08090b']
  tones.forEach((tone, i) => film.addColorStop(i / 6, tone))
  ctx.strokeStyle = burning ? '#ff8b21cc' : '#0b0a0c99'
  ctx.lineWidth = 1.1
  ctx.stroke(shape)
  ctx.globalAlpha = 0.91
  ctx.fillStyle = film
  ctx.fill(shape)
  ctx.clip(shape)
  // Narrow, uneven bands fade into the film. All curves are baked once.
  const gleam = ctx.createLinearGradient(-10, -5, 9, 4)
  gleam.addColorStop(0, '#9ccaff00')
  gleam.addColorStop(0.35, burning ? '#ff8b23' : '#74bcce')
  gleam.addColorStop(0.6, burning ? '#ffed91' : '#9086b9')
  gleam.addColorStop(0.8, burning ? '#e5570a' : '#ab746d')
  gleam.addColorStop(1, '#976ab100')
  ctx.strokeStyle = gleam
  const offset = random() * 6 - 4
  const slope = random() * 7 - 3.5
  for (let i = 0; i < 13; i++) {
    const y = offset + i * 0.4
    ctx.globalAlpha = (burning ? 0.52 : 0.3) * Math.sin(i * Math.PI / 13)
    ctx.lineWidth = 0.3 + random() * 0.85
    ctx.beginPath()
    ctx.moveTo(-12, y - slope)
    ctx.bezierCurveTo(-3, y - 10 + i * 0.5, 1 + slope, y + 6 * Math.sin(phase), 13, y + slope - 5)
    ctx.stroke()
  }
  ctx.globalAlpha = 0.42
  ctx.strokeStyle = burning ? '#fff193' : '#c8eaff'
  ctx.lineWidth = 0.75
  ctx.translate(0.4, 0.8)
  ctx.stroke(shape)
  ctx.restore()
}

function prepareDensity(dpr) {
  const canvas = document.createElement('canvas')
  canvas.width = CELL * 8 * dpr
  canvas.height = CELL * 3 * dpr
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  for (let i = 0; i < 8; i++) {
    const x = (i + 0.5) * CELL
    for (let row = 0; row < 2; row++) {
      ctx.setTransform(dpr, 0, 0, dpr, x * dpr, (row + 0.5) * CELL * dpr)
      pool(ctx, (i + 1) * 653, row === 1)
    }
    const [dx, dy] = links[i % 4]
    ctx.setTransform(dpr, 0, 0, dpr, x * dpr, CELL * 2.5 * dpr)
    ctx.rotate(Math.atan2(dy, dx))
    const length = Math.hypot(dx, dy) * TILE_SIZE / 2
    ctx.fillStyle = i < 4 ? '#0c0b13d4' : '#922804'
    // Jagged margins, pinched sections and satellite drops at tread scale.
    ctx.beginPath()
    for (let side = -1; side <= 1; side += 2) {
      for (let n = 0; n <= 40; n++) {
        const x = side * length * (1 - n / 20)
        const drift = 0.55 * Math.sin(x * 0.42 + i)
        const edge = 1.65 + 0.48 * Math.sin(x * 0.67 + side) + 0.4 * Math.cos(x * 2.5)
        ctx.lineTo(x, drift + side * edge)
      }
    }
    ctx.fill()
    for (let n = 0; n < 9; n++) {
      const x = (n - 4) * length / 5
      const r = 0.38 + 0.31 * Math.cos(n * 4 + i)
      ctx.beginPath()
      ctx.ellipse(x, (n % 2 ? 1 : -1) * (2.1 + Math.cos(x) * 0.8), r * 1.4, r, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    const sheen = ctx.createLinearGradient(-length, 0, length, 0)
    sheen.addColorStop(0, '#65779600')
    sheen.addColorStop(0.3, i < 4 ? '#78b9c898' : '#ffae16')
    sheen.addColorStop(0.6, i < 4 ? '#8569a980' : '#ffda72')
    sheen.addColorStop(1, '#65779600')
    ctx.strokeStyle = sheen
    ctx.lineWidth = 0.85
    ctx.beginPath()
    ctx.moveTo(-length, -1)
    ctx.bezierCurveTo(-6, -2, 4, 1.2, length, -1)
    ctx.stroke()
  }
  return canvas
}

export function prepareOilSprites() {
  for (let dpr = 1; dpr <= 3; dpr++) sheets[dpr] ||= prepareDensity(dpr)
}

// Baked trees cannot be reordered. Omit covered segments at both endpoints.
function covered(grid, layout, x, y) {
  if (!grid) return false
  if (isDecalBlockedTile(grid, x, y, 'impact')) return true
  const tile = grid[y][x]
  const tags = layout?.cells[y * layout.width + x]?.group?.tagSet
  return tile.type === 'tree' || tile.type === 'trees' || tile.type === 'woods' ||
    tile.tags?.includes('tree') || tile.tags?.includes('trees') || tile.tags?.includes('woods') ||
    tags?.has('trees') || tags?.has('woods')
}

// At 60 Hz and 192 visible marks, <= 46,080 indexed neighbour checks/s.
// One pool stamp and at most four short connectors per visible mark.
export function renderOilTrails(ctx, state, scroll, grid = state.mapGrid) {
  if (!state.oilTrails?.length) return
  const { width, height, pixelRatio } = getCanvasLogicalSize(ctx.canvas)
  const density = Math.max(1, Math.min(3, Math.round(pixelRatio || 1)))
  const atlas = sheets[density]
  if (!atlas) return
  const size = CELL * density
  const layout = getRegisteredDecorationLayout(grid)
  const sheet = FIRE_DETAIL === 'high' ? getFireSprites() : null
  const now = state.simulationTime || 0
  ctx.save()
  for (const trail of state.oilTrails) {
    if (trail.kind === 'carpet' || trail.expiresAt <= now) continue
    if (state.shadowOfWarEnabled && !state.visibilityMap?.[trail.y]?.[trail.x]?.visible) continue
    const x = (trail.x + 0.5) * TILE_SIZE - scroll.x
    const y = (trail.y + 0.5) * TILE_SIZE - scroll.y
    if (x < -40 || x > width + 40 || y < -40 || y > height + 40) continue
    if (covered(grid, layout, trail.x, trail.y)) continue
    const variant = (Math.imul(trail.x, 73856093) ^ Math.imul(trail.y, 19349663)) >>> 5 & 7
    const lit = trail.litAt != null
    ctx.globalAlpha = Math.min(1, (trail.expiresAt - now) / 550) *
      Math.max(0.15, 1 - (trail.suppression || 0) / FIRE_EXTINGUISH_SECONDS)
    for (let i = 0; i < links.length; i++) {
      const dx = links[i][0], dy = links[i][1]
      const next = getOilTrailAt(state, trail.x + dx, trail.y + dy)
      if (!next || next.kind === 'carpet' || (state.shadowOfWarEnabled && !state.visibilityMap?.[next.y]?.[next.x]?.visible)) continue
      if (covered(grid, layout, next.x, next.y)) continue
      if (dx && dy && (getOilTrailAt(state, trail.x + dx, trail.y) || getOilTrailAt(state, trail.x, trail.y + dy))) continue
      ctx.drawImage(atlas, i * size, size * 2, size, size,
        x + dx * TILE_SIZE / 2 - 24, y + dy * TILE_SIZE / 2 - 24, CELL, CELL)
    }
    // BUG-a4fca5d8b35f40fbad3923f5c43bf8b5: ignition changes only the flame overlay.
    // The ink spans roughly half the transparent stamp, about one 4 px tread.
    ctx.drawImage(atlas, variant * size, 0, size, size, x - 5, y - 5, 10, 10)
    if (!lit || grid?.[trail.y]?.[trail.x]?.fire) continue
    const frame = (Math.floor(now / 70) + variant * 3) & 15
    if (sheet) {
      const col = (frame % 8) * 64, row = (frame >> 3) * 128
      ctx.drawImage(sheet, col, row, 64, 128, x - 6, y - 15, 12, 19)
      ctx.globalAlpha *= 0.45
      ctx.drawImage(sheet, col, row + 256, 64, 128, x - 7, y - 26, 14, 22)
    } else {
      ctx.fillStyle = '#ffae19'
      ctx.beginPath()
      ctx.ellipse(x, y - 3, 2, 4 + Math.sin(frame), 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

// FEAT-0a09eb999bf5412eae0003d7b348e245
// Display-only relief artwork for optional signed ordinary land. The
// authoritative state stays in tile.landLevel; nothing here touches combat,
// targeting, attack, damage or weapon calculations.
import { TILE_SIZE } from '../config.js'
import { level, ordinary } from '../game/landRelief.js'

// One continuous cubic B-spline surface over tile-centre levels replaces
// the old per-tile mask domes. Every tile samples the same surface, so values
// agree exactly across tile edges (no vertical/horizontal seam lines) and the
// directional shade follows smooth diagonals instead of staircases. The basis
// reuses the previous convention; the surface has compact support of +/-2
// tiles, so a brush edit only invalidates the 5x5 window around it.
// Reuse fixed scratch buffers because shading preparation and the immediate
// sprite projection are synchronous; avoid allocating a basis per pixel or
// twice for every moving sprite on the visual hot path.
const horizontalBasis = new Float64Array(4)
const verticalBasis = new Float64Array(4)
function basis(t, output) {
  const t2 = t * t, t3 = t2 * t
  output[0] = (1 - t) * (1 - t) * (1 - t) / 6
  output[1] = (3 * t3 - 6 * t2 + 4) / 6
  output[2] = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6
  output[3] = t3 / 6
}

// Sample the surface at continuous tile-centre coordinates (fx, fy).
export function surfaceAt(grid, fx, fy) {
  const i = Math.floor(fx), j = Math.floor(fy)
  basis(fx - i, horizontalBasis)
  basis(fy - j, verticalBasis)
  let sum = 0
  for (let b = 0; b < 4; b++) {
    const wy = verticalBasis[b]
    if (!wy) continue
    for (let a = 0; a < 4; a++) {
      const wx = horizontalBasis[a]
      if (!wx) continue
      const z = level(grid, i - 1 + a, j - 1 + b)
      if (z) sum += wx * wy * z
    }
  }
  return sum
}

// Fast local variant used while baking: the caller supplies the exact 5x5
// window of levels covering tiles (x-2..x+2, y-2..y+2), row-major. The row
// comes from the y basis and the column from the x basis, just as surfaceAt.
function surfaceInWindow(window, x, y) {
  const i = Math.floor(x), j = Math.floor(y)
  basis(x - i, horizontalBasis)
  basis(y - j, verticalBasis)
  let sum = 0
  for (let b = 0; b < 4; b++) {
    const wy = verticalBasis[b]
    if (!wy) continue
    const row = (j - 1 + b) * 5
    for (let a = 0; a < 4; a++) {
      const wx = horizontalBasis[a]
      if (!wx) continue
      const z = window[row + (i - 1 + a)]
      if (z) sum += wx * wy * z
    }
  }
  return sum
}

// Relief tint belongs only on ordinary land. Test-only level fields can omit
// their terrain type, but game tiles carry an explicit type.
function compatible(grid, x, y) {
  const tile = grid[y]?.[x]
  return !!tile && (tile.type === undefined || ordinary(tile))
}

function edgeFeatherMask(grid, x, y) {
  return Number(!compatible(grid,x - 1,y)) |
    Number(!compatible(grid,x + 1,y)) << 1 |
    Number(!compatible(grid,x,y - 1)) << 2 |
    Number(!compatible(grid,x,y + 1)) << 3 |
    Number(!compatible(grid,x - 1,y - 1)) << 4 |
    Number(!compatible(grid,x + 1,y - 1)) << 5 |
    Number(!compatible(grid,x - 1,y + 1)) << 6 |
    Number(!compatible(grid,x + 1,y + 1)) << 7
}

function smooth(t) {
  const clamped = Math.max(0, Math.min(1, t))
  return clamped * clamped * (3 - 2 * clamped)
}

// Shade calibration: gradient gain reproduces the previous +/-1 relief
// contrast on both isolated mounds and patch edges; the body term keeps the
// familiar plateau tint. Higher levels deepen the shading naturally and the
// alpha cap keeps it bounded.
const SHADE_GAIN = 3.6
const BODY_GAIN = 0.13
const BODY_CLAMP = 3
const ALPHA_CAP = 0.65

// At most 1024 small procedural tiles per density (<=4 MiB at 1x, <=16 MiB at
// 2x), oldest entry evicted first. No source images, shading, or cache
// population during gameplay; bakes happen on map publication and local
// brush changes only.
const BAKE_CACHE_LIMIT = 1024
const bakeCaches = [new Map(), new Map()]
const layers = new WeakMap()

function bakeCache(density) {
  return bakeCaches[density > 1 ? 1 : 0]
}

function cacheBake(density, key, canvas) {
  const cache = bakeCache(density)
  if (cache.size >= BAKE_CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, canvas)
  return canvas
}

function bake(grid, x, y, density) {
  const size = TILE_SIZE * (density > 1 ? 2 : 1)
  // Exact 5x5 level window key: identical windows bake identical pixels.
  const window = new Array(25)
  const featherMask = edgeFeatherMask(grid, x, y)
  let key = String(density > 1 ? 2 : 1) + String.fromCharCode(featherMask)
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const z = level(grid, x + dx, y + dy)
      window[(dy + 2) * 5 + (dx + 2)] = z
      key += String.fromCharCode(z + 10)
    }
  }
  const cache = bakeCache(density)
  const cached = cache.get(key)
  if (cached) return cached
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx?.createImageData) return null
  const image = ctx.createImageData(size, size)
  const pixels = image.data
  for (let py = 0; py < size; py++) {
    const v = (py + 0.5) / size
    const fy = y - 0.5 + v
    for (let px = 0; px < size; px++) {
      const u = (px + 0.5) / size
      const fx = x - 0.5 + u
      // Window coordinates: tile (x,y) maps to [1.5, 2.5] plus the 0.06/0.08
      // shade offsets, which stay inside the 5x5 window (compact support).
      const wx = fx - x + 2, wy = fy - y + 2
      const body = surfaceInWindow(window, wx, wy)
      const gradient = surfaceInWindow(window, wx + 0.06, wy + 0.08) -
        surfaceInWindow(window, wx - 0.06, wy - 0.08)
      // Constant gain preserves the continuous field. A per-tile grain
      // seed previously restarted at every seam and made thin stripes.
      const shade = gradient * SHADE_GAIN * 1.42 +
        BODY_GAIN * Math.max(-BODY_CLAMP, Math.min(BODY_CLAMP, body))
      const i = (py * size + px) * 4
      pixels[i] = shade > 0 ? 255 : 25
      pixels[i + 1] = shade > 0 ? 234 : 25
      pixels[i + 2] = shade > 0 ? 178 : 23
      // Adjacent land tiles share one continuous shading field. Fade only
      // at a water/road/cliff/map edge where no relief tint may be drawn.
      // Nearest incompatible tile-square distance, including diagonals:
      // each neighbouring land tile then agrees even beside a road corner.
      const feather = Math.min(featherMask & 1 ? u * 2 : 1,
        featherMask & 2 ? (1 - u) * 2 : 1,
        featherMask & 4 ? v * 2 : 1,
        featherMask & 8 ? (1 - v) * 2 : 1,
        featherMask & 16 ? Math.hypot(u,v) * 2 : 1,
        featherMask & 32 ? Math.hypot(1 - u,v) * 2 : 1,
        featherMask & 64 ? Math.hypot(u,1 - v) * 2 : 1,
        featherMask & 128 ? Math.hypot(1 - u,1 - v) * 2 : 1)
      pixels[i + 3] = 255 * smooth(feather) * Math.min(ALPHA_CAP, Math.abs(shade))
    }
  }
  ctx.putImageData(image, 0, 0)
  return cacheBake(density, key, canvas)
}

function windowHasRelief(grid, x, y) {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (level(grid, x + dx, y + dy)) return true
    }
  }
  return false
}

export function prepareRelief(grid, enabled = true, editX, editY, pixelRatio = globalThis.window?.gameState?.canvasPixelRatio || globalThis.devicePixelRatio || 1) {
  if (!enabled) { layers.delete(grid); return }
  if (typeof document === 'undefined') return
  const density = pixelRatio > 1 ? 2 : 1
  const previous = editX == null ? null : layers.get(grid)
  const rows = previous || []
  // A brush edit changes the surface only within its compact support, so the
  // 5x5 window around the edited tile is the exact invalidation region.
  const first = previous ? Math.max(0, editY - 2) : 0
  const last = previous ? Math.min(grid.length, editY + 3) : grid.length
  for (let y = first; y < last; y++) {
    const row = rows[y] || []
    const left = previous ? Math.max(0, editX - 2) : 0
    const right = previous ? Math.min(grid[y].length, editX + 3) : grid[y].length
    for (let x = left; x < right; x++) {
      if (compatible(grid, x, y) && windowHasRelief(grid, x, y)) row[x] = bake(grid, x, y, density)
      else if (row[x]) row[x] = null
    }
    if (row.length) rows[y] = row
  }
  if (rows.length && (editX == null || rows.some(row => row?.some(Boolean)))) layers.set(grid, rows)
  else layers.delete(grid)
}

// A multi-tile editor event changes overlapping 5x5 windows. Apply all
// authoritative editor changes first, then prepare each affected tile once.
export function prepareReliefEditedTiles(grid, changes, pixelRatio = globalThis.window?.gameState?.canvasPixelRatio || globalThis.devicePixelRatio || 1) {
  if (!changes.length || typeof document === 'undefined') return
  const rows = layers.get(grid)
  if (!rows) {
    prepareRelief(grid, true, undefined, undefined, pixelRatio)
    return
  }
  const density = pixelRatio > 1 ? 2 : 1
  const affected = new Map()
  for (const { x, y } of changes) {
    for (let yy = Math.max(0,y - 2); yy < Math.min(grid.length,y + 3); yy++) {
      let columns = affected.get(yy)
      if (!columns) affected.set(yy, columns = new Set())
      for (let xx = Math.max(0,x - 2); xx < Math.min(grid[yy].length,x + 3); xx++) columns.add(xx)
    }
  }
  for (const [y, columns] of affected) {
    const row = rows[y] || []
    for (const x of columns) {
      if (compatible(grid, x, y) && windowHasRelief(grid, x, y)) row[x] = bake(grid,x,y,density)
      else if (row[x]) row[x] = null
    }
    if (row.length) rows[y] = row
  }
  if (!rows.some(row => row?.some(Boolean))) layers.delete(grid)
}

export function drawRelief(ctx, grid, scroll, x0, y0, x1, y1) {
  const rows = layers.get(grid)
  if (!rows) return
  // Nearest-neighbour alone does not remove fractional-translation canvas
  // edge antialiasing. Snap each *shared* destination boundary to the same
  // backing pixel, including fractional effective DPR; no gaps/overdraw
  // between the adjacent translucent tiles. Leave unknown/non-axis-aligned
  // contexts alone (the map canvas transform is axis-aligned).
  const matrix = ctx.getTransform?.()
  const aligned = matrix && matrix.a > 0 && matrix.d > 0 && !matrix.b && !matrix.c
  const smoothing = ctx.imageSmoothingEnabled
  ctx.imageSmoothingEnabled = false
  try {
    for (let y = y0; y < y1; y++) {
      const row = rows[y]
      if (!row) continue
      const top = y * TILE_SIZE - scroll.y
      const sy = aligned ? (Math.round(top * matrix.d + matrix.f) - matrix.f) / matrix.d : top
      const bottom = top + TILE_SIZE
      const h = aligned ? (Math.round(bottom * matrix.d + matrix.f) - matrix.f) / matrix.d - sy : TILE_SIZE
      for (let x = x0; x < x1 && x < row.length; x++) {
        if (!row[x] || !compatible(grid, x, y)) continue
        const left = x * TILE_SIZE - scroll.x
        const sx = aligned ? (Math.round(left * matrix.a + matrix.e) - matrix.e) / matrix.a : left
        const right = left + TILE_SIZE
        const w = aligned ? (Math.round(right * matrix.a + matrix.e) - matrix.e) / matrix.a - sx : TILE_SIZE
        ctx.drawImage(row[x],sx,sy,w,h)
      }
    }
  } finally {
    ctx.imageSmoothingEnabled = smoothing
  }
}

// The same continuous surface drives hill shading and sprite pitch.
export function pitchSprite(ctx, grid, unit, cx, cy) {
  const tx = unit.x / TILE_SIZE + 0.5, ty = unit.y / TILE_SIZE + 0.5
  const x = Math.floor(tx), y = Math.floor(ty)
  if (unit.flightState || unit.isAirUnit || unit.isNaval || unit.c5Drop ||
      (!level(grid,x,y) && !layers.get(grid)?.[y]?.[x])) return false
  const dx = Math.cos(unit.direction || 0), dy = Math.sin(unit.direction || 0)
  // Tile-centre sample coordinates are shifted half a tile relative to world
  // tile coordinates. Match the exact surface used for the baked artwork.
  const fx = tx - 0.5, fy = ty - 0.5
  let rise = surfaceAt(grid, fx + dx * 0.12, fy + dy * 0.12) -
    surfaceAt(grid, fx - dx * 0.12, fy - dy * 0.12)
  rise *= 6
  // Bound the tilt for high relief levels: presentation only, never control.
  if (rise > 0.85) rise = 0.85
  else if (rise < -0.85) rise = -0.85
  if (Math.abs(rise) < 0.002) return false
  ctx.save()
  ctx.translate(cx, cy)
  ctx.transform(1, -dx * rise * 0.52, 0, 1 - dy * rise * 0.52, 0, 0)
  ctx.translate(-cx, -cy)
  return true
}

const steps = 96
const turn = Math.PI * 2 / steps
const cosine = Float64Array.from({ length: steps }, (_,i) => Math.cos((i + 0.5) * turn))
const sine = Float64Array.from({ length: steps }, (_,i) => Math.sin((i + 0.5) * turn))

export function hasRelief(grid) {
  return layers.has(grid)
}

// Display-only tier palette: one continuous chain from the deepest depression
// through flat land to the highest hill. Level +/-1 keeps the historical
// colours, higher levels deepen them. Strings are precomputed once, so drawing
// allocates nothing per frame.
const tierColors = (() => {
  const lerp = (a, b, t) => {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16)
    const r = Math.round((pa >> 16) + ((pb >> 16) - (pa >> 16)) * t)
    const g = Math.round(((pa >> 8) & 255) + (((pb >> 8) & 255) - ((pa >> 8) & 255)) * t)
    const bl = Math.round((pa & 255) + ((pb & 255) - (pa & 255)) * t)
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)
  }
  const chain = []
  // Indices 0..8 are tiers -10..-2, deepening toward the red end; index 9 is
  // -1, 10 flat, 11 +1 and 12..20 are +2..+10 deepening toward amber.
  for (let z = 10; z >= 2; z--) chain.push(lerp('#ff933e', '#ff4d2e', (z - 1) / 9))
  chain.push('#ff933e')
  chain.push('#e8f4ff')
  chain.push('#ffe459')
  for (let z = 2; z <= 10; z++) chain.push(lerp('#ffe459', '#ff7a1a', (z - 1) / 9))
  return chain // index = tier + 10
})()

function tierWidth(tier) {
  return 1 + Math.min(2, Math.abs(tier))
}

function colorFor(tier) {
  return tierColors[Math.max(-10, Math.min(10, tier)) + 10]
}

// Reused scratch state keeps the per-frame overlay allocation-free.
const tierScratch = new Int8Array(steps)
const boundaryPool = Array.from({ length: steps + 1 }, () => ({ index: 0, from: 0, to: 0 }))
const MAX_BLENDED_BOUNDARIES = 24

// Display only. The caller owns the radius: the supplied circumference is the
// only geometry, sampled into terrain-coloured runs. Where a run meets a
// different tier, short crossfading sub-arcs ease the colour into the next
// segment so the contour reads as one smooth line instead of hard cuts. No
// new range computation, targeting, attack or damage behaviour.
export function drawTierRing(ctx, grid, unit, cx, cy, radius, width, viewportHeight, visibleTiles = null) {
  // The HUD is above the fog. Mask unknown cells before even reading their
  // elevation; a missing visibility map under fog is passed as an empty grid.
  const sampleLevel = (x, y) => visibleTiles === null || visibleTiles[y]?.[x]?.visible
    ? level(grid, x, y) : 0
  if (!(radius > 0)) return true
  const farX = Math.max(cx,width - cx), farY = Math.max(cy,viewportHeight - cy)
  if (cx + radius < -2 || cy + radius < -2 || cx - radius > width + 2 || cy - radius > viewportHeight + 2 ||
      (width && viewportHeight && farX * farX + farY * farY < (radius - 2) ** 2)) return true
  const wx = unit.x + TILE_SIZE / 2, wy = unit.y + TILE_SIZE / 2
  const origin = sampleLevel(Math.floor(wx / TILE_SIZE),Math.floor(wy / TILE_SIZE))
  // Circular tier samples of the supplied circumference.
  let visibleRelief = Boolean(origin)
  for (let i = 0; i < steps; i++) {
    const z = sampleLevel(Math.floor((wx + radius * cosine[i]) / TILE_SIZE),
      Math.floor((wy + radius * sine[i]) / TILE_SIZE))
    tierScratch[i] = z > 127 ? 127 : z < -127 ? -127 : z
    if (z) visibleRelief = true
  }
  // A hidden relief elsewhere must not alter even the ordinary HUD style.
  if (visibleTiles !== null && !visibleRelief) return false
  let boundaryCount = 0
  let firstChange = -1
  for (let i = 0; i < steps; i++) {
    const previous = tierScratch[(i - 1 + steps) % steps]
    if (tierScratch[i] === previous) continue
    if (firstChange < 0) firstChange = i
    if (boundaryCount < MAX_BLENDED_BOUNDARIES) {
      const boundary = boundaryPool[boundaryCount++]
      boundary.index = i
      boundary.from = previous > 10 ? 10 : previous < -10 ? -10 : previous
      boundary.to = tierScratch[i] > 10 ? 10 : tierScratch[i] < -10 ? -10 : tierScratch[i]
    }
  }
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (firstChange < 0) {
    // Entire circumference on one tier: still draw the single smooth contour.
    ctx.strokeStyle = colorFor(tierScratch[0])
    ctx.lineWidth = tierWidth(tierScratch[0])
    ctx.beginPath()
    ctx.arc(cx,cy,radius,0,steps * turn)
    ctx.stroke()
  } else {
    // Draw every run between change points, wrapping around the circle once.
    let start = firstChange
    const final = firstChange + steps
    for (let end = start + 1; end <= final; end++) {
      if (end < final && tierScratch[end % steps] === tierScratch[start % steps]) continue
      const tier = tierScratch[start % steps]
      ctx.strokeStyle = colorFor(tier)
      ctx.lineWidth = tierWidth(tier)
      ctx.beginPath()
      ctx.arc(cx,cy,radius,start * turn,end * turn)
      ctx.stroke()
      start = end
    }
    // Gentle transition curves: crossfade across +/-2.5 samples at every tier
    // boundary, stepping through the precomputed palette (no string churn).
    const blend = 2.5
    const segments = 5
    for (let k = 0; k < boundaryCount; k++) {
      const boundary = boundaryPool[k]
      const lineWidth = Math.max(tierWidth(boundary.from), tierWidth(boundary.to))
      for (let s = 0; s < segments; s++) {
        const f = (s + 0.5) / segments
        const eased = f * f * (3 - 2 * f)
        const fromIndex = boundary.from + 10, toIndex = boundary.to + 10
        const index = Math.round(fromIndex + (toIndex - fromIndex) * eased)
        const angle = (boundary.index - blend + 2 * blend * f) * turn
        const span = (2 * blend / segments) * turn * 1.15
        ctx.strokeStyle = colorFor(Math.max(-10, Math.min(10, index - 10)))
        ctx.lineWidth = lineWidth
        ctx.beginPath()
        ctx.arc(cx,cy,radius,angle - span / 2,angle + span / 2)
        ctx.stroke()
      }
    }
  }
  if (origin && ctx.fillText) {
    ctx.fillStyle = colorFor(origin)
    ctx.font = 'bold 13px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(origin < 0 ? '▼' : '▲',cx,cy + TILE_SIZE)
  }
  ctx.restore()
  return true
}

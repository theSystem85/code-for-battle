import { TILE_SIZE } from '../config.js'
import { level, slopeMask } from '../game/landRelief.js'

// The same continuous shoulder drives hill shading and sprite pitch.
// Mask order NW N NE W E SW S SE. Round the inside of reentrant corners.
function ramp(d) {
  d = Math.max(0, Math.min(1,d))
  return d * d * (3 - 2 * d)
}

export function height(mask,u,v) {
  // Quadratic B-spline weights agree across tile boundaries, even
  // where stair-stepped edges turn through a diagonal.
  const west = (1 - u) ** 2 / 2, east = u * u / 2
  const north = (1 - v) ** 2 / 2, south = v * v / 2
  const midX = 1 - west - east, midY = 1 - north - south
  const missing =
    north * ((mask & 128 ? west : 0) + (mask & 64 ? midX : 0) + (mask & 32 ? east : 0)) +
    midY * ((mask & 16 ? west : 0) + (mask & 8 ? east : 0)) +
    south * ((mask & 4 ? west : 0) + (mask & 2 ? midX : 0) + (mask & 1 ? east : 0))
  if (mask === 255) return ramp((0.55 - missing) / 0.14)
  return ramp(1 - 2 * missing)
}

// At most 512 small procedural masks per density, 8 MiB at 2x.
// No source images, shading, or cache population during gameplay.
const masks = new Map()
const layers = new WeakMap()

function bake(mask,z,density) {
  const size = TILE_SIZE * density
  const key = size * 512 + mask + (z < 0 ? 256 : 0)
  if (masks.has(key)) return masks.get(key)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx?.createImageData) return null
  const image = ctx.createImageData(size,size)
  const pixels = image.data
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size
    const h = height(mask,u,v)
    const light = z * (height(mask,u + 0.06,v + 0.08) - height(mask,u - 0.06,v - 0.08))
    const grain = Math.sin(x * 11 + y * 37) * 0.035
    const shade = light * (1.42 + grain) + z * h * 0.13
    const i = (y * size + x) * 4
    pixels[i] = shade > 0 ? 255 : 25
    pixels[i + 1] = shade > 0 ? 234 : 25
    pixels[i + 2] = shade > 0 ? 178 : 23
    const feather = Math.min(mask & 16 ? u : 1,mask & 8 ? 1 - u : 1,
      mask & 64 ? v : 1,mask & 2 ? 1 - v : 1)
    pixels[i + 3] = 255 * ramp(feather * 4) * Math.min(0.65,Math.abs(shade))
  }
  ctx.putImageData(image,0,0)
  masks.set(key,canvas)
  return canvas
}

export function prepareRelief(grid, enabled = true, editX, editY, pixelRatio = globalThis.window?.gameState?.canvasPixelRatio || globalThis.devicePixelRatio || 1) {
  if (!enabled) { layers.delete(grid); return }
  if (typeof document === 'undefined') return
  const density = pixelRatio > 1 ? 2 : 1
  const previous = editX == null ? null : layers.get(grid)
  const rows = previous || []
  const first = previous ? Math.max(0,editY - 1) : 0
  const last = previous ? Math.min(grid.length,editY + 2) : grid.length
  for (let y = first; y < last; y++) {
    const row = rows[y] || []
    const left = previous ? Math.max(0,editX - 1) : 0
    const right = previous ? Math.min(grid[y].length,editX + 2) : grid[y].length
    for (let x = left; x < right; x++) {
      const z = level(grid,x,y)
      if (z) row[x] = bake(slopeMask(grid,x,y),z,density)
      else if (row[x]) row[x] = null
    }
    if (row.length) rows[y] = row
  }
  if (rows.length && (editX == null || rows.some(row => row?.some(Boolean)))) layers.set(grid,rows)
  else layers.delete(grid)
}

export function drawRelief(ctx,grid,scroll,x0,y0,x1,y1) {
  const rows = layers.get(grid)
  if (!rows) return
  for (let y = y0; y < y1; y++) {
    const row = rows[y]
    if (!row) continue
    for (let x = x0; x < x1 && x < row.length; x++) {
      if (row[x]) ctx.drawImage(row[x],x * TILE_SIZE - scroll.x,y * TILE_SIZE - scroll.y,TILE_SIZE,TILE_SIZE)
    }
  }
}

export function pitchSprite(ctx,grid,unit,cx,cy) {
  const tx = unit.x / TILE_SIZE + 0.5, ty = unit.y / TILE_SIZE + 0.5
  const x = Math.floor(tx), y = Math.floor(ty)
  const z = level(grid,x,y)
  if (!z || unit.flightState || unit.isAirUnit || unit.isNaval || unit.c5Drop) return false
  const mask = slopeMask(grid,x,y)
  if (!mask) return false
  const u = tx - x, v = ty - y
  const dx = Math.cos(unit.direction || 0), dy = Math.sin(unit.direction || 0)
  const rise = z * (height(mask,u + dx * 0.12,v + dy * 0.12) - height(mask,u - dx * 0.12,v - dy * 0.12))
  if (Math.abs(rise) < 0.002) return false
  ctx.save()
  ctx.translate(cx,cy)
  ctx.transform(1, -dx * rise * 0.52, 0, 1 - dy * rise * 0.52, 0, 0)
  ctx.translate(-cx,-cy)
  return true
}

const steps = 96
const turn = Math.PI * 2 / steps
const cosine = Float64Array.from({ length: steps }, (_,i) => Math.cos((i + 0.5) * turn))
const sine = Float64Array.from({ length: steps }, (_,i) => Math.sin((i + 0.5) * turn))

export function hasRelief(grid) {
  return layers.has(grid)
}

// Display only. The caller owns the radius. Split the existing circumference
// into runs by terrain, using line weight as a second cue alongside colour.
export function drawTierRing(ctx, grid, unit, cx, cy, radius, width, viewportHeight) {
  if (!(radius > 0)) return
  const farX = Math.max(cx,width - cx), farY = Math.max(cy,viewportHeight - cy)
  if (cx + radius < -2 || cy + radius < -2 || cx - radius > width + 2 || cy - radius > viewportHeight + 2 ||
      (width && viewportHeight && farX * farX + farY * farY < (radius - 2) ** 2)) return
  const wx = unit.x + TILE_SIZE / 2, wy = unit.y + TILE_SIZE / 2
  const origin = level(grid,Math.floor(wx / TILE_SIZE),Math.floor(wy / TILE_SIZE))
  let start = 0, previous
  ctx.save()
  for (let i = 0; i <= steps; i++) {
    const z = i === steps ? null : level(grid,Math.floor((wx + radius * cosine[i]) / TILE_SIZE),
      Math.floor((wy + radius * sine[i]) / TILE_SIZE))
    if (z === previous) continue
    if (i) {
      const tier = previous || origin
      ctx.strokeStyle = tier < 0 ? '#ff933e' : tier > 0 ? '#ffe459' : '#e8f4ff'
      ctx.lineWidth = previous < 0 ? 3 : previous > 0 ? 2 : 1
      ctx.beginPath()
      ctx.arc(cx,cy,radius,start * turn,i * turn)
      ctx.stroke()
    }
    start = i
    previous = z
  }
  if (origin && ctx.fillText) {
    ctx.fillStyle = origin < 0 ? '#ff933e' : '#ffe459'
    ctx.font = 'bold 13px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(origin < 0 ? '▼' : '▲',cx,cy + TILE_SIZE)
  }
  ctx.restore()
}

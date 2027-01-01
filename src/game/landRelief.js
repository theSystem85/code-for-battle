// Optional signed ordinary land. Never write cliffLevel or change passability.
export const MAX_LAND_LEVEL = 10
export const NEW_MAP_LAND_FLATTENING = 70

export function flattening(value) {
  return value == null || value === '' || !Number.isFinite(Number(value))
    ? 100 : Math.min(100, Math.max(0, Math.round(Number(value))))
}

// Only fresh selection defaults to 70%; legacy saves/snapshots remain flat.
export function newMapFlattening(value) {
  return value == null || value === '' || !Number.isFinite(Number(value))
    ? NEW_MAP_LAND_FLATTENING : flattening(value)
}

// Independent Map Settings bounds: highest raise 0..+10, deepest lower 0..-10.
// Defaults keep the legacy +/-1 behaviour exactly.
export function landLevelBound(value, fallback = 1) {
  if (value == null || value === '') return fallback
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(MAX_LAND_LEVEL, Math.max(0, Math.round(n)))
}

export function reliefBounds(state) {
  return {
    max: landLevelBound(state?.mapLandMaxLevel),
    deep: landLevelBound(state?.mapLandDeepLevel)
  }
}

export function ordinary(tile) {
  return tile?.type === 'land' && !tile.cliffLevel && !tile.cliffApproach &&
    !tile.bridge && !tile.bridgeGap && !tile.airstripStreet && !tile.cityStreet && !tile.cityBuilding
}

export function level(grid, x, y) {
  const tile = grid?.[y]?.[x]
  return tile && Object.hasOwn(tile, 'landLevel') ? tile.landLevel : 0
}

// Shared with the continuous relief shader: it samples a 5x5 window around
// each tile. Any differing sample, including diagonals, means the visible
// tile is not an entirely flat surface on either side of the elevation seam.
export const RELIEF_SURFACE_RADIUS = 2

export function touchesReliefEdge(grid, x, y) {
  const z = level(grid, x, y)
  for (let dy = -RELIEF_SURFACE_RADIUS; dy <= RELIEF_SURFACE_RADIUS; dy++) {
    for (let dx = -RELIEF_SURFACE_RADIUS; dx <= RELIEF_SURFACE_RADIUS; dx++) {
      if ((dx || dy) && level(grid, x + dx, y + dy) !== z) return true
    }
  }
  return false
}

// Slopes face inward from the perimeter, leaving level zero entirely flat.
export function slopeMask(grid, x, y) {
  const z = level(grid,x,y)
  if (!z) return 0
  let mask = 0
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (dx || dy) mask = mask * 2 + Number(level(grid,x + dx,y + dy) !== z)
  }
  return mask
}

// Signed magnitudes are drawn uniformly within the configured positive and
// negative caps so large "Highest land" / "Deepest land" values show up without
// waiting for a long placement cycle.
function pickReliefLevel(random, max, deep) {
  if (!max && !deep) return 0
  if (!max) return -(1 + Math.floor(random() * deep))
  if (!deep) return 1 + Math.floor(random() * max)
  if (random() < 0.5) return 1 + Math.floor(random() * max)
  return -(1 + Math.floor(random() * deep))
}

export function reserveRelief(grid, percent, random, protectedTiles, maxLevel = 1, deepLevel = 1) {
  const amount = 100 - flattening(percent)
  if (!amount) return
  const max = landLevelBound(maxLevel)
  const deep = landLevelBound(deepLevel)
  if (!max && !deep) return
  const w = grid[0].length, h = grid.length
  const count = Math.ceil(w * h * amount / 55000)
  const placed = 0
  for (let attempt = 0; attempt < count * 15 && placed < count; attempt++) {
    const rx = 3 + Math.floor(random() * 4), ry = 3 + Math.floor(random() * 3)
    const cx = Math.floor(random() * w), cy = Math.floor(random() * h)
    if (cx <= rx || cy <= ry || cx + rx >= w - 1 || cy + ry >= h - 1) continue
    const skew = random() * 0.6 - 0.3
    const cells = []
    let free = true
    for (let y = -ry; y <= ry && free; y++) for (let x = -rx; x <= rx; x++) {
      if ((x / rx) ** 2 + (y / ry) ** 2 + skew * x * y / (rx * ry) > 1.06) continue
      if (protectedTiles.has(`${cx + x},${cy + y}`)) { free = false; break }
      cells.push([cx + x,cy + y])
    }
    if (!free) continue
    const z = pickReliefLevel(random, max, deep)
    if (!z) continue
    for (const [x,y] of cells) {
      grid[y][x].landLevel = z
      protectedTiles.add(`${x},${y}`)
    }
  }
}

// Fixed shores, lake, river fallback and mandatory road connections win
// conflicts. Erode the affected edge by one tile for the shoreline artwork.
export function reconcileRelief(grid) {
  for (let y = 0; y < grid.length; y++) for (let x = 0; x < grid[y].length; x++) {
    const tile = grid[y][x]
    if (!tile.landLevel) continue
    if (!ordinary(tile) || touchesWater(grid,x,y)) delete tile.landLevel
  }
}

export function touchesWater(grid,x,y) {
  for (let j = y - 1; j <= y + 1; j++) for (let i = x - 1; i <= x + 1; i++) {
    if (grid[j]?.[i]?.type === 'water') return true
  }
  return false
}

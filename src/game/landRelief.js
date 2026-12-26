// FEAT-0a09eb999bf5412eae0003d7b348e245
// Optional signed ordinary land. Never write cliffLevel or change passability.
export function flattening(value) {
  return value == null || value === '' || !Number.isFinite(Number(value))
    ? 100 : Math.min(100, Math.max(0, Math.round(Number(value))))
}

export function ordinary(tile) {
  return tile?.type === 'land' && !tile.cliffLevel && !tile.cliffApproach &&
    !tile.bridge && !tile.bridgeGap && !tile.airstripStreet && !tile.cityStreet && !tile.cityBuilding
}

export function level(grid, x, y) {
  return grid?.[y]?.[x]?.landLevel || 0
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

export function reserveRelief(grid, percent, random, protectedTiles) {
  const amount = 100 - flattening(percent)
  if (!amount) return
  const w = grid[0].length, h = grid.length
  const count = Math.ceil(w * h * amount / 55000)
  let placed = 0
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
    const z = placed++ % 2 ? -1 : 1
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

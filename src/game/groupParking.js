import { TILE_SIZE } from '../config.js'
import { isGroundUnit } from '../utils/groundUnit.js'
import { hasBlockingBuilding } from '../utils/buildingPassability.js'

// Map-only reservations for a manual group move. No new state is persisted.
export function allocateGroundMoveTiles(selected, worldX, worldY, mapGrid, allUnits = []) {
  const members = selected.filter(unit => isGroundUnit(unit) && !unit.factoryExit &&
    !unit.embarkedOnId && !unit.transportOperation && !unit.transportTransfer &&
    !(unit.crew && typeof unit.crew === 'object' && !unit.crew.commander))
  const result = new Map()
  if (members.length < 2) return result
  const width = mapGrid?.[0]?.length || 0
  const height = mapGrid?.length || 0
  if (!width || !height || !Number.isFinite(worldX) || !Number.isFinite(worldY)) return result

  const memberIds = new Set(members.map(unit => unit.id))
  const reserved = new Set()
  const key = (x, y) => y * width + x
  for (const unit of allUnits) {
    if (!isGroundUnit(unit) || unit.health <= 0 || memberIds.has(unit.id) || unit.embarkedOnId) continue
    const x = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
    const y = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
    if (x >= 0 && x < width && y >= 0 && y < height) reserved.add(key(x, y))
    const target = unit.moveTarget
    if (target && target.x >= 0 && target.x < width && target.y >= 0 && target.y < height) {
      reserved.add(key(target.x, target.y))
    }
  }

  const isFree = (x, y) => {
    const tile = mapGrid[y]?.[x]
    return Boolean(tile && !reserved.has(key(x, y)) && tile.type !== 'water' &&
      tile.type !== 'rock' && !tile.seedCrystal && !hasBlockingBuilding(tile))
  }
  const columns = Math.ceil(Math.sqrt(members.length))
  const rows = Math.ceil(members.length / columns)
  const spacing = TILE_SIZE * 1.2
  // Limit the search around the desired parking cluster; never select the
  // same tile simply because all nearby spaces are occupied.
  const limit = Math.min(Math.max(width, height), Math.max(4, columns + 2))
  members.forEach((unit, index) => {
    const row = Math.floor(index / columns)
    const countInRow = Math.min(columns, members.length - row * columns)
    const offset = unit.formationActive && unit.formationOffset ? unit.formationOffset : {
      x: (index % columns - (countInRow - 1) / 2) * spacing,
      y: (row - (rows - 1) / 2) * spacing
    }
    const px = Math.max(0, Math.min(width - 1, Math.floor((worldX + offset.x) / TILE_SIZE)))
    const py = Math.max(0, Math.min(height - 1, Math.floor((worldY + offset.y) / TILE_SIZE)))
    let chosen = null
    for (let radius = 0; radius <= limit && !chosen; radius++) {
      let bestDistance = Infinity
      for (let y = Math.max(0, py - radius); y <= Math.min(height - 1, py + radius); y++) {
        for (let x = Math.max(0, px - radius); x <= Math.min(width - 1, px + radius); x++) {
          if (Math.max(Math.abs(x - px), Math.abs(y - py)) !== radius || !isFree(x, y)) continue
          const distance = (x - px) ** 2 + (y - py) ** 2
          if (distance < bestDistance) {
            bestDistance = distance
            chosen = { x, y }
          }
        }
      }
    }
    result.set(unit.id, chosen)
    if (chosen) reserved.add(key(chosen.x, chosen.y))
  })
  return result
}

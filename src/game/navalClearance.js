import { TILE_SIZE } from '../config.js'
import { getNavalHullDimensions, isWaterPassableTile } from '../utils/navalUtils.js'
import { riverHullFits } from './riverFlow.js'

const hullOffsets = new Map()
const turnRadii = new Map()

// Only called for a ship whose next waypoint lies behind its bow. The scan
// is bounded by the hull radius and does not allocate in the simulation loop.
export function navalTurnBlocked(grid, unit) {
  let radius = turnRadii.get(unit.type)
  if (radius === undefined) {
    radius = getNavalHullDimensions(unit.type).length / (2 * TILE_SIZE)
    turnRadii.set(unit.type, radius)
  }
  const cx = (unit.x + TILE_SIZE / 2) / TILE_SIZE
  const cy = (unit.y + TILE_SIZE / 2) / TILE_SIZE
  for (let y = Math.floor(cy - radius); y <= Math.floor(cy + radius); y++) {
    for (let x = Math.floor(cx - radius); x <= Math.floor(cx + radius); x++) {
      const dx = Math.max(0, x - cx, cx - x - 1)
      const dy = Math.max(0, y - cy, cy - y - 1)
      if (dx * dx + dy * dy < radius * radius && !isWaterPassableTile(grid, x, y)) return true
    }
  }
  return false
}

// Reserve the full turning circle, plus room for the continuous route between
// sampled tile centers. This is planning work, never a per-frame hull scan.
export function createNavalClearanceCheck(mapGrid, type, start = null) {
  const hull = getNavalHullDimensions(type)
  const beam = hull.width / (2 * TILE_SIZE) + .05
  const radius = hull.length / (2 * TILE_SIZE) + 0.75
  let offsets = hullOffsets.get(radius)
  if (!offsets) {
    offsets = []
    const reach = Math.ceil(radius + 0.5)
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const distance = Math.hypot(Math.max(0, Math.abs(dx) - 0.5), Math.max(0, Math.abs(dy) - 0.5))
        if (distance < radius) offsets.push({ dx, dy, distance })
      }
    }
    offsets.sort((a, b) => a.distance - b.distance)
    hullOffsets.set(radius, offsets)
  }
  const distances = new Map()
  const width = mapGrid[0].length
  function clearance(x, y) {
    const key = y * width + x
    if (distances.has(key)) return distances.get(key)
    let nearest = radius
    for (const offset of offsets) {
      if (!isWaterPassableTile(mapGrid, x + offset.dx, y + offset.dy)) {
        // Use hull width for the gap between piers.
        // Continuous hull collision still checks the actual heading.
        if (offset.distance >= beam && mapGrid[y + offset.dy]?.[x + offset.dx]?.bridgePier) continue
        nearest = offset.distance
        break
      }
    }
    distances.set(key, nearest)
    return nearest
  }
  const initial = start ? clearance(start.x, start.y) : radius
  const isClear = (x, y) => {
    if (!isWaterPassableTile(mapGrid, x, y)) return false
    // Saved/spawned ships may already be too close to shore. Let them leave
    // that pocket with steadily increasing clearance instead of trapping them.
    const required = start
      ? Math.min(radius, initial + Math.hypot(x - start.x, y - start.y) * 0.5)
      : radius
    return clearance(x, y) + 1e-9 >= required ||
      riverHullFits(mapGrid, x, y, hull.length / TILE_SIZE, hull.width / TILE_SIZE, isWaterPassableTile)
  }
  // The escape allowance is for departure only. A narrow river destination
  // may instead be reached along the channel and exited in reverse.
  isClear.isSafeDestination = (x, y) => isWaterPassableTile(mapGrid, x, y) &&
    (clearance(x, y) + 1e-9 >= radius ||
      riverHullFits(mapGrid, x, y, hull.length / TILE_SIZE, hull.width / TILE_SIZE, isWaterPassableTile))
  return isClear
}

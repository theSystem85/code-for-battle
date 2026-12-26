import { TILE_SIZE } from '../config.js'
import { buildingPerspective, projectBuildingSourcePoint } from './buildingPerspective.js'

// Decorative smoke only: source-art coordinates, not image backing DPI or a
// saved simulation field. Keep one array per ordinary building/config/size.
// This helper changes neither emission timing, count nor RNG consumption.
const projections = new WeakMap()

export function getProjectedBuildingSmokeSpots(building, config) {
  if (!building || !buildingPerspective[building.type] || !config?.smokeSpots?.length) return null
  const width = building.width * TILE_SIZE
  const height = building.height * TILE_SIZE
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return null
  const cached = projections.get(building)
  if (cached?.spots === config.smokeSpots && cached.width === width && cached.height === height && cached.type === building.type) return cached.result
  const result = config.smokeSpots.map(spot => {
    const point = projectBuildingSourcePoint(building.type, width, height, spot.x, spot.y)
    return { scaledX: point.x, scaledY: point.y }
  })
  projections.set(building, { type: building.type, spots: config.smokeSpots, width, height, result })
  return result
}

import { buildingData } from '../data/buildingData.js'
import { findPathForOwner } from '../units.js'
import { getAirstripParkingSpots } from '../utils/airstripUtils.js'
import { hasBlockingBuilding } from '../utils/buildingPassability.js'
import { canPave } from '../ai/harvesterStreets.js'
import { hangarExitPosition } from '../game/factoryExit.js'

// FEAT-bd8ce229e5bf43beaeba97224230a839
export function planHangarStreet(state, hangar) {
  const { mapGrid, buildings, humanPlayer } = state
  const strips = buildings.filter(building => building.type === 'airstrip' && building.owner === humanPlayer &&
    building.health > 0 && !building.isBeingSold && !building.destroyed)
  if (!strips.length) return { status: 'no-airstrip', tiles: [] }

  const width = mapGrid[0].length
  const start = hangarExitPosition(hangar, width, mapGrid.length)
  const blueprints = new Set()
  for (const blueprint of state.blueprints || []) {
    const info = buildingData[blueprint.type]
    if (!info || blueprint.type === 'street') continue
    for (let dy = 0; dy < info.height; dy++) {
      for (let dx = 0; dx < info.width; dx++) blueprints.add((blueprint.y + dy) * width + blueprint.x + dx)
    }
  }
  function canRoute(x, y) {
    if (x >= hangar.x && x < hangar.x + 3 && y >= hangar.y && y < hangar.y + 3) return false
    const tile = mapGrid[y]?.[x]
    if (!tile || tile.seedCrystal || tile.impassable || hasBlockingBuilding(tile) || blueprints.has(y * width + x)) return false
    return tile.type === 'street' || tile.airstripStreet || canPave(tile, mapGrid, x, y)
  }
  if (!canRoute(start.x, start.y)) return { status: 'blocked', tiles: [] }

  const destinations = strips.flatMap(getAirstripParkingSpots).filter(spot => canRoute(spot.x, spot.y))
  const distance = spot => Math.abs(spot.x - start.x) + Math.abs(spot.y - start.y)
  destinations.sort((a, b) => distance(a) - distance(b))
  const options = { cardinalOnly: true, strictDestination: true, tileFilter: canRoute }
  for (const destination of destinations) {
    const route = findPathForOwner(start, destination, mapGrid, null, humanPlayer, options)
    if (!route.length) continue
    const tiles = route.filter(({ x, y }) => canPave(mapGrid[y][x], mapGrid, x, y))
    if (canPave(mapGrid[start.y][start.x], mapGrid, start.x, start.y) &&
      (tiles[0]?.x !== start.x || tiles[0]?.y !== start.y)) tiles.unshift(start)
    return { status: tiles.length ? 'buildable' : 'connected', tiles }
  }
  return { status: 'blocked', tiles: [] }
}

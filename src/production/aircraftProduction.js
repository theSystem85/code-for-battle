import { claimAirstripParkingSlot } from '../utils/airstripUtils.js'
import { hasBlockingBuilding } from '../utils/buildingPassability.js'

import { aircraftProductionSites, isQuadcopterType } from './aircraftProductionRules.js'
export { AIRCRAFT_TYPES, HANGAR_PREREQUISITES, PLANE_FACTORY_AIRCRAFT, QUADCOPTER_TYPES, isQuadcopterType } from './aircraftProductionRules.js'

export function isOperationalPlaneFactory(building, owner) {
  return building.type === 'planeFactory' && building.owner === owner &&
    building.health > 0 && !building.isBeingSold && !building.destroyed
}

export function aircraftProductionRequirement(type) {
  if (isQuadcopterType(type)) return 'Requires a completed Drone Factory'
  if (type === 'rescueHelicopter') return 'Requires an operational Helipad and Hospital'
  if (type === 'apache') return 'Requires a Plane Factory, Helipad or Airstrip'
  if (type === 'f22Raptor') return 'Requires a Plane Factory or Airstrip'
  return 'Requires a Plane Factory'
}

export function isAircraftProducer(building, type, owner) {
  return building?.owner === owner && building.health > 0 && !building.isBeingSold &&
    !building.destroyed && (type !== 'rescueHelicopter' || (building.constructionFinished !== false && building.powered !== false && building.isPowered !== false)) && (!isQuadcopterType(type) || building.constructionFinished === true) && aircraftProductionSites[type]?.includes(building.type)
}

export function findAircraftProducer(buildings, type, owner, factoryId = null) {
  const sites = aircraftProductionSites[type]
  if (type === 'rescueHelicopter' && !buildings.some(b => b.type === 'hospital' && b.owner === owner && b.health > 0 && b.constructionFinished !== false && !b.isBeingSold && !b.destroyed && b.powered !== false && b.isPowered !== false && !b.lowPower)) return null
  let best = null
  let priority = Infinity
  for (const building of buildings) {
    if (!isAircraftProducer(building, type, owner)) continue
    if (factoryId && building.id === factoryId) return building
    const rank = sites.indexOf(building.type)
    if (rank >= priority) continue
    best = building
    priority = rank
  }
  return best
}

export function getAircraftProductionSpeed(producer) {
  return producer?.type === 'planeFactory' ? 3 : 1
}

export function getAircraftSpawnBlock(producer, type, mapGrid, occupancy) {
  if (producer.type === 'helipad' && producer.landedUnitId) return 'a free Helipad'
  if (producer.type === 'airstrip' && !(claimAirstripParkingSlot(producer) >= 0)) return 'an open Airstrip parking bay'
  if (type === 'c5Galaxy' && !findGalaxySpawnTile(producer, mapGrid, occupancy)) return 'a clear Hangar apron'
  return ''
}

export function isGroundAircraftDelivery(unit) {
  return Boolean(unit.aircraftDelivery && (unit.type === 'f22Raptor' || unit.type === 'c5Galaxy'))
}

export function findGalaxySpawnTile(factory, mapGrid, occupancy) {
  const edgeY = factory.y + (factory.height || 3)
  const edgeX = factory.x + (factory.width || 3)
  const candidates = [
    [factory.x + 1, edgeY + 1],
    [factory.x + 2, edgeY + 1],
    [factory.x - 2, edgeY - 1],
    [edgeX + 1, edgeY - 1]
  ]
  for (const [x, y] of candidates) {
    let clear = true
    for (let row = y - 1; row <= y + 1 && clear; row++) {
      for (let column = x - 1; column <= x + 1; column++) {
        const tile = mapGrid?.[row]?.[column]
        if (!tile || tile.type === 'water' || tile.type === 'rock' || hasBlockingBuilding(tile) || tile.seedCrystal ||
          tile.airstripStreet || tile.impassable || occupancy?.[row]?.[column] > 0) {
          clear = false
          break
        }
      }
    }
    if (clear) return { x, y }
  }
  return null
}

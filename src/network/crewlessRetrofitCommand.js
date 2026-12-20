import { getBuildingIdentifier } from '../utils.js'

const isId = value => (typeof value === 'string' && value.length > 0 && value.length <= 160) || Number.isSafeInteger(value)

export function resolveCrewlessRetrofitCommand(payload, partyId, units, buildings) {
  if (typeof partyId !== 'string' || !partyId || !isId(payload?.factoryId) ||
      !Array.isArray(payload.unitIds) || payload.unitIds.length === 0 || payload.unitIds.length > 256 ||
      !payload.unitIds.every(isId)) return null
  const factories = buildings.filter(building => building?.owner === partyId && building.type === 'droneFactory' &&
    String(getBuildingIdentifier(building)) === String(payload.factoryId))
  if (factories.length !== 1) return null
  const candidates = new Map(units.filter(unit => unit?.owner === partyId && isId(unit.id)).map(unit => [String(unit.id), unit]))
  const selected = [...new Set(payload.unitIds.map(String))].sort().map(id => candidates.get(id))
  if (selected.some(unit => !unit)) return null
  return { factory: factories[0], units: selected }
}

export function resolveDroneFactoryRally(payload, partyId, buildings, mapGrid) {
  if (typeof partyId !== 'string' || !partyId || !isId(payload?.factoryId)) return null
  const { tileX, tileY } = payload
  if (!Number.isSafeInteger(tileX) || !Number.isSafeInteger(tileY) || tileX < 0 || tileY < 0 || !mapGrid?.[tileY]?.[tileX]) return null
  const candidates = buildings.filter(building => building?.owner === partyId && building.type === 'droneFactory' &&
    building.health > 0 && !building.isBeingSold && !building.isBeingBuilt && String(getBuildingIdentifier(building)) === String(payload.factoryId))
  return candidates.length === 1 ? { factory: candidates[0], rallyPoint: { x: tileX, y: tileY } } : null
}

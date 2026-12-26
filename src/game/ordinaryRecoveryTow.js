import { fixedOccupancyCount, movableOccupancyCount } from './occupancyTags.js'

const ORDINARY_SERVICE_WRECKS = new Set(['harvester', 'tankerTruck', 'ambulance', 'fireEngine', 'recoveryTank'])
const normalizeOwner = owner => owner === 'player' ? 'player1' : owner

export const COMPACT_WRECK_TOW_TILES = 0.8
export const OPEN_WRECK_TOW_TILES = 1.25

/** Own, attached ordinary service wrecks only. Other recovery behavior is unchanged. */
export function isOrdinaryAttachedServiceWreck(tank, wreck) {
  const owner = normalizeOwner(tank?.owner)
  return tank?.type === 'recoveryTank' && tank.id != null && wreck?.towedBy === tank.id &&
    typeof owner === 'string' && owner.length > 0 && owner === normalizeOwner(wreck.owner) &&
    !wreck.navalSinking && ORDINARY_SERVICE_WRECKS.has(wreck.unitType)
}

/**
 * A bounded centre-tile clearance check for the additional ordinary towing gap.
 * Do not change pathfinding or collision geometry: only extend the existing pose
 * on a clear map cell, otherwise retain its original compact spacing. Exclude
 * the two existing occupants themselves, not other units or fixed blockers.
 */
export function getOrdinaryWreckTowDistance(tank, wreck, occupancyMap, tileSize, ux, uy) {
  const compact = tileSize * COMPACT_WRECK_TOW_TILES
  if (!isOrdinaryAttachedServiceWreck(tank, wreck) || !occupancyMap?.length || !occupancyMap[0]?.length) return compact
  const tankTileX = Math.floor((tank.x + tileSize / 2) / tileSize)
  const tankTileY = Math.floor((tank.y + tileSize / 2) / tileSize)
  const mapWidth = occupancyMap[0].length * tileSize
  const mapHeight = occupancyMap.length * tileSize
  // Check the intervening centre cell and endpoint. Constant two probes per
  // attached ordinary tow tick, no map/entity scan or allocations.
  for (let distance = tileSize; distance <= tileSize * OPEN_WRECK_TOW_TILES; distance += tileSize * 0.25) {
    const x = tank.x - ux * distance
    const y = tank.y - uy * distance
    if (x < 0 || y < 0 || x + tileSize > mapWidth || y + tileSize > mapHeight) return compact
    const tx = Math.floor((x + tileSize / 2) / tileSize)
    const ty = Math.floor((y + tileSize / 2) / tileSize)
    const cell = occupancyMap[ty]?.[tx]
    if (!Number.isFinite(cell) || fixedOccupancyCount(cell) > 0) return compact
    // The logical wreck footprint must not extend into a fixed neighbouring
    // tile merely because its centre happened to be clear. At most four
    // ordinary tile cells, irrespective of map size or entity count.
    const minX = Math.floor(x / tileSize), maxX = Math.ceil((x + tileSize) / tileSize) - 1
    const minY = Math.floor(y / tileSize), maxY = Math.ceil((y + tileSize) / tileSize) - 1
    for (let fy = minY; fy <= maxY; fy++) for (let fx = minX; fx <= maxX; fx++) {
      const footprintCell = occupancyMap[fy]?.[fx]
      if (!Number.isFinite(footprintCell) || fixedOccupancyCount(footprintCell) > 0) return compact
    }
    const ownTankCell = tx === tankTileX && ty === tankTileY && tank.tileX === tankTileX && tank.tileY === tankTileY && !tank.factoryExit ? 1 : 0
    const ownWreckCell = tx === wreck.occupancyTileX && ty === wreck.occupancyTileY ? 1 : 0
    if (movableOccupancyCount(cell) > ownTankCell + ownWreckCell) return compact
  }
  return tileSize * OPEN_WRECK_TOW_TILES
}

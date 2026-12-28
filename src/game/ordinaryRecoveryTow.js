import { fixedOccupancyCount, movableOccupancyCount } from './occupancyTags.js'

const ORDINARY_SERVICE_WRECKS = new Set(['harvester', 'tankerTruck', 'ambulance', 'fireEngine', 'recoveryTank'])
const normalizeOwner = owner => owner === 'player' ? 'player1' : owner

export const COMPACT_WRECK_TOW_TILES = 0.8
export const OPEN_WRECK_TOW_TILES = 1.25 // fixed workshop alignment radius
export const ROAD_TOW_TILES = 1.5
const MAX_TRAILER_ANGLE = Math.PI / 6
const towHistory = new WeakMap()
const acceptedLivingCarrierPoses = new WeakMap()
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle))

/** Own, attached ordinary service wrecks only. Other recovery behavior is unchanged. */
export function isOrdinaryAttachedServiceWreck(tank, wreck) {
  const owner = normalizeOwner(tank?.owner)
  return tank?.type === 'recoveryTank' && tank.id != null && wreck?.towedBy === tank.id &&
    typeof owner === 'string' && owner.length > 0 && owner === normalizeOwner(wreck.owner) &&
    !wreck.navalSinking && ORDINARY_SERVICE_WRECKS.has(wreck.unitType)
}

/** Only living, owned ordinary service vehicles already attached by the existing tow command. */
export function isOrdinaryAttachedServiceUnit(tank, unit) {
  const owner = normalizeOwner(tank?.owner)
  return tank?.type === 'recoveryTank' && tank.id != null && tank.towedUnit === unit &&
    unit?.towedBy === tank && unit.health > 0 && !unit.isAirUnit && !unit.isNaval && !unit.factoryExit &&
    typeof owner === 'string' && owner.length > 0 && owner === normalizeOwner(unit.owner) &&
    ORDINARY_SERVICE_WRECKS.has(unit.type)
}

/**
 * A bounded centre-tile clearance check for the additional ordinary towing gap.
 * Do not change pathfinding or collision geometry: only extend the existing pose
 * on a clear map cell, otherwise retain its original compact spacing. Exclude
 * the two existing occupants themselves, not other units or fixed blockers.
 */
export function getOrdinaryWreckTowDistance(tank, wreck, occupancyMap, tileSize, ux, uy, targetTiles = ROAD_TOW_TILES) {
  const compact = tileSize * COMPACT_WRECK_TOW_TILES
  const live = isOrdinaryAttachedServiceUnit(tank, wreck)
  if ((!isOrdinaryAttachedServiceWreck(tank, wreck) && !live) || !occupancyMap?.length || !occupancyMap[0]?.length) return compact
  const tankTileX = Math.floor((tank.x + tileSize / 2) / tileSize)
  const tankTileY = Math.floor((tank.y + tileSize / 2) / tileSize)
  const mapWidth = occupancyMap[0].length * tileSize
  const mapHeight = occupancyMap.length * tileSize
  // Check the intervening centre cell and endpoint. Constant three probes per
  // attached ordinary tow tick, no map/entity scan or allocations.
  for (let probe = 1; probe <= 3; probe++) {
    const distance = tileSize * (1 + (targetTiles - 1) * (probe - 1) / 2)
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
      if (live) {
        const self = (fx === tankTileX && fy === tankTileY && tank.tileX === tankTileX && tank.tileY === tankTileY ? 1 : 0) +
          (fx === wreck.tileX && fy === wreck.tileY ? 1 : 0)
        if (movableOccupancyCount(footprintCell) > self) return compact
      }
    }
    const ownTankCell = tx === tankTileX && ty === tankTileY && tank.tileX === tankTileX && tank.tileY === tankTileY && !tank.factoryExit ? 1 : 0
    const ownWreckCell = tx === (live ? wreck.tileX : wreck.occupancyTileX) && ty === (live ? wreck.tileY : wreck.occupancyTileY) ? 1 : 0
    if (movableOccupancyCount(cell) > ownTankCell + ownWreckCell) return compact
  }
  return tileSize * targetTiles
}

/** The previous wreck position acts as a trailer follower. A stationary turn
 * remains aligned; translating turns retain an angle limited by hitch clearance.
 * The result depends only on simulation positions, not wall-clock animation. */
export function getOrdinaryWreckTowPose(tank, wreck, occupancyMap, tileSize) {
  const heading = tank.direction || 0
  let angle = heading
  let target = ROAD_TOW_TILES
  const previous = towHistory.get(wreck)
  const eligible = isOrdinaryAttachedServiceWreck(tank, wreck) || isOrdinaryAttachedServiceUnit(tank, wreck)
  const onWorkshopRamp = tank.ordinaryWorkshopService && !['waiting', 'approach'].includes(tank.ordinaryWorkshopService.phase)
  if (eligible && previous?.tank === tank && !onWorkshopRamp) {
    const movement = Math.hypot(tank.x - previous.x, tank.y - previous.y)
    if (movement > 0.001) {
      const desired = Math.atan2(tank.y - wreck.y, tank.x - wreck.x)
      const difference = Math.max(-MAX_TRAILER_ANGLE, Math.min(MAX_TRAILER_ANGLE, wrap(desired - heading)))
      angle = heading + difference
      target += 0.05 * Math.abs(difference) / MAX_TRAILER_ANGLE
    } else if (heading === previous.heading) {
      angle = previous.angle
      target = previous.target
    }
  }
  if (onWorkshopRamp) target = OPEN_WRECK_TOW_TILES
  let distance = getOrdinaryWreckTowDistance(tank, wreck, occupancyMap, tileSize, Math.cos(angle), Math.sin(angle), target)
  if (distance < target * tileSize - 0.001 && angle !== heading) {
    angle = heading
    target = ROAD_TOW_TILES
    distance = getOrdinaryWreckTowDistance(tank, wreck, occupancyMap, tileSize, Math.cos(angle), Math.sin(angle), target)
  }
  if (eligible) towHistory.set(wreck, { tank, x: tank.x, y: tank.y, heading, angle, target })
  else towHistory.delete(wreck)
  return { angle, distance }
}

/** Limit any accepted displacement so a carrier turn cannot teleport the living cargo. */
export function isLivingTowStepBounded(tank, cargo, x, y, tileSize) {
  const attached = acceptedLivingCarrierPoses.get(cargo)?.tank === tank
  return Math.hypot(x - cargo.x, y - cargo.y) <= tileSize * (attached ? 0.5 : 1)
}

/** Stop the ordinary tow carrier without dispatching other unit commands. */
export function stopOrdinaryTowCarrier(tank) {
  tank.path = []
  tank.moveTarget = null
  if (tank.movement) {
    if (tank.movement.velocity) tank.movement.velocity.x = tank.movement.velocity.y = 0
    if (tank.movement.targetVelocity) tank.movement.targetVelocity.x = tank.movement.targetVelocity.y = 0
    tank.movement.isMoving = false
    tank.movement.currentSpeed = 0
  }
}

/** Store the last coherent carrier pose only after accepting the attached vehicle's pose. */
export function rememberLivingTowCarrierPose(tank, cargo) {
  acceptedLivingCarrierPoses.set(cargo, { tank, x: tank.x, y: tank.y, heading: tank.direction || 0 })
}

/** A blocked tow tick may undo a single small carrier step, never rewind over
 * another unit, a fixed obstacle, or several tiles of prior movement. */
export function getLivingTowRollback(tank, cargo, occupancyMap, tileSize) {
  const previous = acceptedLivingCarrierPoses.get(cargo)
  if (previous?.tank !== tank || Math.hypot(previous.x - tank.x, previous.y - tank.y) > tileSize / 2 ||
      Math.hypot(previous.x - cargo.x, previous.y - cargo.y) < ROAD_TOW_TILES * tileSize - 0.001) return null
  const minX = Math.floor(previous.x / tileSize)
  const minY = Math.floor(previous.y / tileSize)
  const maxX = Math.ceil((previous.x + tileSize) / tileSize) - 1
  const maxY = Math.ceil((previous.y + tileSize) / tileSize) - 1
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const cell = occupancyMap?.[y]?.[x]
    const own = x === tank.tileX && y === tank.tileY ? 1 : 0
    if (!Number.isFinite(cell) || fixedOccupancyCount(cell) > 0 || movableOccupancyCount(cell) > own) return null
  }
  // Reuse the accepted angle for the stationary pair after restoring it.
  const angle = Math.atan2(previous.y - cargo.y, previous.x - cargo.x)
  const target = Math.hypot(previous.x - cargo.x, previous.y - cargo.y) / tileSize
  towHistory.set(cargo, { ...previous, angle, target })
  return previous
}

export function clearOrdinaryWreckTowPose(wreck) {
  towHistory.delete(wreck)
  acceptedLivingCarrierPoses.delete(wreck)
}

import { gateOpenFor } from './wallGate.js'
import { areAllied, diplomacyOwner } from './diplomacy.js'
import {
  TILE_SIZE,
  COLLISION_SEPARATION_SCALE,
  COLLISION_SEPARATION_MAX,
  COLLISION_SEPARATION_MIN,
  COLLISION_NORMAL_DAMPING_MULT,
  COLLISION_NORMAL_DAMPING_MAX,
  AIR_COLLISION_AVOID_RADIUS,
  AIR_COLLISION_AVOID_FORCE,
  AIR_COLLISION_AVOID_MAX_NEIGHBORS,
  AIR_COLLISION_TIME_HORIZON,
  WRECK_COLLISION_REMOTE_BOOST,
  WRECK_COLLISION_SPEED_FACTOR,
  WRECK_COLLISION_OVERLAP_FACTOR,
  WRECK_COLLISION_MIN,
  WRECK_COLLISION_MAX,
  WRECK_COLLISION_RECOIL_FACTOR_UNIT,
  WRECK_COLLISION_RECOIL_MAX_UNIT
} from '../config.js'
import { getSpatialQuadtree } from './spatialQuadtree.js'
import { detonateTankerTruck } from './tankerTruckUtils.js'
import {
  MOVEMENT_CONFIG,
  UNIT_COLLISION_MIN_DISTANCE,
  BASE_FRAME_SECONDS,
  LOCAL_LOOKAHEAD_STEPS,
  LOCAL_LOOKAHEAD_STRENGTH
} from './movementConstants.js'
import { isAirborneUnit, isGroundUnit, ownersAreEnemies } from './movementHelpers.js'
import { updateUnitOccupancy } from '../units.js'
import { hasBlockingBuilding } from '../utils/buildingPassability.js'
import { fixedOccupancyCount, movableOccupancyCount, totalOccupancyCount } from './occupancyTags.js'
import { getNavalHullDimensions, getNavalHullSegment, isWaterPassableTile } from '../utils/navalUtils.js'

const STATIC_COLLISION_FORCE_DECAY = 0.72
const STATIC_COLLISION_FORCE_MIN = 0.05
const STATIC_COLLISION_FORCE_MULTIPLIER = 2.4
const STATIC_COLLISION_SEPARATION_BLEND = 0.35
const MAX_NAVAL_HULL_BOUNDING_RADIUS = getNavalHullDimensions('aircraftCarrier').length / 2
const CARRIER_AIRCRAFT_TYPES = new Set(['f22Raptor', 'f35', 'apache'])

function isTransportCoastApproachActive(unit) {
  if (unit?.type !== 'hovercraft' && unit?.type !== 'vehicleFerry') return false
  const hasPendingLoad = unit.pendingLoadRendezvous && (
    unit.pendingLoadUnitId ||
    (Array.isArray(unit.pendingLoadUnitIds) && unit.pendingLoadUnitIds.length > 0)
  )
  return Boolean(
    hasPendingLoad ||
    unit.pendingUnloadTile ||
    unit.transportOperation
  )
}

function isBoardingPastIdle(boarder, idle) {
  return Boolean(boarder.pendingTransportId && !boarder.isNaval && !idle.isNaval &&
    boarder.owner === idle.owner && !idle.pendingTransportId && !idle.moveTarget && !idle.path?.length)
}

function isCarrierAircraftCollisionPair(first, second) {
  const carrier = first?.type === 'aircraftCarrier'
    ? first
    : (second?.type === 'aircraftCarrier' ? second : null)
  if (!carrier) return false
  const aircraft = carrier === first ? second : first
  return Boolean(aircraft?.isAirUnit || CARRIER_AIRCRAFT_TYPES.has(aircraft?.type))
}

function pointToSegmentDistance(px, py, ax, ay, bx, by) {
  const abX = bx - ax
  const abY = by - ay
  const lengthSquared = abX * abX + abY * abY
  if (lengthSquared <= 0.0001) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * abX + (py - ay) * abY) / lengthSquared))
  return Math.hypot(px - (ax + abX * t), py - (ay + abY * t))
}

function closestPointOnSegment(px, py, segment) {
  const dx = segment.endX - segment.startX
  const dy = segment.endY - segment.startY
  const lengthSquared = dx * dx + dy * dy
  const t = lengthSquared > 0.0001
    ? Math.max(0, Math.min(1, ((px - segment.startX) * dx + (py - segment.startY) * dy) / lengthSquared))
    : 0
  return { x: segment.startX + dx * t, y: segment.startY + dy * t }
}

function navalContact(a, b) {
  const candidates = [
    [a.startX, a.startY, closestPointOnSegment(a.startX, a.startY, b)],
    [a.endX, a.endY, closestPointOnSegment(a.endX, a.endY, b)],
    [b.startX, b.startY, closestPointOnSegment(b.startX, b.startY, a), true],
    [b.endX, b.endY, closestPointOnSegment(b.endX, b.endY, a), true]
  ]
  let best = null
  for (const [x, y, point, reversed] of candidates) {
    const dx = reversed ? point.x - x : x - point.x
    const dy = reversed ? point.y - y : y - point.y
    const distance = Math.hypot(dx, dy)
    if (!best || distance < best.distance) best = { distance, dx, dy, x: (x + point.x) / 2, y: (y + point.y) / 2 }
  }
  return best
}

function segmentsIntersect(a, b) {
  const cross = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  const d1 = cross(a.startX, a.startY, a.endX, a.endY, b.startX, b.startY)
  const d2 = cross(a.startX, a.startY, a.endX, a.endY, b.endX, b.endY)
  const d3 = cross(b.startX, b.startY, b.endX, b.endY, a.startX, a.startY)
  const d4 = cross(b.startX, b.startY, b.endX, b.endY, a.endX, a.endY)
  return ((d1 <= 0 && d2 >= 0) || (d1 >= 0 && d2 <= 0)) &&
    ((d3 <= 0 && d4 >= 0) || (d3 >= 0 && d4 <= 0))
}

function navalHullDistance(a, b) {
  if (segmentsIntersect(a, b)) return 0
  return Math.min(
    pointToSegmentDistance(a.startX, a.startY, b.startX, b.startY, b.endX, b.endY),
    pointToSegmentDistance(a.endX, a.endY, b.startX, b.startY, b.endX, b.endY),
    pointToSegmentDistance(b.startX, b.startY, a.startX, a.startY, a.endX, a.endY),
    pointToSegmentDistance(b.endX, b.endY, a.startX, a.startY, a.endX, a.endY)
  )
}

function isNavalHullBlocked(unit, targetX, targetY, mapGrid) {
  if (!unit?.isNaval) return false
  const hull = getNavalHullSegment(unit, targetX, targetY)
  const segmentX = hull.endX - hull.startX
  const segmentY = hull.endY - hull.startY
  const segmentLength = Math.hypot(segmentX, segmentY) || 1
  const sideX = -segmentY / segmentLength
  const sideY = segmentX / segmentLength
  const sideOffset = hull.radius * 0.82

  for (let step = 0; step <= 4; step++) {
    const progress = step / 4
    const centerX = hull.startX + segmentX * progress
    const centerY = hull.startY + segmentY * progress
    for (const side of [-1, 0, 1]) {
      const sampleX = centerX + sideX * sideOffset * side
      const sampleY = centerY + sideY * sideOffset * side
      if (isTileBlockedForCollision(mapGrid, Math.floor(sampleX / TILE_SIZE), Math.floor(sampleY / TILE_SIZE), unit)) {
        return true
      }
    }
  }
  return false
}

/**
 * Moves a naval hull to the nearest water-only position after a rotation made
 * its long footprint intersect the coast. The bounded search only runs for an
 * already-overlapping hull, so the normal movement path pays one hull probe.
 */
export function resolveNavalShoreOverlap(unit, mapGrid) {
  if (!unit?.isNaval || isTransportCoastApproachActive(unit) || !isNavalHullBlocked(unit, unit.x, unit.y, mapGrid)) {
    return false
  }

  const { boundingRadius } = getNavalHullSegment(unit, unit.x, unit.y)
  const searchStep = Math.max(3, TILE_SIZE / 8)
  const maxDistance = boundingRadius + TILE_SIZE
  const directionCount = 16

  for (let distance = searchStep; distance <= maxDistance; distance += searchStep) {
    for (let index = 0; index < directionCount; index++) {
      const angle = (index / directionCount) * Math.PI * 2
      const candidateX = unit.x + Math.cos(angle) * distance
      const candidateY = unit.y + Math.sin(angle) * distance
      if (isNavalHullBlocked(unit, candidateX, candidateY, mapGrid)) continue

      unit.x = candidateX
      unit.y = candidateY
      unit.tileX = Math.floor((candidateX + TILE_SIZE / 2) / TILE_SIZE)
      unit.tileY = Math.floor((candidateY + TILE_SIZE / 2) / TILE_SIZE)
      unit.navalShorePushTime = performance.now()
      return true
    }
  }

  return false
}

function isTileBlockedForCollision(mapGrid, tileX, tileY, unit = null) {
  if (!mapGrid || tileY < 0 || tileY >= mapGrid.length) {
    return true
  }
  const row = mapGrid[tileY]
  if (!row || tileX < 0 || tileX >= row.length) {
    return true
  }

  const tile = row[tileX]
  if (typeof tile === 'number') {
    return tile === 1
  }

  if (!tile) {
    return true
  }

  const terrainBlocked = unit?.type === 'hovercraft'
    ? tile.type === 'rock'
    : unit?.isNaval
      ? !isWaterPassableTile(mapGrid, tileX, tileY)
      : tile.type === 'water' || tile.type === 'rock'
  if (terrainBlocked || tile.seedCrystal) {
    return true
  }

  if (hasBlockingBuilding(tile) && !gateOpenFor(tile.building, unit.owner)) {
    return true
  }

  return false
}

function isPositionBlockedForCollision(unit, targetX, targetY, mapGrid, occupancyMap, units, wrecks, ignoredId, collisionIndex) {
  if (!unit) {
    return true
  }

  const centerX = targetX + TILE_SIZE / 2
  const centerY = targetY + TILE_SIZE / 2
  const tileX = Math.floor(centerX / TILE_SIZE)
  const tileY = Math.floor(centerY / TILE_SIZE)

  if (isNavalHullBlocked(unit, targetX, targetY, mapGrid)) {
    return true
  }

  if (isTileBlockedForCollision(mapGrid, tileX, tileY, unit)) {
    return true
  }

  if (!unit.isNaval && occupancyMap && occupancyMap[tileY]) {
    let occupancy = totalOccupancyCount(occupancyMap[tileY][tileX] || 0)
    if (gateOpenFor(mapGrid[tileY]?.[tileX]?.building, unit.owner)) occupancy = Math.max(0, occupancy - 1)
    const currentTileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
    const currentTileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)

    if (tileX === currentTileX && tileY === currentTileY) {
      occupancy = Math.max(0, occupancy - 1)
    }

    if (occupancy > 0 && ignoredId !== undefined && ignoredId !== unit.id) {
      const other = collisionIndex
        ? collisionIndex.unitsById.get(ignoredId)
        : units?.find(candidate => candidate?.id === ignoredId)
      if (other &&
          Math.floor((other.x + TILE_SIZE / 2) / TILE_SIZE) === tileX &&
          Math.floor((other.y + TILE_SIZE / 2) / TILE_SIZE) === tileY) {
        occupancy--
      }
    }

    if (occupancy > 0) {
      return true
    }
  }

  const minSeparation = MOVEMENT_CONFIG.MIN_UNIT_DISTANCE * 0.95

  const candidates = collisionIndex ? collisionIndex.nearby(centerX, centerY, minSeparation) : units
  if (candidates) {
    for (const other of candidates) {
      if (!other || other.id === unit.id || other.health <= 0) continue
      if (isCarrierAircraftCollisionPair(unit, other)) continue
      if (other.type === 'f22Raptor') continue
      if (ignoredId !== undefined && other.id === ignoredId) continue
      if (!isGroundUnit(other)) continue

      const otherCenterX = other.x + TILE_SIZE / 2
      const otherCenterY = other.y + TILE_SIZE / 2
      const distance = Math.hypot(centerX - otherCenterX, centerY - otherCenterY)

      if (distance < minSeparation) {
        return true
      }
    }
  }

  if (wrecks && wrecks.length > 0) {
    for (const wreck of wrecks) {
      if (!wreck || wreck.health <= 0) continue
      const wreckCenterX = wreck.x + TILE_SIZE / 2
      const wreckCenterY = wreck.y + TILE_SIZE / 2
      const distance = Math.hypot(centerX - wreckCenterX, centerY - wreckCenterY)
      if (distance < minSeparation) {
        return true
      }
    }
  }

  return false
}

// BUG-3821a627 (TODO #1396): ordinary same-owner service traffic only.
// Collision responses move a service unit that is NOT the one being updated
// between the per-tick occupancy bookkeeping steps
// in updateUnitPosition. Without a re-sync the unit's own movable mark stays
// stranded on the tile it left; when the unit later re-enters that tile it is
// counted twice on its own tile and the generic self-exclusion checks
// (lookahead self-tile handling, isPositionBlockedForCollision,
// movable-occupancy path re-planning) then read the unit's own temporary
// footprint as another blocker. updateUnitOccupancy keeps the invariant
// "exactly one movable count on the current center tile" for the moved unit
// only. Other units' marks and fixed obstacle occupancy are untouched, so they
// keep blocking exactly as before. The unit being updated must NOT use this:
// its own end-of-tick prev/current tile comparison already re-syncs it, and a
// second move would corrupt both tiles.
function resyncOccupancyAfterDisplacement(unit, prevTileX, prevTileY, occupancyMap) {
  if (!occupancyMap) return
  const currentTileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const currentTileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  if (currentTileX === prevTileX && currentTileY === prevTileY) return
  updateUnitOccupancy(unit, prevTileX, prevTileY, occupancyMap)
}

function applySafeSeparation(unit, dx, dy, mapGrid, occupancyMap, units, wrecks, ignoredId, collisionIndex, resyncOccupancy = false) {
  if (!unit || (dx === 0 && dy === 0)) {
    return { appliedX: 0, appliedY: 0 }
  }

  const startX = unit.x
  const startY = unit.y
  // BUG-3821a627 (TODO #1396): displacement of a unit that is NOT the one
  // being updated escapes the per-tick occupancy bookkeeping in
  // updateUnitPosition (its prev/current tile comparison runs from the
  // post-displacement position). Remember the tile the unit leaves so the
  // caller can re-sync its own movable mark after the move.
  const startTileX = resyncOccupancy ? Math.floor((startX + TILE_SIZE / 2) / TILE_SIZE) : 0
  const startTileY = resyncOccupancy ? Math.floor((startY + TILE_SIZE / 2) / TILE_SIZE) : 0
  let appliedX = 0
  let appliedY = 0
  let scale = 1

  for (let attempt = 0; attempt < 5; attempt++) {
    const scaledX = dx * scale
    const scaledY = dy * scale
    const targetX = startX + scaledX
    const targetY = startY + scaledY

    if (!isPositionBlockedForCollision(unit, targetX, targetY, mapGrid, occupancyMap, units, wrecks, ignoredId, collisionIndex)) {
      unit.x = targetX
      unit.y = targetY
      collisionIndex?.update(unit)
      if (resyncOccupancy) {
        resyncOccupancyAfterDisplacement(unit, startTileX, startTileY, occupancyMap)
      }
      appliedX = scaledX
      appliedY = scaledY
      break
    }

    scale *= 0.5
  }

  if (appliedX === 0 && appliedY === 0) {
    unit.x = startX
    unit.y = startY
  }

  return { appliedX, appliedY }
}

function ensureMinimumSeparation(unit, otherUnit, normalX, normalY, mapGrid, occupancyMap, units, wrecks, collisionIndex) {
  if (!unit || !otherUnit) {
    return
  }
  if (unit.type === 'f22Raptor' || otherUnit.type === 'f22Raptor') {
    return
  }
  if (!isGroundUnit(unit) || !isGroundUnit(otherUnit)) {
    return
  }

  const unitCenterX = unit.x + TILE_SIZE / 2
  const unitCenterY = unit.y + TILE_SIZE / 2
  const otherCenterX = otherUnit.x + TILE_SIZE / 2
  const otherCenterY = otherUnit.y + TILE_SIZE / 2
  const distance = Math.hypot(unitCenterX - otherCenterX, unitCenterY - otherCenterY)
  const desiredDistance = MOVEMENT_CONFIG.MIN_UNIT_DISTANCE * (usesLiveGroundPair(unit, otherUnit) ? 1 : 0.98)

  if (distance >= desiredDistance) {
    return
  }

  let remaining = desiredDistance - distance
  if (remaining <= 0) {
    return
  }

  const otherResult = applySafeSeparation(
    otherUnit,
    normalX * remaining * 0.5,
    normalY * remaining * 0.5,
    mapGrid,
    occupancyMap,
    units,
    wrecks,
    unit.id,
    collisionIndex,
    usesLiveGroundPair(unit, otherUnit)
  )

  const otherAlong = otherResult.appliedX * normalX + otherResult.appliedY * normalY
  remaining = Math.max(0, remaining - otherAlong)

  if (remaining > 0.001) {
    const unitResult = applySafeSeparation(
      unit,
      -normalX * remaining,
      -normalY * remaining,
      mapGrid,
      occupancyMap,
      units,
      wrecks,
      otherUnit.id,
      collisionIndex
    )
    const unitAlong = -(unitResult.appliedX * normalX + unitResult.appliedY * normalY)
    remaining = Math.max(0, remaining - unitAlong)
  }

  if (remaining > 0.001) {
    applySafeSeparation(
      otherUnit,
      normalX * remaining,
      normalY * remaining,
      mapGrid,
      occupancyMap,
      units,
      wrecks,
      unit.id,
      collisionIndex,
      usesLiveGroundPair(unit, otherUnit)
    )
  }
}

function applyAirSeparation(unit, otherUnit, normalX, normalY, separation) {
  const halfSeparation = separation * 0.5
  unit.x -= normalX * halfSeparation
  unit.y -= normalY * halfSeparation

  if (otherUnit) {
    otherUnit.x += normalX * halfSeparation
    otherUnit.y += normalY * halfSeparation
  }
}

function queueFriendlyYieldMoveIfIdle(pushedUnit, pushingUnit, normalX, normalY, mapGrid, occupancyMap, units, wrecks, collisionIndex) {
  if (!pushedUnit || !pushingUnit || !mapGrid) return
  if (pushedUnit.owner && pushingUnit.owner && diplomacyOwner(pushedUnit.owner) !== diplomacyOwner(pushingUnit.owner)) return
  if (pushedUnit.moveTarget) return
  if (Array.isArray(pushedUnit.path) && pushedUnit.path.length > 0) return
  if (!isGroundUnit(pushedUnit)) return

  let stepX = 0
  let stepY = 0
  if (Math.abs(normalX) >= Math.abs(normalY)) {
    stepX = normalX > 0 ? 1 : -1
  } else {
    stepY = normalY > 0 ? 1 : -1
  }

  const currentTileX = Math.floor((pushedUnit.x + TILE_SIZE / 2) / TILE_SIZE)
  const currentTileY = Math.floor((pushedUnit.y + TILE_SIZE / 2) / TILE_SIZE)
  const targetTileX = currentTileX + stepX
  const targetTileY = currentTileY + stepY

  if (
    targetTileX < 0 ||
    targetTileY < 0 ||
    targetTileY >= mapGrid.length ||
    targetTileX >= (mapGrid[0]?.length || 0)
  ) {
    return
  }

  const targetWorldX = targetTileX * TILE_SIZE
  const targetWorldY = targetTileY * TILE_SIZE
  const blocked = isPositionBlockedForCollision(
    pushedUnit,
    targetWorldX,
    targetWorldY,
    mapGrid,
    occupancyMap,
    units,
    wrecks,
    pushingUnit.id,
    collisionIndex
  )

  if (blocked) return

  pushedUnit.moveTarget = { x: targetTileX, y: targetTileY }
  pushedUnit.path = [{ x: targetTileX, y: targetTileY }]
}

function separatedByDeck(a, b, grid) {
  if (Boolean(a.isNaval) === Boolean(b.isNaval)) return false
  const ground = a.isNaval ? b : a
  return grid?.[ground.tileY]?.[ground.tileX]?.bridge
}

// Live positions for same-owner ordinary ground movement. Exclude bespoke
// transport, facility and remote-control transitions that intentionally use
// their own geometry.
function isOrdinaryGroundMover(unit) {
  return isGroundUnit(unit) && Boolean(unit.owner) &&
    !unit.pendingTransportId && !unit.embarkedOnId && !unit.factoryExit &&
    !unit.transportOperation && !unit.transportTransfer && !unit.transportBoardingLocked &&
    !unit.ordinaryWorkshopMotionLocked && !unit.remoteControlActive && !unit.kamikazeMode
}

function usesLiveGroundPair(first, second) {
  return first.owner === second.owner && isOrdinaryGroundMover(first) && isOrdinaryGroundMover(second)
}

export function checkUnitCollision(unit, mapGrid, occupancyMap, units, wrecks = [], collisionIndex = null) {
  const tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const tileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)

  const tileRow = Array.isArray(mapGrid) ? mapGrid[tileY] : undefined
  const tile = tileRow ? tileRow[tileX] : undefined

  const unitAirborne = isAirborneUnit(unit)

  if (!tileRow || tile === undefined) {
    return { collided: true, type: 'bounds', tileX, tileY }
  }

  if (!unitAirborne && !isTransportCoastApproachActive(unit) && isNavalHullBlocked(unit, unit.x, unit.y, mapGrid)) {
    return { collided: true, type: 'terrain', tileX, tileY }
  }

  if (!unitAirborne) {
    if (typeof tile === 'number') {
      if (tile === 1) {
        return { collided: true, type: 'terrain', tileX, tileY }
      }
    } else {
      if (unit.type === 'hovercraft') {
        if (tile.type === 'rock' || tile.seedCrystal || hasBlockingBuilding(tile)) {
          return { collided: true, type: 'terrain', tileX, tileY }
        }
      } else if (unit.isNaval) {
        if (!isWaterPassableTile(mapGrid, tileX, tileY) || tile.seedCrystal || hasBlockingBuilding(tile)) {
          return { collided: true, type: 'terrain', tileX, tileY }
        }
      } else if (tile.type === 'water' || tile.type === 'rock' || tile.seedCrystal) {
        return { collided: true, type: 'terrain', tileX, tileY }
      }

      if ((unit.type === 'f22Raptor' || unit.type === 'f35') && unit.flightState === 'grounded' && tile.building?.type === 'airstrip') {
        // Primary tile check is already center-based; verify airstrip street
        if (!(tile?.type === 'street' || tile?.airstripStreet)) {
          return { collided: true, type: 'terrain', tileX, tileY }
        }
        // Center tile is on airstrip street — skip building check
      } else if (hasBlockingBuilding(tile) && !gateOpenFor(tile.building, unit.owner)) {
        if ((unit.type === 'apache' || unit.type === 'f35') && tile.building?.type === 'helipad') {
          return { collided: false }
        }
        return {
          collided: true,
          type: 'building',
          building: tile.building,
          tileX,
          tileY
        }
      }
    }
  }

  const spatialTree = getSpatialQuadtree()
  const unitCenterX = unit._cx ?? (unit.x + TILE_SIZE / 2)
  const unitCenterY = unit._cy ?? (unit.y + TILE_SIZE / 2)

  const collisionQueryRadius = unit.isNaval
    ? getNavalHullSegment(unit).boundingRadius + MAX_NAVAL_HULL_BOUNDING_RADIUS
    : Math.min(MOVEMENT_CONFIG.MIN_UNIT_DISTANCE, MOVEMENT_CONFIG.FORCE_FIELD_RADIUS)
  const groundMover = isOrdinaryGroundMover(unit)
  // The earlier vehicles in this tick may have already moved. Query their
  // current coordinates instead of the frame-start quadtree snapshot.
  for (let pass = 0; pass <= Number(groundMover); pass++) {
    const liveGroundPass = pass === 1
    const centerX = liveGroundPass ? unit.x + TILE_SIZE / 2 : unitCenterX
    const centerY = liveGroundPass ? unit.y + TILE_SIZE / 2 : unitCenterY
    const nearbyUnits = liveGroundPass
      ? (collisionIndex ? collisionIndex.nearby(centerX, centerY, collisionQueryRadius) : units)
      : spatialTree
        ? spatialTree.queryNearbyForUnit(centerX, centerY, collisionQueryRadius, unitAirborne, unit.id)
        : []

    for (let i = 0, len = nearbyUnits.length; i < len; i++) {
      const otherUnit = nearbyUnits[i]
      if (!otherUnit || otherUnit.id === unit.id) continue
      const groundPair = usesLiveGroundPair(unit, otherUnit)
      if (groundPair !== liveGroundPass) continue
      if ((otherUnit.quadcopterBattery === 0 || otherUnit.quadcopterLandingMs != null) || otherUnit.health <= 0 || separatedByDeck(unit, otherUnit, mapGrid)) continue
      if (isCarrierAircraftCollisionPair(unit, otherUnit)) continue

      const otherAirborne = isAirborneUnit(otherUnit)
      if (unitAirborne !== otherAirborne) continue

      // F22s should never collision-block or push any other unit (airborne or grounded).
      if (unit.type === 'f22Raptor' || otherUnit.type === 'f22Raptor') continue

      const otherCenterX = liveGroundPass ? otherUnit.x + TILE_SIZE / 2 : (otherUnit._cx ?? (otherUnit.x + TILE_SIZE / 2))
      const otherCenterY = liveGroundPass ? otherUnit.y + TILE_SIZE / 2 : (otherUnit._cy ?? (otherUnit.y + TILE_SIZE / 2))
      const dx = centerX - otherCenterX
      const dy = centerY - otherCenterY
      const distSq = dx * dx + dy * dy

      // Coincident ordinary ground centers use a deterministic pair normal.
      // Naval hulls retain their oriented capsule contact rule; other special
      // modes keep their existing coincidence handling.
      if (distSq < 1 && !groundPair && !(unit.isNaval && otherUnit.isNaval)) continue

      const centerDistance = Math.sqrt(distSq)
      const bothNaval = unit.isNaval && otherUnit.isNaval
      const unitHull = bothNaval ? getNavalHullSegment(unit) : null
      const otherHull = bothNaval ? getNavalHullSegment(otherUnit) : null
      const contact = bothNaval ? navalContact(unitHull, otherHull) : null
      const distance = bothNaval ? navalHullDistance(unitHull, otherHull) : centerDistance
      const minimumDistance = bothNaval
        ? unitHull.radius + otherHull.radius
        : MOVEMENT_CONFIG.MIN_UNIT_DISTANCE

      if (distance < minimumDistance) {
        const unitVelX = unit.movement?.velocity?.x || 0
        const unitVelY = unit.movement?.velocity?.y || 0

        const dotProduct = dx * unitVelX + dy * unitVelY
        if (dotProduct > 0) {
          continue
        }

        const contactDistance = contact?.distance || 0
        const fallbackAngle = groundPair ? (String(unit.id) < String(otherUnit.id) ? -Math.PI / 2 : Math.PI / 2) : (unit.direction || 0)
        const separationDx = bothNaval && contactDistance > 0.001 ? contact.dx / contactDistance : (centerDistance > 0.001 ? dx / centerDistance : -Math.sin(fallbackAngle))
        const separationDy = bothNaval && contactDistance > 0.001 ? contact.dy / contactDistance : (centerDistance > 0.001 ? dy / centerDistance : Math.cos(fallbackAngle))
        const normalX = -separationDx
        const normalY = -separationDy
        const overlap = minimumDistance - distance

        const separationForce = overlap * MOVEMENT_CONFIG.FORCE_FIELD_STRENGTH * 0.1

        // Note: Removed aggressive velocity damping that was causing exponential slowdown
        // when units approached each other. The separation forces below are sufficient
        // to push units apart without reducing their overall movement speed.

        const separationX = separationDx * separationForce
        const separationY = separationDy * separationForce

        if (!isBoardingPastIdle(otherUnit, unit)) {
          unit.movement.velocity.x += separationX
          unit.movement.velocity.y += separationY
        }

        if (otherUnit.movement && !isBoardingPastIdle(unit, otherUnit)) {
          otherUnit.movement.velocity.x -= separationX * 0.5
          otherUnit.movement.velocity.y -= separationY * 0.5
        }

        const otherVelX = otherUnit.movement?.velocity?.x || 0
        const otherVelY = otherUnit.movement?.velocity?.y || 0
        const unitSpeed = Math.sqrt(unitVelX * unitVelX + unitVelY * unitVelY)
        const otherSpeed = Math.sqrt(otherVelX * otherVelX + otherVelY * otherVelY)

        if (unitAirborne && otherAirborne) {
          return {
            collided: true,
            type: 'unit',
            other: otherUnit,
            data: {
              normalX,
              normalY,
              overlap,
              unitSpeed,
              otherSpeed,
              airCollision: true
            }
          }
        }

        return {
          collided: true,
          type: 'unit',
          other: otherUnit,
          data: {
            normalX,
            normalY,
            overlap,
            unitSpeed,
            otherSpeed,
            contactX: contact?.x,
            contactY: contact?.y
          }
        }
      }
    }
  }

  if (!unitAirborne && wrecks && wrecks.length > 0) {
    const unitVelX = unit.movement?.velocity?.x || 0
    const unitVelY = unit.movement?.velocity?.y || 0

    for (const wreck of wrecks) {
      if (!wreck || wreck.health <= 0) continue
      if (wreck.towedBy === unit.id) continue

      const wreckCenterX = wreck.x + TILE_SIZE / 2
      const wreckCenterY = wreck.y + TILE_SIZE / 2
      const wdx = unitCenterX - wreckCenterX
      const wdy = unitCenterY - wreckCenterY
      const wDistSq = wdx * wdx + wdy * wdy
      const distance = Math.sqrt(wDistSq)

      if (distance >= UNIT_COLLISION_MIN_DISTANCE) {
        continue
      }

      const dotProduct = wdx * unitVelX + wdy * unitVelY

      if (dotProduct > 0) {
        continue
      }

      const normalX = (wreckCenterX - unitCenterX) / (distance || 1)
      const normalY = (wreckCenterY - unitCenterY) / (distance || 1)
      const overlap = UNIT_COLLISION_MIN_DISTANCE - distance
      const unitSpeed = Math.sqrt(unitVelX * unitVelX + unitVelY * unitVelY)

      const wreckSpeed = Math.sqrt((wreck.velocityX || 0) ** 2 + (wreck.velocityY || 0) ** 2)

      const remoteControlBoost = unit.remoteControlActive ? WRECK_COLLISION_REMOTE_BOOST : 1.0
      const baseImpulse = unitSpeed * WRECK_COLLISION_SPEED_FACTOR + overlap * WRECK_COLLISION_OVERLAP_FACTOR
      const impulseStrength = Math.max(WRECK_COLLISION_MIN, Math.min(WRECK_COLLISION_MAX, baseImpulse * remoteControlBoost))

      if (wreckSpeed <= unitSpeed) {
        wreck.velocityX = (wreck.velocityX || 0) + normalX * impulseStrength
        wreck.velocityY = (wreck.velocityY || 0) + normalY * impulseStrength
        unit.movement.velocity.x -= normalX * Math.min(impulseStrength * WRECK_COLLISION_RECOIL_FACTOR_UNIT, WRECK_COLLISION_RECOIL_MAX_UNIT)
        unit.movement.velocity.y -= normalY * Math.min(impulseStrength * WRECK_COLLISION_RECOIL_FACTOR_UNIT, WRECK_COLLISION_RECOIL_MAX_UNIT)
      } else {
        unit.movement.velocity.x -= normalX * impulseStrength
        unit.movement.velocity.y -= normalY * impulseStrength
      }

      const relativeSpeed = Math.max(0, -((unitVelX * normalX) + (unitVelY * normalY)))

      return {
        collided: true,
        type: 'wreck',
        wreck,
        data: {
          normalX,
          normalY,
          overlap,
          unitSpeed,
          impulseStrength,
          relativeSpeed
        }
      }
    }
  }

  return { collided: false }
}

export function applyWreckCollisionResponse(unit, movement, collisionResult) {
  if (!unit || !movement || !collisionResult || collisionResult.type !== 'wreck' || !collisionResult.data) {
    return
  }

  const { normalX, normalY, overlap, relativeSpeed } = collisionResult.data
  const remoteMultiplier = unit.remoteControlActive ? 0.6 : 1
  const separationDistance = Math.min(4, Math.max(0, (relativeSpeed * 2 + overlap * 0.5) * remoteMultiplier))

  if (separationDistance > 0.001) {
    unit.x -= normalX * separationDistance
    unit.y -= normalY * separationDistance
  }

  const recoilFactor = unit.remoteControlActive ? 0.45 : 0.75
  const velocityReduction = Math.min(1.5, Math.max(0, relativeSpeed * recoilFactor + overlap * 0.25))

  if (velocityReduction > 0.001) {
    movement.velocity.x -= normalX * velocityReduction
    movement.velocity.y -= normalY * velocityReduction

    if (!unit.remoteControlActive && movement.targetVelocity) {
      const targetReduction = velocityReduction * 0.35
      movement.targetVelocity.x -= normalX * targetReduction
      movement.targetVelocity.y -= normalY * targetReduction
    }
  }

  movement.currentSpeed = Math.hypot(movement.velocity.x, movement.velocity.y)
}

function getStaticObstacleCollisionInfo(unit, collisionResult, attemptedX, attemptedY, mapGrid) {
  if (!unit || !collisionResult) {
    return null
  }

  const attemptedCenterX = attemptedX + TILE_SIZE / 2
  const attemptedCenterY = attemptedY + TILE_SIZE / 2
  const velocityX = unit.movement?.velocity?.x || 0
  const velocityY = unit.movement?.velocity?.y || 0

  let normalX = 0
  let normalY = 0
  let overlap = MOVEMENT_CONFIG.MIN_UNIT_DISTANCE * 0.5

  if (collisionResult.type === 'terrain' || collisionResult.type === 'building') {
    let tileX = Number.isFinite(collisionResult.tileX) ? collisionResult.tileX : null
    let tileY = Number.isFinite(collisionResult.tileY) ? collisionResult.tileY : null

    if (tileX === null) {
      tileX = Math.floor(attemptedCenterX / TILE_SIZE)
    }
    if (tileY === null) {
      tileY = Math.floor(attemptedCenterY / TILE_SIZE)
    }

    const tileCenterX = (tileX + 0.5) * TILE_SIZE
    const tileCenterY = (tileY + 0.5) * TILE_SIZE
    normalX = tileCenterX - attemptedCenterX
    normalY = tileCenterY - attemptedCenterY

    const tileMinX = tileX * TILE_SIZE
    const tileMaxX = tileMinX + TILE_SIZE
    const tileMinY = tileY * TILE_SIZE
    const tileMaxY = tileMinY + TILE_SIZE
    const distLeft = attemptedCenterX - tileMinX
    const distRight = tileMaxX - attemptedCenterX
    const distTop = attemptedCenterY - tileMinY
    const distBottom = tileMaxY - attemptedCenterY
    const minEdgeDistance = Math.min(distLeft, distRight, distTop, distBottom)
    const halfTile = TILE_SIZE / 2
    overlap += Math.max(0, halfTile - minEdgeDistance)
  } else if (collisionResult.type === 'bounds') {
    const mapWidth = (mapGrid && mapGrid[0] ? mapGrid[0].length : 0) * TILE_SIZE
    const mapHeight = (Array.isArray(mapGrid) ? mapGrid.length : 0) * TILE_SIZE

    if (attemptedCenterX < TILE_SIZE / 2) {
      normalX = -1
      overlap += TILE_SIZE / 2 - attemptedCenterX
    } else if (mapWidth > 0 && attemptedCenterX > mapWidth - TILE_SIZE / 2) {
      normalX = 1
      overlap += attemptedCenterX - (mapWidth - TILE_SIZE / 2)
    }

    if (attemptedCenterY < TILE_SIZE / 2) {
      normalY = -1
      overlap += TILE_SIZE / 2 - attemptedCenterY
    } else if (mapHeight > 0 && attemptedCenterY > mapHeight - TILE_SIZE / 2) {
      normalY = 1
      overlap += attemptedCenterY - (mapHeight - TILE_SIZE / 2)
    }
  }

  const normalLength = Math.hypot(normalX, normalY)
  if (normalLength > 0.0001) {
    normalX /= normalLength
    normalY /= normalLength
  } else {
    const velocityLength = Math.hypot(velocityX, velocityY)
    if (velocityLength > 0.0001) {
      normalX = velocityX / velocityLength
      normalY = velocityY / velocityLength
    } else {
      normalX = 0
      normalY = -1
    }
  }

  return { normalX, normalY, overlap }
}

export function applyStaticObstacleCollisionResponse(
  unit,
  movement,
  collisionResult,
  attemptedX,
  attemptedY,
  mapGrid,
  occupancyMap,
  units = [],
  wrecks = [],
  collisionIndex = null
) {
  if (!unit || !movement || !collisionResult) {
    return
  }

  const info = getStaticObstacleCollisionInfo(unit, collisionResult, attemptedX, attemptedY, mapGrid)
  if (!info) {
    return
  }

  const { normalX, normalY, overlap } = info
  const currentSpeed = movement.currentSpeed || Math.hypot(movement.velocity.x, movement.velocity.y)
  const maxPushback = Math.max(0, currentSpeed)
  const separation = Math.min(
    maxPushback,
    Math.max(
      0,
      overlap * COLLISION_SEPARATION_SCALE
    )
  )

  const repulsionStrength = Math.min(
    maxPushback,
    Math.min(
      COLLISION_SEPARATION_MAX * STATIC_COLLISION_FORCE_MULTIPLIER,
      separation * STATIC_COLLISION_FORCE_MULTIPLIER
    )
  )

  if (repulsionStrength > STATIC_COLLISION_FORCE_MIN) {
    movement.staticCollisionForce = {
      x: -normalX * repulsionStrength,
      y: -normalY * repulsionStrength,
      decay: STATIC_COLLISION_FORCE_DECAY
    }
  } else {
    movement.staticCollisionForce = null
  }

  if (separation > 0.001) {
    applySafeSeparation(
      unit,
      -normalX * Math.min(maxPushback, separation * STATIC_COLLISION_SEPARATION_BLEND),
      -normalY * Math.min(maxPushback, separation * STATIC_COLLISION_SEPARATION_BLEND),
      mapGrid,
      occupancyMap,
      units,
      wrecks,
      undefined,
      collisionIndex
    )
  }

  movement.currentSpeed = Math.hypot(movement.velocity.x, movement.velocity.y)
  movement.lastStaticCollisionTime = performance.now()
  movement.lastStaticCollisionNormal = { x: normalX, y: normalY }
}

export function applyUnitCollisionResponse(unit, movement, collisionResult, units = [], factories = [], gameState = null, mapGrid = null, occupancyMap = null, wrecks = [], collisionIndex = null) {
  if (!unit || !movement || !collisionResult || collisionResult.type !== 'unit' || !collisionResult.data) {
    return false
  }

  if (unit.type === 'f22Raptor' || collisionResult.other?.type === 'f22Raptor') {
    return false
  }

  const { normalX, normalY, overlap, unitSpeed, otherSpeed, airCollision = false } = collisionResult.data
  const factoryList = Array.isArray(factories) ? factories : []
  const otherUnit = collisionResult.other && collisionResult.other.movement ? collisionResult.other : null
  const navalCollision = Boolean(unit.isNaval && otherUnit?.isNaval)

  // Boarding commands must not move unrelated idle vehicles (including
  // selections rejected for capacity). Resolve the overlap on the boarder only,
  // regardless of which side's movement update detected the contact.
  if (!airCollision && otherUnit && unit.owner === otherUnit.owner && !unit.isNaval && !otherUnit.isNaval) {
    const unitBoardsPastIdle = isBoardingPastIdle(unit, otherUnit)
    const otherBoardsPastIdle = isBoardingPastIdle(otherUnit, unit)
    if (unitBoardsPastIdle || otherBoardsPastIdle) {
      const boarder = unitBoardsPastIdle ? unit : otherUnit
      const idle = unitBoardsPastIdle ? otherUnit : unit
      const sign = unitBoardsPastIdle ? -1 : 1
      applySafeSeparation(boarder, sign * normalX * overlap, sign * normalY * overlap,
        mapGrid, occupancyMap, units, wrecks, idle.id, collisionIndex)
      return false
    }
  }

  if (navalCollision) {
    const now = gameState?.simulationTime || performance.now()
    const otherVelocity = otherUnit.movement.velocity || { x: 0, y: 0 }
    const relativeSpeed = Math.hypot(
      movement.velocity.x - otherVelocity.x,
      movement.velocity.y - otherVelocity.y
    )
    const angularImpact = Math.max(
      Math.abs(unit.navalAngularVelocity || unit.remoteNavalAngularVelocity || 0) * getNavalHullDimensions(unit.type).length,
      Math.abs(otherUnit.navalAngularVelocity || otherUnit.remoteNavalAngularVelocity || 0) * getNavalHullDimensions(otherUnit.type).length
    )
    const impact = relativeSpeed + angularImpact
    if (impact > 0.18 && now - (unit.lastNavalCollisionDamageAt || -Infinity) >= 450) {
      const unitForwardDot = Math.abs(Math.cos(unit.direction || 0) * normalX + Math.sin(unit.direction || 0) * normalY)
      const otherForwardDot = Math.abs(Math.cos(otherUnit.direction || 0) * normalX + Math.sin(otherUnit.direction || 0) * normalY)
      const baseDamage = Math.min(12, Math.max(1, impact * 2.2))
      // A broadside absorbs the impact poorly, while a bow/stern strike parts
      // the water and transfers less force into the attacking hull.
      unit.health = Math.max(0, unit.health - baseDamage * (unitForwardDot < 0.45 ? 1.65 : 0.7))
      otherUnit.health = Math.max(0, otherUnit.health - baseDamage * (otherForwardDot < 0.45 ? 1.65 : 0.7))
      unit.lastNavalCollisionDamageAt = now
      otherUnit.lastNavalCollisionDamageAt = now
    }
  }

  if (unit.type === 'tankerTruck') {
    const otherUnitForTanker = collisionResult.other
    const isEnemyCollision = Boolean(
      otherUnitForTanker && typeof otherUnitForTanker.owner === 'string' && typeof unit.owner === 'string' && otherUnitForTanker.owner !== unit.owner &&
      !areAllied(gameState, unit.owner, otherUnitForTanker.owner)
    )
    const kamikazeActive = isEnemyCollision && unit.kamikazeMode
    const baseSpeed = typeof unit.speed === 'number' ? unit.speed : MOVEMENT_CONFIG.MAX_SPEED
    const speedModifier = typeof unit.speedModifier === 'number' ? unit.speedModifier : 1
    const effectiveSpeed = Math.max(baseSpeed * speedModifier, 0.01)
    const currentSpeed = unitSpeed || movement.currentSpeed || 0
    const remoteAtMaxSpeed = isEnemyCollision && unit.remoteControlActive && currentSpeed >= effectiveSpeed * 0.95

    if ((kamikazeActive || remoteAtMaxSpeed) && detonateTankerTruck(unit, units, factoryList, gameState)) {
      return true
    }
  }

  const separation = Math.min(COLLISION_SEPARATION_MAX, Math.max(COLLISION_SEPARATION_MIN, (overlap * COLLISION_SEPARATION_SCALE)))

  if (airCollision) {
    if (separation > 0.001) {
      applyAirSeparation(unit, otherUnit, normalX, normalY, separation)
      if (otherUnit) collisionIndex?.update(otherUnit)
    }

    const otherVelocity = otherUnit?.movement?.velocity
    const relativeNormalSpeed =
      (movement.velocity.x - (otherVelocity?.x || 0)) * normalX +
      (movement.velocity.y - (otherVelocity?.y || 0)) * normalY

    if (relativeNormalSpeed > 0) {
      const bleedOff = Math.min(relativeNormalSpeed, COLLISION_NORMAL_DAMPING_MAX)
      movement.velocity.x -= normalX * bleedOff
      movement.velocity.y -= normalY * bleedOff

      if (otherVelocity) {
        otherVelocity.x += normalX * Math.min(bleedOff * 0.5, COLLISION_NORMAL_DAMPING_MAX)
        otherVelocity.y += normalY * Math.min(bleedOff * 0.5, COLLISION_NORMAL_DAMPING_MAX)
      }
    }

    movement.currentSpeed = Math.hypot(movement.velocity.x, movement.velocity.y)
    return false
  } else if (separation > 0.001) {
    const pushOther = Boolean(otherUnit) && (navalCollision || unit.remoteControlActive || otherSpeed <= unitSpeed)

    if (pushOther && otherUnit) {
      applySafeSeparation(
        otherUnit,
        normalX * separation,
        normalY * separation,
        mapGrid,
        occupancyMap,
        units,
        wrecks,
        unit.id,
        collisionIndex,
        usesLiveGroundPair(unit, otherUnit)
      )

      queueFriendlyYieldMoveIfIdle(otherUnit, unit, normalX, normalY, mapGrid, occupancyMap, units, wrecks, collisionIndex)
    }

    applySafeSeparation(
      unit,
      -normalX * separation,
      -normalY * separation,
      mapGrid,
      occupancyMap,
      units,
      wrecks,
      otherUnit?.id,
      collisionIndex
    )

    if (otherUnit) {
      ensureMinimumSeparation(unit, otherUnit, normalX, normalY, mapGrid, occupancyMap, units, wrecks, collisionIndex)
    }
  }

  const normalVel = movement.velocity.x * normalX + movement.velocity.y * normalY
  if (normalVel > 0) {
    movement.velocity.x -= normalX * Math.min(normalVel * COLLISION_NORMAL_DAMPING_MULT, COLLISION_NORMAL_DAMPING_MAX)
    movement.velocity.y -= normalY * Math.min(normalVel * COLLISION_NORMAL_DAMPING_MULT, COLLISION_NORMAL_DAMPING_MAX)
  }

  movement.currentSpeed = Math.hypot(movement.velocity.x, movement.velocity.y)
  return false
}

export function applyBuildingCollisionResponse(unit, movement, collisionResult, units = [], factories = [], gameState = null) {
  if (!unit || !movement || !collisionResult || collisionResult.type !== 'building') {
    return false
  }

  if (unit.type !== 'tankerTruck') {
    return false
  }

  const building = collisionResult.building || null
  const factoryList = Array.isArray(factories) ? factories : []
  const enemyBuilding = building ? ownersAreEnemies(unit.owner, building.owner) : false

  let shouldDetonate = false

  if (unit.kamikazeMode && unit.kamikazeTargetType === 'building' && !areAllied(gameState, unit.owner, building?.owner)) {
    if (building && unit.kamikazeTargetBuilding && building === unit.kamikazeTargetBuilding) {
      shouldDetonate = true
    } else if (building && unit.kamikazeTargetId && building.id === unit.kamikazeTargetId) {
      shouldDetonate = true
    } else if (enemyBuilding) {
      const tileX = collisionResult.tileX
      const tileY = collisionResult.tileY
      if (typeof tileX === 'number' && typeof tileY === 'number' && building &&
          typeof building.x === 'number' && typeof building.y === 'number' &&
          typeof building.width === 'number' && typeof building.height === 'number') {
        const withinBounds = tileX >= building.x && tileX < building.x + building.width &&
          tileY >= building.y && tileY < building.y + building.height
        if (withinBounds) {
          shouldDetonate = true
        }
      } else if (unit.kamikazeTargetPoint) {
        const targetTileX = Math.floor(unit.kamikazeTargetPoint.x / TILE_SIZE)
        const targetTileY = Math.floor(unit.kamikazeTargetPoint.y / TILE_SIZE)
        if (tileX === targetTileX && tileY === targetTileY) {
          shouldDetonate = true
        }
      } else {
        shouldDetonate = true
      }
    }
  }

  if (!shouldDetonate && enemyBuilding && unit.remoteControlActive) {
    const baseSpeed = typeof unit.speed === 'number' ? unit.speed : MOVEMENT_CONFIG.MAX_SPEED
    const speedModifier = typeof unit.speedModifier === 'number' ? unit.speedModifier : 1
    const effectiveSpeed = Math.max(baseSpeed * speedModifier, 0.01)
    const currentSpeed = movement.currentSpeed || Math.hypot(movement.velocity.x, movement.velocity.y)
    if (currentSpeed >= effectiveSpeed * 0.95) {
      shouldDetonate = true
    }
  }

  if (shouldDetonate) {
    return detonateTankerTruck(unit, units, factoryList, gameState)
  }

  return false
}

export function trySlideMovement(unit, movement, mapGrid, occupancyMap, units = [], wrecks = [], collisionIndex = null) {
  const originalX = unit.x
  const originalY = unit.y

  unit.x = originalX + movement.velocity.x
  unit.y = originalY

  if (!checkUnitCollision(unit, mapGrid, occupancyMap, units, wrecks, collisionIndex).collided) {
    movement.velocity.y = 0
    return
  }

  unit.x = originalX
  unit.y = originalY + movement.velocity.y

  if (!checkUnitCollision(unit, mapGrid, occupancyMap, units, wrecks, collisionIndex).collided) {
    movement.velocity.x = 0
    return
  }

  unit.x = originalX
  unit.y = originalY
  movement.velocity.x = 0
  movement.velocity.y = 0
}

export function calculateAirCollisionAvoidance(unit, units) {
  if (!unit || !units || units.length === 0) {
    return { x: 0, y: 0 }
  }

  const unitCenterX = unit.x + TILE_SIZE / 2
  const unitCenterY = unit.y + TILE_SIZE / 2
  const unitVelX = unit.movement?.velocity?.x || 0
  const unitVelY = unit.movement?.velocity?.y || 0
  const radiusSq = AIR_COLLISION_AVOID_RADIUS * AIR_COLLISION_AVOID_RADIUS
  const minDistanceSq = MOVEMENT_CONFIG.MIN_UNIT_DISTANCE * MOVEMENT_CONFIG.MIN_UNIT_DISTANCE
  const timeHorizonFrames = AIR_COLLISION_TIME_HORIZON / BASE_FRAME_SECONDS
  let avoidanceX = 0
  let avoidanceY = 0
  let neighborCount = 0

  for (const otherUnit of units) {
    if (!otherUnit || otherUnit.id === unit.id || otherUnit.health <= 0) continue
    if (isCarrierAircraftCollisionPair(unit, otherUnit)) continue
    if (!isAirborneUnit(otherUnit)) continue

    const otherCenterX = otherUnit.x + TILE_SIZE / 2
    const otherCenterY = otherUnit.y + TILE_SIZE / 2
    const dx = unitCenterX - otherCenterX
    const dy = unitCenterY - otherCenterY
    const distanceSq = dx * dx + dy * dy

    if (distanceSq < 1 || distanceSq > radiusSq) continue

    const relativeVelX = unitVelX - (otherUnit.movement?.velocity?.x || 0)
    const relativeVelY = unitVelY - (otherUnit.movement?.velocity?.y || 0)
    const relativeSpeedSq = relativeVelX * relativeVelX + relativeVelY * relativeVelY
    const closingDot = dx * relativeVelX + dy * relativeVelY

    if (closingDot <= 0 && distanceSq > minDistanceSq) {
      continue
    }

    let timeToClosest = relativeSpeedSq > 0 ? -closingDot / relativeSpeedSq : Infinity
    if (timeToClosest < 0) timeToClosest = 0

    const projectedDx = dx + relativeVelX * Math.min(timeToClosest, timeHorizonFrames)
    const projectedDy = dy + relativeVelY * Math.min(timeToClosest, timeHorizonFrames)
    const projectedDistSq = projectedDx * projectedDx + projectedDy * projectedDy

    const withinHorizon = timeToClosest <= timeHorizonFrames
    const distanceFactor = Math.max(0, 1 - Math.min(projectedDistSq, radiusSq) / radiusSq)
    const safetyFactor = projectedDistSq < minDistanceSq ? 1 : Math.max(0, (minDistanceSq - projectedDistSq) / minDistanceSq)
    const timeFactor = withinHorizon && timeHorizonFrames > 0
      ? 1 - Math.min(1, (timeToClosest * BASE_FRAME_SECONDS) / AIR_COLLISION_TIME_HORIZON)
      : 0

    const strength = (distanceFactor + safetyFactor + timeFactor) * AIR_COLLISION_AVOID_FORCE
    const projectionDistance = Math.sqrt(projectedDistSq) || 1
    avoidanceX += (projectedDx / projectionDistance) * strength
    avoidanceY += (projectedDy / projectionDistance) * strength

    neighborCount++
    if (neighborCount >= AIR_COLLISION_AVOID_MAX_NEIGHBORS) {
      break
    }
  }

  return { x: avoidanceX, y: avoidanceY }
}

// IMP-ab7df47fa02b4fc39c3aed71722df959
// Local ordinary traffic only. No path edits, new orders or special movement controls.
const FRIENDLY_PASS_RADIUS = TILE_SIZE * 2
const FRIENDLY_PASS_MAX_SIDE_FRACTION = 0.8
const FRIENDLY_PASS_CLEARANCE = MOVEMENT_CONFIG.FORCE_FIELD_RADIUS

function isOrdinaryMovingTraffic(unit) {
  return Boolean(unit?.owner && unit.health > 0 && unit.movement?.isMoving &&
    !unit.isNaval && !unit.isAirUnit && !unit.flightState && !unit.pendingTransportId &&
    !unit.embarkedOnId && !unit.factoryExit && !unit.remoteControlActive)
}

export function calculateCollisionAvoidance(unit, units, mapGrid, occupancyMap) {
  if (!unit) return { x: 0, y: 0 }

  const unitCenterX = unit._cx ?? (unit.x + TILE_SIZE / 2)
  const unitCenterY = unit._cy ?? (unit.y + TILE_SIZE / 2)
  let avoidanceX = 0
  let avoidanceY = 0
  let trafficStrength = 0
  let trafficSign = 0
  let trafficId = null
  const trafficEligible = isOrdinaryMovingTraffic(unit)
  const trafficVX = trafficEligible ? (unit.movement.targetVelocity?.x ?? unit.movement.velocity?.x ?? 0) : 0
  const trafficVY = trafficEligible ? (unit.movement.targetVelocity?.y ?? unit.movement.velocity?.y ?? 0) : 0
  const trafficSpeed = Math.hypot(trafficVX, trafficVY)

  const spatialTree = getSpatialQuadtree()
  const ownHull = unit.isNaval ? getNavalHullSegment(unit) : null
  const forceRadius = unit.isNaval
    ? ownHull.boundingRadius + MAX_NAVAL_HULL_BOUNDING_RADIUS + TILE_SIZE * 0.5
    : trafficSpeed > MOVEMENT_CONFIG.MIN_SPEED ? FRIENDLY_PASS_RADIUS : MOVEMENT_CONFIG.FORCE_FIELD_RADIUS
  const nearbyUnits = spatialTree
    ? spatialTree.queryNearbyGround(unitCenterX, unitCenterY, forceRadius, unit.id)
    : []

  for (let i = 0, len = nearbyUnits.length; i < len; i++) {
    const otherUnit = nearbyUnits[i]
    if ((otherUnit.quadcopterBattery === 0 || otherUnit.quadcopterLandingMs != null) || otherUnit.health <= 0) continue
    if (isCarrierAircraftCollisionPair(unit, otherUnit)) continue
    if (separatedByDeck(unit, otherUnit, mapGrid)) continue
    // A ship's broad query radius must not repel it from its own boarding
    // line before it can reach the coast (or repel the line from the ramp).
    if (unit.pendingTransportId === otherUnit.id || otherUnit.pendingTransportId === unit.id) continue
    // F22s should never push ground units via avoidance
    if (otherUnit.type === 'f22Raptor') continue
    // Skip avoidance if this unit is our attack target
    if (unit.target && unit.target === otherUnit) continue

    const otherCenterX = otherUnit._cx ?? (otherUnit.x + TILE_SIZE / 2)
    const otherCenterY = otherUnit._cy ?? (otherUnit.y + TILE_SIZE / 2)
    const dx = unitCenterX - otherCenterX
    const dy = unitCenterY - otherCenterY
    const distSq = dx * dx + dy * dy

    if (distSq < 1) continue

    const centerDistance = Math.sqrt(distSq)
    if (trafficSpeed > MOVEMENT_CONFIG.MIN_SPEED && centerDistance < FRIENDLY_PASS_RADIUS &&
        unit.owner === otherUnit.owner && isOrdinaryMovingTraffic(otherUnit)) {
      const otherVX = otherUnit.movement.targetVelocity?.x ?? otherUnit.movement.velocity?.x ?? 0
      const otherVY = otherUnit.movement.targetVelocity?.y ?? otherUnit.movement.velocity?.y ?? 0
      const relX = trafficVX - otherVX
      const relY = trafficVY - otherVY
      const relativeSpeedSquared = relX * relX + relY * relY
      const closing = dx * relX + dy * relY
      // Parallel or already separating traffic keeps its existing radial behaviour.
      if (otherVX * otherVX + otherVY * otherVY > MOVEMENT_CONFIG.MIN_SPEED ** 2 &&
          relativeSpeedSquared > 0.0001 && closing < 0) {
        const cross = relX * dy - relY * dx
        const predictedSideDistance = Math.abs(cross) / Math.sqrt(relativeSpeedSquared)
        if (predictedSideDistance < FRIENDLY_PASS_CLEARANCE) {
          const strength = (1 - predictedSideDistance / FRIENDLY_PASS_CLEARANCE) *
            (0.6 + 0.4 * (1 - centerDistance / FRIENDLY_PASS_RADIUS))
          if (strength > trafficStrength || (strength === trafficStrength && String(otherUnit.id) < String(trafficId))) {
            trafficStrength = strength
            trafficId = otherUnit.id
            // Reciprocal relative direction gives opposite sides for a pair.
            // Exact symmetry has a stable clockwise convention, not a random choice.
            trafficSign = (cross >= 0 ? 1 : -1) * (trafficVX * relX + trafficVY * relY >= 0 ? 1 : -1)
          }
        }
      }
    }
    const bothNaval = unit.isNaval && otherUnit.isNaval
    const otherHull = bothNaval ? getNavalHullSegment(otherUnit) : null
    const hullClearance = bothNaval ? navalHullDistance(ownHull, otherHull) - ownHull.radius - otherHull.radius : centerDistance
    // The broad hull query finds other ships; ground vehicles keep the normal
    // local radius so idle vehicles near shore cannot repel a ferry offshore.
    const avoidanceDistance = bothNaval ? TILE_SIZE * 1.25 : MOVEMENT_CONFIG.FORCE_FIELD_RADIUS

    if (hullClearance < avoidanceDistance) {
      const normalizedDist = Math.max(0, hullClearance) / avoidanceDistance
      const forceMagnitude = MOVEMENT_CONFIG.FORCE_FIELD_STRENGTH *
        Math.pow(1 - normalizedDist, MOVEMENT_CONFIG.FORCE_FIELD_FALLOFF)

      const invDist = 1 / centerDistance
      avoidanceX += dx * invDist * forceMagnitude
      avoidanceY += dy * invDist * forceMagnitude
    }
  }

  if (trafficStrength > 0 && mapGrid) {
    const dirX = trafficVX / trafficSpeed
    const dirY = trafficVY / trafficSpeed
    const sideX = -dirY * trafficSign
    const sideY = dirX * trafficSign
    // Probe the chosen side ahead using only the existing static blocker and
    // fixed-occupancy checks. In a narrow lane, leave legacy collision response in charge.
    const probeX = Math.floor((unitCenterX + dirX * TILE_SIZE * 0.5 + sideX * TILE_SIZE * 0.65) / TILE_SIZE)
    const probeY = Math.floor((unitCenterY + dirY * TILE_SIZE * 0.5 + sideY * TILE_SIZE * 0.65) / TILE_SIZE)
    if (!isTileBlockedForCollision(mapGrid, probeX, probeY, unit) &&
        fixedOccupancyCount(occupancyMap?.[probeY]?.[probeX] || 0) === 0) {
      const sideSpeed = trafficSpeed * FRIENDLY_PASS_MAX_SIDE_FRACTION * trafficStrength
      const forwardDelta = Math.sqrt(Math.max(0, trafficSpeed * trafficSpeed - sideSpeed * sideSpeed)) - trafficSpeed
      avoidanceX += sideX * sideSpeed + dirX * forwardDelta
      avoidanceY += sideY * sideSpeed + dirY * forwardDelta
    }
  }

  const movement = unit.movement
  if (!movement) return { x: avoidanceX, y: avoidanceY }

  const velX = movement.targetVelocity?.x ?? movement.velocity?.x ?? 0
  const velY = movement.targetVelocity?.y ?? movement.velocity?.y ?? 0
  const speed = Math.sqrt(velX * velX + velY * velY)

  if (speed > 0.0001 && mapGrid) {
    const invSpeed = 1 / speed
    const dirX = velX * invSpeed
    const dirY = velY * invSpeed

    for (let s = 0; s < 3; s++) {
      const step = LOCAL_LOOKAHEAD_STEPS[s]
      const lookDist = step * TILE_SIZE
      const sampleX = unitCenterX + dirX * lookDist
      const sampleY = unitCenterY + dirY * lookDist
      const tileX = (sampleX / TILE_SIZE) | 0
      const tileY = (sampleY / TILE_SIZE) | 0

      let blocked = isTileBlockedForCollision(mapGrid, tileX, tileY, unit)

      if (!blocked && occupancyMap && !unit.isNaval) {
        const row = occupancyMap[tileY]
        if (row) {
          const raw = row[tileX] || 0
          const fixed = fixedOccupancyCount(raw) - (gateOpenFor(mapGrid[tileY]?.[tileX]?.building, unit.owner) ? 1 : 0)
          const movable = movableOccupancyCount(raw)
          const myTileX = (unitCenterX / TILE_SIZE) | 0
          const myTileY = (unitCenterY / TILE_SIZE) | 0
          const onSelf = tileX === myTileX && tileY === myTileY
          // Units and wrecks are pushed by contact forces. Lookahead only
          // steers away from fixed blockers, plus extra units stacked on self.
          blocked = fixed > 0 || (onSelf && movable > 1)
        }
      }

      if (blocked) {
        const tileCenterX = (tileX + 0.5) * TILE_SIZE
        const tileCenterY = (tileY + 0.5) * TILE_SIZE
        const awayX = unitCenterX - tileCenterX
        const awayY = unitCenterY - tileCenterY
        const awayDist = Math.sqrt(awayX * awayX + awayY * awayY) || 1

        const weight = 1 - step / 2
        const strength = weight * LOCAL_LOOKAHEAD_STRENGTH * MOVEMENT_CONFIG.AVOIDANCE_FORCE

        avoidanceX += (awayX / awayDist) * strength
        avoidanceY += (awayY / awayDist) * strength
      }
    }
  }

  const staticCollisionForce = movement.staticCollisionForce
  if (staticCollisionForce) {
    avoidanceX += staticCollisionForce.x
    avoidanceY += staticCollisionForce.y

    staticCollisionForce.x *= staticCollisionForce.decay || STATIC_COLLISION_FORCE_DECAY
    staticCollisionForce.y *= staticCollisionForce.decay || STATIC_COLLISION_FORCE_DECAY

    if (Math.hypot(staticCollisionForce.x, staticCollisionForce.y) < STATIC_COLLISION_FORCE_MIN) {
      movement.staticCollisionForce = null
    }
  }

  return { x: avoidanceX, y: avoidanceY }
}

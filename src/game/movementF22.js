import { areAllied } from './diplomacy.js'
import { TILE_SIZE } from '../config.js'
import { gameState } from '../gameState.js'
import { announceAircraftLowFuel } from '../audio/announcerCues.js'
import { playPositionalSound } from '../sound.js'
import { findPath } from '../units.js'
import { emitSmokeParticles } from '../utils/smokeUtils.js'
import {
  ensureAirstripOperations,
  setAirstripSlotOccupant,
  clearAirstripSlotOccupant,
  claimAirstripParkingSlot,
  enqueueAirstripRunwayOperation,
  tryClaimAirstripRunwayOperation,
  removeAirstripRunwayQueueEntry,
  releaseAirstripRunwayOperation
} from '../utils/airstripUtils.js'
import { getBuildingIdentifier } from '../utils.js'
import {
  canJetTakeOffFromCurrentTile,
  JET_NEEDS_STREET_TAKEOFF_MESSAGE,
  notifyHumanJet,
  shouldJetReturnHomeForFuel,
  updateF22EmergencyLanding,
  updateF22StreetTakeoff
} from './jetFuel.js'
import { getF22WeaponRange, planF22CombatAttack } from './f22AttackGeometry.js'

const F22_GROUND_TAKEOFF_SPEED_MIN = 1.5
const F22_GROUND_TAKEOFF_SPEED_MAX = 2.2
const F22_LANDING_ROLL_SPEED_MIN = 0.45
const F22_LANDING_CENTERLINE_PUSH_SPEED = 0.22
const F22_LANDING_CENTERLINE_STRONG_PUSH_SPEED = 0.34
const F22_TAXI_ACCEL_DURATION_MS = 2200
const F22_LIFTOFF_SPEED_SCALE = 0.5
const F22_ORBIT_RADIUS = TILE_SIZE * 7
const F22_ORBIT_RPS = 0.16
const F22_ORBIT_CRUISE_SPEED_MULTIPLIER = 0.62
const F22_MAP_EDGE_MARGIN = TILE_SIZE * 2.5
const F22_MAP_EDGE_EVADE_RADIUS = TILE_SIZE * 5
const F22_MAP_EDGE_EVADE_DURATION_MS = 1200
const F22_CRASH_DURATION_MS = 3200
const F22_TAKEOFF_CLEARANCE_TIMEOUT_MS = 15000
const F22_TAXI_TO_RUNWAY_TIMEOUT_MS = 20000
const F22_TAKEOFF_ROLL_TIMEOUT_MS = 12000
const F22_LIFTOFF_TIMEOUT_MS = 12000
const F22_LANDING_CLEARANCE_TIMEOUT_MS = 25000
const F22_APPROACH_TIMEOUT_MS = 18000
const F22_LANDING_ROLL_TIMEOUT_MS = 15000
const F22_TAXI_TO_PARKING_TIMEOUT_MS = 22000

const F22_TAKEOFF_OPERATION_STATES = new Set([
  'wait_takeoff_clearance',
  'taxi_to_runway_start',
  'takeoff_roll',
  'liftoff'
])

const F22_LANDING_OPERATION_STATES = new Set([
  'wait_landing_clearance',
  'approach_runway',
  'landing_roll',
  'taxi_to_parking'
])

function getCrashEmitterPoints(unit) {
  const centerX = unit.x + TILE_SIZE / 2
  const centerY = unit.y + TILE_SIZE / 2 - (unit.altitude || 0) * 0.4
  const direction = Number.isFinite(unit.f22CrashDirection) ? unit.f22CrashDirection : (unit.direction || 0)
  const forwardX = Math.cos(direction)
  const forwardY = Math.sin(direction)
  const rightX = -forwardY
  const rightY = forwardX

  const localToWorld = (forwardOffset, rightOffset) => ({
    x: centerX + forwardX * forwardOffset + rightX * rightOffset,
    y: centerY + forwardY * forwardOffset + rightY * rightOffset
  })

  return [
    localToWorld(-21, -6), // left engine
    localToWorld(-21, 6), // right engine
    localToWorld(-4, -19), // left wing root
    localToWorld(-4, 19) // right wing root
  ]
}

function updateF22CrashState(unit, movement, now) {
  if (!unit.f22CrashStartedAt) {
    unit.f22CrashStartedAt = now
    unit.f22CrashWreckDirection = unit.f22CrashDirection
  }

  const elapsed = now - unit.f22CrashStartedAt
  const progress = Math.max(0, Math.min(1, elapsed / F22_CRASH_DURATION_MS))
  const crashDirection = Number.isFinite(unit.f22CrashDirection) ? unit.f22CrashDirection : (unit.direction || 0)
  const startAltitude = Math.max(unit.f22CrashStartAltitude || unit.maxAltitude || TILE_SIZE, 1)

  unit.flightState = 'airborne'
  unit.helipadLandingRequested = false
  unit.f22PendingTakeoff = false
  unit.f22AssignedDestination = null
  unit.flightPlan = null
  unit.path = []
  unit.moveTarget = null
  unit.target = null

  const f22MaxSpeed = Math.max(unit.airCruiseSpeed || 0, unit.speed || 0, 1.2)
  const crashSpeedCap = f22MaxSpeed * 0.5
  const crashSpeed = Math.min(Math.max(unit.f22CrashInitialSpeed || 0, 0), crashSpeedCap)
  movement.targetVelocity.x = Math.cos(crashDirection) * crashSpeed
  movement.targetVelocity.y = Math.sin(crashDirection) * crashSpeed
  movement.isMoving = true
  movement.targetRotation = crashDirection
  movement.rotation = crashDirection
  unit.direction = crashDirection
  unit.rotation = crashDirection
  unit.f22CrashWreckDirection = crashDirection

  unit.altitude = Math.max(0, startAltitude * (1 - progress))
  const altitudeRatio = Math.max(0, Math.min(1, unit.altitude / Math.max(unit.maxAltitude || startAltitude, 1)))
  unit.shadow = {
    offset: altitudeRatio * TILE_SIZE * 1.8,
    scale: 1 + altitudeRatio * 0.5
  }

  if (!unit.lastF22CrashSmokeAt || now - unit.lastF22CrashSmokeAt >= 80) {
    const emitters = getCrashEmitterPoints(unit)
    emitters.forEach(point => emitSmokeParticles(gameState, point.x, point.y, now, {
      count: 1,
      fireIntensity: 0.6 + (1 - progress) * 0.35
    }))
    unit.lastF22CrashSmokeAt = now
  }

  if (progress >= 1 || unit.altitude <= 0.5) {
    if (!unit.f22CrashImpactHandled) {
      playPositionalSound('f22CrashImpact', unit.x + TILE_SIZE / 2, unit.y + TILE_SIZE / 2, 0.7)
      if (Array.isArray(gameState.explosions)) {
        gameState.explosions.push({
          x: unit.x + TILE_SIZE / 2,
          y: unit.y + TILE_SIZE / 2,
          startTime: now,
          duration: 420,
          radius: TILE_SIZE * 1.8,
          maxRadius: TILE_SIZE * 1.8
        })
      }
      unit.f22CrashImpactHandled = true
    }

    unit.f22State = 'crashed'
    unit.flightState = 'grounded'
    unit.health = 0
    unit.altitude = 0
    unit.shadow = { offset: 0, scale: 1 }
    movement.targetVelocity.x = 0
    movement.targetVelocity.y = 0
    movement.isMoving = false
  }
}

export function beginF22CrashSequence(unit, now = performance.now()) {
  if (!unit || (unit.type !== 'f22Raptor' && unit.type !== 'f35' && unit.type !== 'c5Galaxy')) return false
  if (unit.f22State === 'crashing' || unit.f22State === 'crashed') return true
  if (unit.flightState === 'grounded') return false

  unit.f22CrashStartedAt = now
  unit.f22CrashDirection = Number.isFinite(unit.direction)
    ? unit.direction
    : Number.isFinite(unit.movement?.rotation)
      ? unit.movement.rotation
      : 0
  unit.f22CrashWreckDirection = unit.f22CrashDirection
  unit.f22CrashStartAltitude = Math.max(unit.altitude || unit.maxAltitude * 0.8 || TILE_SIZE, TILE_SIZE * 0.35)
  const currentVelocityX = unit.movement?.velocity?.x || 0
  const currentVelocityY = unit.movement?.velocity?.y || 0
  const sampledCrashSpeed = Math.max(
    Math.hypot(currentVelocityX, currentVelocityY),
    Math.hypot(unit.movement?.targetVelocity?.x || 0, unit.movement?.targetVelocity?.y || 0)
  )
  unit.f22CrashInitialSpeed = sampledCrashSpeed > 0.01
    ? sampledCrashSpeed
    : (unit.airCruiseSpeed || unit.speed || 1.2)
  unit.f22CrashImpactHandled = false
  unit.lastF22CrashSmokeAt = null
  unit.f22State = 'crashing'
  unit.helipadLandingRequested = false
  unit.target = null
  unit.volleyState = null
  return true
}

function isTaxiSurfaceTile(tile) {
  return Boolean(tile) && (tile.type === 'street' || tile.airstripStreet)
}

function findNearestTaxiTile(originTile, maxRadius = 6) {
  if (!originTile || !Array.isArray(gameState.mapGrid) || !Array.isArray(gameState.mapGrid[0])) {
    return null
  }

  const mapHeight = gameState.mapGrid.length
  const mapWidth = gameState.mapGrid[0].length
  const inBounds = (x, y) => x >= 0 && y >= 0 && x < mapWidth && y < mapHeight

  if (inBounds(originTile.x, originTile.y) && isTaxiSurfaceTile(gameState.mapGrid[originTile.y][originTile.x])) {
    return { x: originTile.x, y: originTile.y }
  }

  for (let radius = 1; radius <= maxRadius; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue
        const x = originTile.x + dx
        const y = originTile.y + dy
        if (!inBounds(x, y)) continue
        if (isTaxiSurfaceTile(gameState.mapGrid[y][x])) {
          return { x, y }
        }
      }
    }
  }

  return null
}

function reachedTaxiDestinationTile(unit, destinationTile, radius = TILE_SIZE * 0.55) {
  if (!destinationTile) return false
  const center = getUnitCenter(unit)
  const targetX = destinationTile.x * TILE_SIZE + TILE_SIZE / 2
  const targetY = destinationTile.y * TILE_SIZE + TILE_SIZE / 2
  return Math.hypot(center.x - targetX, center.y - targetY) <= radius
}

function getUnitCenter(unit) {
  return {
    x: unit.x + TILE_SIZE / 2,
    y: unit.y + TILE_SIZE / 2
  }
}

function ensureRunwayData(unit) {
  if (!unit.airstripId && Array.isArray(gameState.buildings)) {
    const fallbackAirstrips = gameState.buildings.filter(building =>
      building?.type === 'airstrip' &&
      building.health > 0 &&
      building.owner === unit.owner
    )

    if (fallbackAirstrips.length > 0) {
      const unitCenter = getUnitCenter(unit)
      fallbackAirstrips.sort((a, b) => {
        const aCenterX = (a.x + (a.width || 0) / 2) * TILE_SIZE
        const aCenterY = (a.y + (a.height || 0) / 2) * TILE_SIZE
        const bCenterX = (b.x + (b.width || 0) / 2) * TILE_SIZE
        const bCenterY = (b.y + (b.height || 0) / 2) * TILE_SIZE
        const aDist = Math.hypot(unitCenter.x - aCenterX, unitCenter.y - aCenterY)
        const bDist = Math.hypot(unitCenter.x - bCenterX, unitCenter.y - bCenterY)
        return aDist - bDist
      })

      const fallbackAirstrip = fallbackAirstrips[0]
      unit.airstripId = getBuildingIdentifier(fallbackAirstrip)
      if (!unit.helipadTargetId) {
        unit.helipadTargetId = unit.airstripId
      }
    }
  }

  if (unit.runwayPoints?.runwayStart && unit.runwayPoints?.runwayLiftOff && unit.runwayPoints?.runwayExit) {
    return
  }

  if (!unit.airstripId || !Array.isArray(gameState.buildings)) {
    return
  }

  const airstrip = gameState.buildings.find(building => getBuildingIdentifier(building) === unit.airstripId)
  if (!airstrip) return

  ensureAirstripOperations(airstrip)
  unit.runwayPoints = airstrip.runwayPoints
}

function getAirstripForUnit(unit) {
  if (!unit.airstripId || !Array.isArray(gameState.buildings)) return null
  return gameState.buildings.find(building => getBuildingIdentifier(building) === unit.airstripId)
}

function reachedWorldPoint(unit, worldPoint, radius = TILE_SIZE * 0.5) {
  if (!worldPoint) return false
  const center = getUnitCenter(unit)
  return Math.hypot(center.x - worldPoint.x, center.y - worldPoint.y) <= radius
}

function applyLandingCenterlinePush(unit, movement, runway) {
  if (!runway?.runwayStart || !runway?.runwayExit) return

  const center = getUnitCenter(unit)
  const runwayCenterY = (runway.runwayStart.worldY + runway.runwayExit.worldY) / 2
  const centerlineDelta = runwayCenterY - center.y
  const normalizedDelta = Math.max(-1, Math.min(1, centerlineDelta / (TILE_SIZE * 1.1)))

  const tileX = Math.floor(center.x / TILE_SIZE)
  const tileY = Math.floor(center.y / TILE_SIZE)
  const tile = gameState.mapGrid?.[tileY]?.[tileX]
  const onTaxiSurface = isTaxiSurfaceTile(tile)

  const pushSpeed = onTaxiSurface
    ? F22_LANDING_CENTERLINE_PUSH_SPEED
    : F22_LANDING_CENTERLINE_STRONG_PUSH_SPEED

  movement.targetVelocity.y = normalizedDelta * pushSpeed

  if (!onTaxiSurface) {
    movement.velocity.y *= 0.75
  }
}

function routeTaxiToPoint(unit, targetPoint) {
  if (!targetPoint || !Array.isArray(gameState.mapGrid)) return
  const startTile = {
    x: Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE),
    y: Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  }
  const initialDestTile = { x: targetPoint.x, y: targetPoint.y }
  let resolvedDestTile = initialDestTile

  let path = findPath(startTile, resolvedDestTile, gameState.mapGrid, gameState.occupancyMap, undefined, {
    strictDestination: true,
    unitOwner: unit.owner,
    streetOnly: true
  })

  if (!path || path.length <= 1) {
    const fallbackTile = findNearestTaxiTile(initialDestTile, 8)
    if (fallbackTile) {
      resolvedDestTile = fallbackTile
      path = findPath(startTile, resolvedDestTile, gameState.mapGrid, gameState.occupancyMap, undefined, {
        strictDestination: true,
        unitOwner: unit.owner,
        streetOnly: true
      })
    }
  }

  unit.path = path && path.length > 1 ? path.slice(1) : []
  unit.moveTarget = resolvedDestTile
  unit.f22TaxiDestinationTile = resolvedDestTile
}

function isRunwayStartClear(unit, runway) {
  if (!Array.isArray(gameState.units) || !runway?.runwayStart) {
    return true
  }

  const startX = runway.runwayStart.worldX
  const startY = runway.runwayStart.worldY
  const clearanceRadius = TILE_SIZE * 0.8

  for (const otherUnit of gameState.units) {
    if (!otherUnit || otherUnit.id === unit.id || otherUnit.health <= 0) continue
    if (otherUnit.type !== 'f22Raptor') continue
    if (otherUnit.flightState !== 'grounded') continue
    const centerX = otherUnit.x + TILE_SIZE / 2
    const centerY = otherUnit.y + TILE_SIZE / 2
    if (Math.hypot(centerX - startX, centerY - startY) <= clearanceRadius) {
      return false
    }
  }

  return true
}

function shouldReturnToAirstrip(unit) {
  return shouldJetReturnHomeForFuel(unit)
}

function getFollowTargetEntity(unit) {
  const followTargetId = unit?.f22AssignedDestination?.followTargetId
  if (!followTargetId) return null

  if (Array.isArray(gameState.units)) {
    const unitTarget = gameState.units.find(candidate => candidate && candidate.id === followTargetId && candidate.health > 0 && !areAllied(gameState, unit.owner, candidate.owner))
    if (unitTarget) return unitTarget
  }

  if (Array.isArray(gameState.buildings)) {
    const buildingTarget = gameState.buildings.find(candidate => candidate && candidate.id === followTargetId && candidate.health > 0 && !areAllied(gameState, unit.owner, candidate.owner))
    if (buildingTarget) return buildingTarget
  }

  return null
}

function isFollowTargetAlive(unit) {
  return Boolean(getFollowTargetEntity(unit))
}

function sanitizeAirstripRunwayState(airstrip) {
  if (!airstrip) return
  ensureAirstripOperations(airstrip)

  const liveF22Ids = new Set((Array.isArray(gameState.units) ? gameState.units : [])
    .filter(candidate => candidate && candidate.type === 'f22Raptor' && candidate.health > 0)
    .map(candidate => candidate.id))

  const isTakeoffState = id => {
    const unit = gameState.units?.find(candidate => candidate && candidate.id === id)
    return Boolean(unit && F22_TAKEOFF_OPERATION_STATES.has(unit.f22State))
  }

  const isLandingState = id => {
    const unit = gameState.units?.find(candidate => candidate && candidate.id === id)
    return Boolean(unit && F22_LANDING_OPERATION_STATES.has(unit.f22State))
  }

  airstrip.f22RunwayTakeoffQueue = airstrip.f22RunwayTakeoffQueue.filter(id => liveF22Ids.has(id) && isTakeoffState(id))
  airstrip.f22RunwayLandingQueue = airstrip.f22RunwayLandingQueue.filter(id => liveF22Ids.has(id) && isLandingState(id))

  if (airstrip.f22RunwayOperation?.unitId) {
    const activeUnitId = airstrip.f22RunwayOperation.unitId
    const type = airstrip.f22RunwayOperation.type
    const valid =
      liveF22Ids.has(activeUnitId) &&
      ((type === 'takeoff' && isTakeoffState(activeUnitId)) ||
       (type === 'landing' && isLandingState(activeUnitId)))

    if (!valid) {
      airstrip.f22RunwayOperation = null
    }
  }
}

function forceParkAtAssignedAirstrip(unit, airstrip) {
  if (!airstrip) return false
  ensureAirstripOperations(airstrip)

  if (!Number.isInteger(unit.airstripParkingSlotIndex) ||
      (airstrip.f22OccupiedSlotUnitIds?.[unit.airstripParkingSlotIndex] &&
       airstrip.f22OccupiedSlotUnitIds[unit.airstripParkingSlotIndex] !== unit.id)) {
    const slot = claimAirstripParkingSlot(airstrip, unit.airstripParkingSlotIndex ?? null)
    if (slot >= 0) {
      unit.airstripParkingSlotIndex = slot
    }
  }

  const parking = airstrip.f22ParkingSpots?.[unit.airstripParkingSlotIndex]
  if (!parking) return false

  unit.x = parking.worldX - TILE_SIZE / 2
  unit.y = parking.worldY - TILE_SIZE / 2
  unit.tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  unit.tileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  unit.path = []
  unit.moveTarget = null
  unit.f22TaxiDestinationTile = null
  unit.flightPlan = null
  unit.flightState = 'grounded'
  unit.altitude = 0
  unit.shadow = { offset: 0, scale: 1 }
  unit.f22State = 'parked'
  unit.helipadLandingRequested = false
  unit.f22PendingTakeoff = false
  unit.landedHelipadId = getBuildingIdentifier(airstrip)
  unit.helipadTargetId = unit.landedHelipadId
  unit.direction = parking.facing
  unit.rotation = parking.facing
  setAirstripSlotOccupant(airstrip, unit.airstripParkingSlotIndex, unit.id)
  airstrip.landedUnitId = unit.id
  releaseAirstripRunwayOperation(airstrip, unit.id)

  return true
}

function easeInQuad(t) {
  const clamped = Math.max(0, Math.min(1, t))
  return clamped * clamped
}

function easeOutQuad(t) {
  const clamped = Math.max(0, Math.min(1, t))
  return clamped * (2 - clamped)
}

function easeInSine(t) {
  const clamped = Math.max(0, Math.min(1, t))
  return 1 - Math.cos((clamped * Math.PI) / 2)
}

function easeOutSine(t) {
  const clamped = Math.max(0, Math.min(1, t))
  return Math.sin((clamped * Math.PI) / 2)
}

function resolveFollowTargetDestination(unit) {
  const assigned = unit.f22AssignedDestination
  if (!assigned?.followTargetId || !Array.isArray(gameState.units)) {
    return assigned
  }

  const followTarget = gameState.units.find(candidate => candidate && candidate.id === assigned.followTargetId && candidate.health > 0)
  if (!followTarget) {
    return assigned
  }

  const centerX = followTarget.x + TILE_SIZE / 2
  let centerY = followTarget.y + TILE_SIZE / 2
  if ((followTarget.type === 'apache' || followTarget.type === 'f22Raptor' || followTarget.type === 'f35') && followTarget.altitude) {
    centerY -= followTarget.altitude * 0.4
  }

  return {
    ...assigned,
    x: centerX,
    y: centerY
  }
}

function getTargetCenterFromUnitTarget(target) {
  if (!target || target.health <= 0) return null

  if (target.tileX !== undefined) {
    const centerX = target.x + TILE_SIZE / 2
    let centerY = target.y + TILE_SIZE / 2
    if ((target.type === 'apache' || target.type === 'f22Raptor' || target.type === 'f35') && target.altitude) {
      centerY -= target.altitude * 0.4
    }
    return { x: centerX, y: centerY }
  }

  if (typeof target.width === 'number' && typeof target.height === 'number') {
    return {
      x: target.x * TILE_SIZE + (target.width * TILE_SIZE) / 2,
      y: target.y * TILE_SIZE + (target.height * TILE_SIZE) / 2
    }
  }

  return null
}

function getMapWorldBounds() {
  if (!Array.isArray(gameState.mapGrid) || !Array.isArray(gameState.mapGrid[0])) {
    return null
  }

  const width = gameState.mapGrid[0].length * TILE_SIZE
  const height = gameState.mapGrid.length * TILE_SIZE
  return {
    minX: F22_MAP_EDGE_MARGIN,
    minY: F22_MAP_EDGE_MARGIN,
    maxX: Math.max(F22_MAP_EDGE_MARGIN, width - F22_MAP_EDGE_MARGIN),
    maxY: Math.max(F22_MAP_EDGE_MARGIN, height - F22_MAP_EDGE_MARGIN)
  }
}

function clampPointToMapBounds(point, bounds) {
  if (!point || !bounds) return point
  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, point.x)),
    y: Math.max(bounds.minY, Math.min(bounds.maxY, point.y))
  }
}

function getF22BorderEvasionDestination(unit, now) {
  const bounds = getMapWorldBounds()
  if (!bounds) return null

  if (unit.f22BorderEvadePoint && unit.f22BorderEvadeUntil && unit.f22BorderEvadeUntil > now) {
    return clampPointToMapBounds(unit.f22BorderEvadePoint, bounds)
  }

  const center = getUnitCenter(unit)
  const nearLeft = center.x <= bounds.minX + F22_MAP_EDGE_EVADE_RADIUS
  const nearRight = center.x >= bounds.maxX - F22_MAP_EDGE_EVADE_RADIUS
  const nearTop = center.y <= bounds.minY + F22_MAP_EDGE_EVADE_RADIUS
  const nearBottom = center.y >= bounds.maxY - F22_MAP_EDGE_EVADE_RADIUS

  if (!nearLeft && !nearRight && !nearTop && !nearBottom) {
    unit.f22BorderEvadePoint = null
    unit.f22BorderEvadeUntil = null
    return null
  }

  const inwardX = nearLeft
    ? bounds.minX + F22_MAP_EDGE_EVADE_RADIUS
    : nearRight
      ? bounds.maxX - F22_MAP_EDGE_EVADE_RADIUS
      : center.x
  const inwardY = nearTop
    ? bounds.minY + F22_MAP_EDGE_EVADE_RADIUS
    : nearBottom
      ? bounds.maxY - F22_MAP_EDGE_EVADE_RADIUS
      : center.y

  unit.f22BorderEvadePoint = { x: inwardX, y: inwardY }
  unit.f22BorderEvadeUntil = now + F22_MAP_EDGE_EVADE_DURATION_MS
  return clampPointToMapBounds(unit.f22BorderEvadePoint, bounds)
}

function updateOrbitFlightPlan(unit, now) {
  const resolvedCenter = resolveFollowTargetDestination(unit)
  if (!resolvedCenter) return
  const bounds = getMapWorldBounds()
  const center = clampPointToMapBounds(resolvedCenter, bounds)
  const borderEvadeCenter = getF22BorderEvasionDestination(unit, now)
  const orbitCenter = borderEvadeCenter || center

  // Clamping used to replace the destination with `{x, y}` and drop `mode`.
  // Combat runs and the empty-target return both key off that mode.
  unit.f22AssignedDestination = {
    ...resolvedCenter,
    x: center.x,
    y: center.y
  }

  const isCombatMode = resolvedCenter.mode === 'combat'
  if (isCombatMode) {
    const weaponRange = getF22WeaponRange(unit)
    const attackPlan = planF22CombatAttack(unit, resolvedCenter, bounds, weaponRange)
    unit.f22OrbitSpeedMultiplier = borderEvadeCenter ? 1 : attackPlan.speedMultiplier
    const waypoint = borderEvadeCenter || attackPlan
    unit.flightPlan = {
      x: waypoint.x,
      y: waypoint.y,
      stopRadius: TILE_SIZE * 0.2,
      mode: 'orbit',
      destinationTile: center.destinationTile || null,
      followTargetId: center.followTargetId || null
    }
    return
  }

  const unitCenter = getUnitCenter(unit)
  const distanceToCenter = Math.hypot(unitCenter.x - orbitCenter.x, unitCenter.y - orbitCenter.y)
  const baseOrbitRadius = F22_ORBIT_RADIUS

  if (distanceToCenter < baseOrbitRadius * 0.65) {
    unit.f22OrbitRadiusBoostUntil = now + 1400
  }

  const boostedRadius = unit.f22OrbitRadiusBoostUntil && unit.f22OrbitRadiusBoostUntil > now
    ? baseOrbitRadius * 1.18
    : baseOrbitRadius

  const dtMs = Math.max(16, now - (unit.lastF22Update || now))
  const dt = dtMs / 1000
  const prevAngle = Number.isFinite(unit.f22OrbitAngle) ? unit.f22OrbitAngle : 0
  const orbitRps = F22_ORBIT_RPS
  const nextAngle = prevAngle + (Math.PI * 2 * orbitRps * dt)
  unit.f22OrbitAngle = nextAngle

  const waveAmount = TILE_SIZE * 0.7
  const radiusWave = Math.sin(nextAngle * 2.4) * waveAmount
  const minRadius = TILE_SIZE * 2.5
  const dynamicRadius = Math.max(minRadius, boostedRadius + radiusWave)

  const orbitCaptureRange = baseOrbitRadius
  unit.f22OrbitSpeedMultiplier = distanceToCenter <= orbitCaptureRange
    ? F22_ORBIT_CRUISE_SPEED_MULTIPLIER
    : 1

  unit.flightPlan = {
    x: orbitCenter.x + Math.cos(nextAngle) * dynamicRadius,
    y: orbitCenter.y + Math.sin(nextAngle) * dynamicRadius,
    stopRadius: TILE_SIZE * 0.2,
    mode: 'orbit',
    destinationTile: center.destinationTile || null,
    followTargetId: center.followTargetId || null
  }
}

export function updateF22FlightState(unit, movement, now) {
  ensureRunwayData(unit)
  const finishTick = () => {
    unit.lastF22Update = now
  }

  if (!unit.f22State) {
    unit.f22State = unit.flightState === 'grounded' ? 'parked' : 'airborne'
  }

  if (unit.f22State === 'crashing') {
    updateF22CrashState(unit, movement, now)
    finishTick()
    return
  }

  if (unit.f22State === 'emergency_landing' || unit.emergencyFuelLanding) {
    updateF22EmergencyLanding(unit, movement, now)
    finishTick()
    return
  }

  if (unit.f22State === 'street_takeoff') {
    updateF22StreetTakeoff(unit, movement, now)
    finishTick()
    return
  }

  if (unit.target && unit.target.health <= 0) {
    unit.target = null
  }

  if (!unit.f22AssignedDestination && unit.target?.health > 0) {
    const targetCenter = getTargetCenterFromUnitTarget(unit.target)
    if (targetCenter) {
      unit.f22AssignedDestination = {
        x: targetCenter.x,
        y: targetCenter.y,
        stopRadius: TILE_SIZE * 0.25,
        mode: 'combat',
        destinationTile: null,
        followTargetId: unit.target.id || null
      }
      const unitCenterX = unit.x + TILE_SIZE / 2
      const unitCenterY = unit.y + TILE_SIZE / 2
      unit.f22OrbitAngle = Math.atan2(unitCenterY - targetCenter.y, unitCenterX - targetCenter.x)
    }
  }

  const runway = unit.runwayPoints
  if (!runway) {
    if (unit.f22PendingTakeoff && unit.flightState === 'grounded') {
      if (!canJetTakeOffFromCurrentTile(unit)) {
        unit.f22PendingTakeoff = false
        if (!unit.streetTakeoffBlockedNotified) {
          unit.streetTakeoffBlockedNotified = true
          notifyHumanJet(unit, JET_NEEDS_STREET_TAKEOFF_MESSAGE)
        }
        finishTick()
        return
      }
      unit.streetTakeoffBlockedNotified = false
      unit.f22State = 'street_takeoff'
      updateF22StreetTakeoff(unit, movement, now)
    }
    finishTick()
    return
  }

  const airstrip = getAirstripForUnit(unit)
  if (airstrip) {
    ensureAirstripOperations(airstrip)
    sanitizeAirstripRunwayState(airstrip)
  }

  if (unit.lastF22State !== unit.f22State) {
    unit.lastF22State = unit.f22State
    unit.lastF22StateChangeAt = now
  }

  const stateAgeMs = now - (unit.lastF22StateChangeAt || now)

  if (unit.helipadLandingRequested && unit.f22State === 'airborne') {
    unit.f22State = 'wait_landing_clearance'
  }

  if (unit.f22State === 'parked' && unit.f22PendingTakeoff) {
    if (!canJetTakeOffFromCurrentTile(unit)) {
      unit.f22PendingTakeoff = false
      if (!unit.streetTakeoffBlockedNotified) {
        unit.streetTakeoffBlockedNotified = true
        notifyHumanJet(unit, JET_NEEDS_STREET_TAKEOFF_MESSAGE)
      }
      finishTick()
      return
    }
    unit.streetTakeoffBlockedNotified = false
    if (airstrip) {
      enqueueAirstripRunwayOperation(airstrip, unit.id, 'takeoff')
      unit.f22State = 'wait_takeoff_clearance'
    } else {
      unit.f22State = 'street_takeoff'
      updateF22StreetTakeoff(unit, movement, now)
      finishTick()
      return
    }
  }

  if (unit.f22State === 'wait_takeoff_clearance') {
    unit.flightState = 'grounded'
    unit.altitude = 0
    unit.shadow = { offset: 0, scale: 1 }
    movement.targetVelocity.x = 0
    movement.targetVelocity.y = 0
    movement.isMoving = false

    const runwayGranted = airstrip ? tryClaimAirstripRunwayOperation(airstrip, unit.id, 'takeoff') : true
    if (!runwayGranted) {
      if (stateAgeMs > F22_TAKEOFF_CLEARANCE_TIMEOUT_MS && airstrip) {
        sanitizeAirstripRunwayState(airstrip)
        unit.lastF22StateChangeAt = now
      }
      finishTick()
      return
    }

    if (!isRunwayStartClear(unit, runway)) {
      if (stateAgeMs > F22_TAKEOFF_CLEARANCE_TIMEOUT_MS) {
        unit.lastF22StateChangeAt = now
      }
      finishTick()
      return
    }

    if (airstrip) {
      clearAirstripSlotOccupant(airstrip, unit.id)
      if (airstrip.landedUnitId === unit.id) {
        airstrip.landedUnitId = null
      }
    }
    unit.f22State = 'taxi_to_runway_start'
    routeTaxiToPoint(unit, runway.runwayStart)
  }

  if (unit.f22State === 'taxi_to_runway_start') {
    unit.flightState = 'grounded'
    unit.altitude = 0
    unit.shadow = { offset: 0, scale: 1 }
    if (!unit.f22TaxiStartTime) {
      unit.f22TaxiStartTime = now
    }
    const taxiProgress = Math.max(0, Math.min(1, (now - unit.f22TaxiStartTime) / F22_TAXI_ACCEL_DURATION_MS))
    unit.speedModifier = 0.45 + (taxiProgress * 0.95)

    const reachedRunwayStart = reachedWorldPoint(unit, { x: runway.runwayStart.worldX, y: runway.runwayStart.worldY }, TILE_SIZE * 0.6)
    if ((!unit.path || unit.path.length === 0) && !reachedRunwayStart) {
      const shouldRetryRoute = !unit.lastF22TaxiRouteAttemptAt || now - unit.lastF22TaxiRouteAttemptAt > 400
      if (shouldRetryRoute) {
        routeTaxiToPoint(unit, runway.runwayStart)
        unit.lastF22TaxiRouteAttemptAt = now
      }
    }

    if ((!unit.path || unit.path.length === 0) && reachedRunwayStart) {
      unit.f22State = 'takeoff_roll'
      unit.manualFlightState = 'takeoff'
      unit.f22TaxiStartTime = 0
      unit.path = []
      unit.moveTarget = null
      unit.f22TaxiDestinationTile = null
      unit.direction = 0
      unit.rotation = 0
    }

    if (stateAgeMs > F22_TAXI_TO_RUNWAY_TIMEOUT_MS) {
      unit.x = runway.runwayStart.worldX - TILE_SIZE / 2
      unit.y = runway.runwayStart.worldY - TILE_SIZE / 2
      unit.path = []
      unit.moveTarget = null
      unit.f22TaxiDestinationTile = null
      unit.f22State = 'takeoff_roll'
      unit.lastF22StateChangeAt = now
      unit.direction = 0
      unit.rotation = 0
    }
    finishTick()
    return
  }

  if (unit.f22State === 'takeoff_roll') {
    unit.flightState = 'grounded'
    unit.altitude = 0
    unit.shadow = { offset: 0, scale: 1 }
    unit.direction = 0
    unit.rotation = 0
    movement.isMoving = true
    movement.targetRotation = 0
    const centerX = getUnitCenter(unit).x
    const takeoffStartX = runway.runwayStart.worldX
    const takeoffLiftX = Math.max(takeoffStartX + 1, runway.runwayLiftOff.worldX)
    const rollProgress = Math.max(0, Math.min(1, (centerX - takeoffStartX) / (takeoffLiftX - takeoffStartX)))
    const easedThrottle = easeOutQuad(rollProgress)
    movement.targetVelocity.x = F22_GROUND_TAKEOFF_SPEED_MIN + (F22_GROUND_TAKEOFF_SPEED_MAX - F22_GROUND_TAKEOFF_SPEED_MIN) * easedThrottle
    movement.targetVelocity.y = 0

    if (centerX >= runway.runwayLiftOff.worldX) {
      unit.f22State = 'liftoff'
      unit.f22PendingTakeoff = false
    }

    if (stateAgeMs > F22_TAKEOFF_ROLL_TIMEOUT_MS) {
      unit.f22State = 'liftoff'
      unit.f22PendingTakeoff = false
      unit.lastF22StateChangeAt = now
      unit.x = Math.max(unit.x, runway.runwayLiftOff.worldX - TILE_SIZE / 2)
    }
    finishTick()
    return
  }

  if (unit.f22State === 'liftoff') {
    unit.flightState = 'takeoff'
    if (!unit.f22TakeoffSoundPlayed) {
      playPositionalSound('f22Takeoff', unit.x, unit.y, 0.55)
      unit.f22TakeoffSoundPlayed = true
    }

    unit.direction = 0
    unit.rotation = 0
    movement.isMoving = true
    movement.targetRotation = 0
    const liftOffStartX = runway.runwayLiftOff.worldX
    const liftOffEndX = Math.max(liftOffStartX + 1, runway.runwayExit.worldX)
    const centerX = getUnitCenter(unit).x
    const climbProgress = Math.max(0, Math.min(1, (centerX - liftOffStartX) / (liftOffEndX - liftOffStartX)))
    movement.targetVelocity.x = unit.airCruiseSpeed * F22_LIFTOFF_SPEED_SCALE * (0.65 + 0.35 * easeOutSine(climbProgress))
    movement.targetVelocity.y = 0

    unit.altitude = unit.maxAltitude * easeInSine(climbProgress)
    const altitudeRatio = Math.min(1, unit.altitude / unit.maxAltitude)
    unit.shadow = {
      offset: altitudeRatio * TILE_SIZE * 1.8,
      scale: 1 + altitudeRatio * 0.5
    }

    if (getUnitCenter(unit).x >= runway.runwayExit.worldX) {
      unit.f22State = 'airborne'
      unit.flightState = 'airborne'
      unit.f22TakeoffSoundPlayed = false
      unit.landedOnGround = false
      unit.emergencyFuelLandingNotified = false
      movement.isMoving = true
      if (airstrip) {
        releaseAirstripRunwayOperation(airstrip, unit.id)
      }
      // Ensure there is always a destination after takeoff
      if (!unit.f22AssignedDestination) {
        // Fallback: if unit has a target, derive destination from it
        if (unit.target?.health > 0) {
          const tc = getTargetCenterFromUnitTarget(unit.target)
          if (tc) {
            unit.f22AssignedDestination = {
              x: tc.x,
              y: tc.y,
              stopRadius: TILE_SIZE * 0.25,
              mode: 'combat',
              destinationTile: null,
              followTargetId: unit.target.id || null
            }
          }
        }
        // If still no destination, fly forward from runway exit
        if (!unit.f22AssignedDestination) {
          const exitX = runway.runwayExit?.worldX || (unit.x + TILE_SIZE * 8)
          const exitY = runway.runwayExit?.worldY || unit.y
          unit.f22AssignedDestination = {
            x: exitX + TILE_SIZE * 6,
            y: exitY,
            stopRadius: TILE_SIZE * 2,
            mode: 'manual',
            destinationTile: null,
            followTargetId: null
          }
        }
      }
      unit.flightPlan = {
        x: unit.f22AssignedDestination.x,
        y: unit.f22AssignedDestination.y,
        stopRadius: unit.f22AssignedDestination.stopRadius,
        mode: unit.f22AssignedDestination.mode || 'manual',
        destinationTile: unit.f22AssignedDestination.destinationTile || null,
        followTargetId: unit.f22AssignedDestination.followTargetId || null
      }
    }

    if (stateAgeMs > F22_LIFTOFF_TIMEOUT_MS) {
      unit.f22State = 'airborne'
      unit.flightState = 'airborne'
      unit.f22TakeoffSoundPlayed = false
      unit.landedOnGround = false
      unit.emergencyFuelLandingNotified = false
      if (airstrip) {
        releaseAirstripRunwayOperation(airstrip, unit.id)
      }
      if (unit.f22AssignedDestination?.mode === 'combat' && isFollowTargetAlive(unit)) {
        unit.helipadLandingRequested = false
      }
      unit.lastF22StateChangeAt = now
    }
    finishTick()
    return
  }

  if (unit.f22State === 'wait_landing_clearance' || unit.f22State === 'approach_runway') {
    unit.flightState = 'airborne'
    if (airstrip) {
      enqueueAirstripRunwayOperation(airstrip, unit.id, 'landing')
    }

    const runwayGranted = airstrip ? tryClaimAirstripRunwayOperation(airstrip, unit.id, 'landing') : true
    if (!runwayGranted) {
      unit.f22State = 'wait_landing_clearance'
      const holdingAngle = Number.isFinite(unit.f22OrbitAngle) ? unit.f22OrbitAngle : 0
      const dtSec = Math.max(0.016, (now - (unit.lastF22Update || now)) / 1000)
      // Determine queue position for angular staggering
      const queuePos = airstrip?.f22RunwayLandingQueue?.indexOf(unit.id) ?? 0
      const queueOffset = queuePos * (Math.PI * 2 / Math.max(1, airstrip?.f22RunwayLandingQueue?.length ?? 1))
      unit.f22OrbitAngle = holdingAngle + (Math.PI * 2 * 0.08 * dtSec)
      const holdRadius = TILE_SIZE * 10
      unit.flightPlan = {
        x: runway.runwayExit.worldX + Math.cos(unit.f22OrbitAngle + queueOffset) * holdRadius,
        y: runway.runwayExit.worldY + Math.sin(unit.f22OrbitAngle + queueOffset) * holdRadius,
        stopRadius: TILE_SIZE * 0.25,
        mode: 'airstrip'
      }
      if (stateAgeMs > F22_LANDING_CLEARANCE_TIMEOUT_MS && airstrip) {
        sanitizeAirstripRunwayState(airstrip)
        unit.lastF22StateChangeAt = now
      }
      finishTick()
      return
    }

    unit.f22State = 'approach_runway'
    unit.flightPlan = {
      x: runway.runwayExit.worldX,
      y: runway.runwayExit.worldY,
      stopRadius: TILE_SIZE * 0.35,
      mode: 'airstrip'
    }

    if (reachedWorldPoint(unit, { x: runway.runwayExit.worldX, y: runway.runwayExit.worldY }, TILE_SIZE * 0.5)) {
      unit.f22State = 'landing_roll'
      unit.flightPlan = null
      if (!unit.f22LandingSoundPlayed) {
        playPositionalSound('f22Landing', unit.x, unit.y, 0.55)
        unit.f22LandingSoundPlayed = true
      }
    }

    if (stateAgeMs > F22_APPROACH_TIMEOUT_MS) {
      unit.x = runway.runwayExit.worldX - TILE_SIZE / 2
      unit.y = runway.runwayExit.worldY - TILE_SIZE / 2
      unit.path = []
      unit.moveTarget = null
      unit.flightPlan = null
      unit.f22State = 'landing_roll'
      unit.lastF22StateChangeAt = now
      if (!unit.f22LandingSoundPlayed) {
        playPositionalSound('f22Landing', unit.x, unit.y, 0.55)
        unit.f22LandingSoundPlayed = true
      }
    }
    finishTick()
    return
  }

  if (unit.f22State === 'landing_roll') {
    unit.flightState = 'landing'
    unit.direction = Math.PI
    unit.rotation = Math.PI
    movement.isMoving = true
    movement.targetRotation = Math.PI
    const centerX = getUnitCenter(unit).x
    const rollStartX = Math.max(runway.runwayLiftOff.worldX + 1, runway.runwayExit.worldX)
    const rollEndX = runway.runwayStart.worldX
    const rollSpan = Math.max(1, rollStartX - rollEndX)
    const landingProgress = Math.max(0, Math.min(1, (rollStartX - centerX) / rollSpan))
    const speedMax = Math.max(F22_GROUND_TAKEOFF_SPEED_MAX * 0.9, unit.airCruiseSpeed * 0.7)
    const easedSpeed = speedMax - (speedMax - F22_LANDING_ROLL_SPEED_MIN) * easeInQuad(landingProgress)
    movement.targetVelocity.x = -easedSpeed
    applyLandingCenterlinePush(unit, movement, runway)

    const touchDownX = runway.runwayLiftOff.worldX
    const approachStartX = Math.max(touchDownX + 1, runway.runwayExit.worldX)
    const descendProgress = Math.max(0, Math.min(1, (centerX - touchDownX) / (approachStartX - touchDownX)))
    unit.altitude = unit.maxAltitude * easeOutSine(descendProgress)
    const altitudeRatio = Math.min(1, unit.altitude / unit.maxAltitude)
    unit.shadow = {
      offset: altitudeRatio * TILE_SIZE * 1.8,
      scale: 1 + altitudeRatio * 0.5
    }

    if (centerX <= runway.runwayLiftOff.worldX) {
      unit.altitude = 0
      unit.flightState = 'grounded'
    }

    if (centerX <= runway.runwayStart.worldX && unit.altitude <= 1) {
      unit.altitude = 0
      unit.flightState = 'grounded'
      unit.f22State = 'taxi_to_parking'
      const landingAirstrip = getAirstripForUnit(unit)
      if (landingAirstrip) {
        ensureAirstripOperations(landingAirstrip)
        releaseAirstripRunwayOperation(landingAirstrip, unit.id)
        // Claim a parking slot if one is not already assigned or slot is taken
        if (!Number.isInteger(unit.airstripParkingSlotIndex) ||
            landingAirstrip.f22OccupiedSlotUnitIds?.[unit.airstripParkingSlotIndex]) {
          const newSlot = claimAirstripParkingSlot(landingAirstrip, unit.airstripParkingSlotIndex ?? null)
          if (newSlot >= 0) {
            unit.airstripParkingSlotIndex = newSlot
          }
        }
        // Immediately mark slot as occupied to prevent other landing units from claiming it
        if (Number.isInteger(unit.airstripParkingSlotIndex)) {
          setAirstripSlotOccupant(landingAirstrip, unit.airstripParkingSlotIndex, unit.id)
        }
        const parking = landingAirstrip.f22ParkingSpots?.[unit.airstripParkingSlotIndex]
        if (parking) {
          routeTaxiToPoint(unit, parking)
        }
      }
    }

    if (stateAgeMs > F22_LANDING_ROLL_TIMEOUT_MS) {
      unit.altitude = 0
      unit.flightState = 'grounded'
      unit.f22State = 'taxi_to_parking'
      const landingAirstrip = getAirstripForUnit(unit)
      if (landingAirstrip) {
        releaseAirstripRunwayOperation(landingAirstrip, unit.id)
        forceParkAtAssignedAirstrip(unit, landingAirstrip)
      }
      unit.lastF22StateChangeAt = now
    }
    finishTick()
    return
  }

  if (unit.f22State === 'taxi_to_parking') {
    unit.flightState = 'grounded'
    unit.altitude = 0
    unit.shadow = { offset: 0, scale: 1 }
    if (!unit.path || unit.path.length === 0) {
      const taxiAirstrip = getAirstripForUnit(unit)
      if (taxiAirstrip) {
        ensureAirstripOperations(taxiAirstrip)
        // Claim a slot if not assigned or slot is occupied by another unit
        if (!Number.isInteger(unit.airstripParkingSlotIndex) ||
            (taxiAirstrip.f22OccupiedSlotUnitIds?.[unit.airstripParkingSlotIndex] &&
             taxiAirstrip.f22OccupiedSlotUnitIds[unit.airstripParkingSlotIndex] !== unit.id)) {
          const newSlot = claimAirstripParkingSlot(taxiAirstrip, unit.airstripParkingSlotIndex ?? null)
          if (newSlot >= 0) {
            unit.airstripParkingSlotIndex = newSlot
          }
        }
      }
      if (taxiAirstrip && Number.isInteger(unit.airstripParkingSlotIndex)) {
        const parking = taxiAirstrip.f22ParkingSpots?.[unit.airstripParkingSlotIndex]
        if (parking && !reachedWorldPoint(unit, { x: parking.worldX, y: parking.worldY }, TILE_SIZE * 0.5)) {
          const reachedFallbackTaxiTile = reachedTaxiDestinationTile(unit, unit.f22TaxiDestinationTile)
          if (reachedFallbackTaxiTile) {
            unit.f22State = 'parked'
            unit.helipadLandingRequested = false
            unit.f22PendingTakeoff = false
            unit.flightPlan = null
            unit.f22TaxiDestinationTile = null
            unit.landedHelipadId = getBuildingIdentifier(taxiAirstrip)
            setAirstripSlotOccupant(taxiAirstrip, unit.airstripParkingSlotIndex, unit.id)
            taxiAirstrip.landedUnitId = unit.id
            finishTick()
            return
          }

          const shouldRetryRoute = !unit.lastF22TaxiRouteAttemptAt || now - unit.lastF22TaxiRouteAttemptAt > 400
          if (shouldRetryRoute) {
            routeTaxiToPoint(unit, parking)
            unit.lastF22TaxiRouteAttemptAt = now
          }
          finishTick()
          return
        }
        if (parking && reachedWorldPoint(unit, { x: parking.worldX, y: parking.worldY }, TILE_SIZE * 0.5)) {
          unit.f22State = 'parked'
          unit.helipadLandingRequested = false
          unit.f22PendingTakeoff = false
          unit.flightPlan = null
          unit.f22TaxiDestinationTile = null
          unit.landedHelipadId = getBuildingIdentifier(taxiAirstrip)
          setAirstripSlotOccupant(taxiAirstrip, unit.airstripParkingSlotIndex, unit.id)
          taxiAirstrip.landedUnitId = unit.id
        }
      }
    }

    if (stateAgeMs > F22_TAXI_TO_PARKING_TIMEOUT_MS) {
      const taxiAirstrip = getAirstripForUnit(unit)
      if (taxiAirstrip) {
        forceParkAtAssignedAirstrip(unit, taxiAirstrip)
      }
      unit.lastF22StateChangeAt = now
    }
    finishTick()
    return
  }

  if (unit.f22State === 'airborne') {
    unit.f22LandingSoundPlayed = false
    unit.flightState = 'airborne'
    const outOfAmmo = typeof unit.maxRocketAmmo === 'number' && (unit.rocketAmmo ?? 0) <= 0 && !unit.volleyState
    const hadCombatAssignment = unit.f22AssignedDestination?.mode === 'combat' && Boolean(unit.f22AssignedDestination?.followTargetId)
    const combatTargetDestroyed = hadCombatAssignment && !isFollowTargetAlive(unit)
    const hasLiveCombatTarget = hadCombatAssignment && !combatTargetDestroyed
    const shouldReturnForFuel = !unit.homeCarrierId && shouldReturnToAirstrip(unit)
    const shouldReturnForAmmo = !unit.homeCarrierId && outOfAmmo
    const shouldReturnAfterCombat = !unit.homeCarrierId && combatTargetDestroyed

    if (hasLiveCombatTarget && unit.helipadLandingRequested && !shouldReturnForAmmo && !shouldReturnForFuel) {
      unit.helipadLandingRequested = false
      if (unit.f22State === 'wait_landing_clearance' || unit.f22State === 'approach_runway') {
        if (airstrip) {
          releaseAirstripRunwayOperation(airstrip, unit.id)
        }
        unit.f22State = 'airborne'
      }
    }

    if (!unit.helipadLandingRequested && (shouldReturnForFuel || shouldReturnForAmmo || shouldReturnAfterCombat)) {
      if (shouldReturnForFuel) announceAircraftLowFuel(unit)
      unit.helipadLandingRequested = true
      unit.flightPlan = null
      if (shouldReturnForAmmo || shouldReturnAfterCombat) {
        unit.f22AssignedDestination = null
        unit.target = null
      }
      if (airstrip) {
        enqueueAirstripRunwayOperation(airstrip, unit.id, 'landing')
      }
      unit.f22State = 'wait_landing_clearance'
      finishTick()
      return
    }

    if (!unit.flightPlan && unit.f22AssignedDestination) {
      unit.flightPlan = {
        x: unit.f22AssignedDestination.x,
        y: unit.f22AssignedDestination.y,
        stopRadius: unit.f22AssignedDestination.stopRadius,
        mode: unit.f22AssignedDestination.mode || 'manual',
        destinationTile: unit.f22AssignedDestination.destinationTile || null,
        followTargetId: unit.f22AssignedDestination.followTargetId || null
      }
    }

    if (!unit.helipadLandingRequested && unit.f22AssignedDestination) {
      updateOrbitFlightPlan(unit, now)
    }

    const altitudeRatio = Math.min(1, Math.max(0.1, unit.altitude / unit.maxAltitude))
    unit.altitude = Math.max(unit.maxAltitude * 0.8, unit.altitude)
    unit.shadow = {
      offset: altitudeRatio * TILE_SIZE * 1.8,
      scale: 1 + altitudeRatio * 0.5
    }

    if (!unit.lastF22FlightSoundAt || now - unit.lastF22FlightSoundAt > 4500) {
      playPositionalSound('f22Flight', unit.x, unit.y, 0.25)
      unit.lastF22FlightSoundAt = now
    }
    finishTick()
    return
  }

  if (unit.f22State === 'parked') {
    unit.flightState = 'grounded'
    unit.altitude = 0
    unit.shadow = { offset: 0, scale: 1 }
    unit.f22TakeoffSoundPlayed = false
    movement.targetVelocity.x = 0
    movement.targetVelocity.y = 0
    movement.isMoving = false
    if (airstrip) {
      removeAirstripRunwayQueueEntry(airstrip, unit.id)
    }
  }
  finishTick()
}

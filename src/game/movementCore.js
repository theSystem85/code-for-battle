import { cancelRescueSupport } from './rescueSupport.js'
import { isQuadcopterType } from '../production/aircraftProductionRules.js'
import { isCrewlessOffline, isCrewlessUpgrading } from './crewlessRetrofits.js'
import {
  TILE_SIZE,
  SERVICE_SERVING_RANGE,
  AMMO_TRUCK_RANGE,
  MINE_TRIGGER_RADIUS,
  STREET_SPEED_MULTIPLIER,
  TILE_LENGTH_METERS
} from '../config.js'
import { serviceUnitDistanceTiles } from '../utils/serviceUnitDistance.js'
import { getMineAtTile, detonateMine } from './mineSystem.js'
import { unitCrossesOwnMineSafely } from './ownMineSafety.js'
import { detonateTankerTruck } from './tankerTruckUtils.js'
import { updateUnitOccupancy } from '../units.js'
import { playPositionalSound, playSound, audioContext, getMasterVolume } from '../sound.js'
import { gameState as globalGameState } from '../gameState.js'
import { smoothRotateTowardsAngle } from '../logic.js'
import { noteNavigationCollision } from './ordinaryNavigation.js'
import { applyPassiveContactPenalty, applyWreckContactPenalty } from './passiveContactPenalty.js'
import { MOVEMENT_CONFIG } from './movementConstants.js'
import {
  calculatePositionalAudio,
  consumeUnitGas,
  normalizeAngle,
  isAirborneUnit,
  isGroundUnit,
  ownersAreEnemies
} from './movementHelpers.js'
import { updateApacheFlightState } from './movementApache.js'
import { updateF22FlightState } from './movementF22.js'
import { getF22FlightYawPerTick } from './f22AttackGeometry.js'
import { beginJetEmergencyFuelLanding, isStrikeJet } from './jetFuel.js'
import {
  checkUnitCollision,
  applyWreckCollisionResponse,
  applyStaticObstacleCollisionResponse,
  applyUnitCollisionResponse,
  applyBuildingCollisionResponse,
  trySlideMovement,
  calculateAirCollisionAvoidance,
  calculateCollisionAvoidance,
  resolveNavalShoreOverlap
} from './movementCollision.js'
import { handleStuckUnit } from './movementStuck.js'
import { ownerUnitList } from './unitOwnerIndex.js'
import { addShipWake, getNavalHullSegment } from '../utils/navalUtils.js'
import { riverSpeedMultiplier } from './riverFlow.js'

const MOVEMENT_SOUND_STOP_FADE_SECONDS = 0.08
const TANK_ENGINE_LOOP_VOLUME = 0.2
const ENGINE_AUDIO_UPDATE_MS = 100
const NO_AUTO_ROTATION_TYPES = new Set([
  'tank',
  'tank_v1',
  'tank-v2',
  'tank-v3',
  'lightTank',
  'rocketTank',
  'howitzer',
  'apache',
  'f35'
])
const NAVAL_CRUISE_LOOP_VOLUME = 0.22

const SMALL_SHIP_CRUISE_TYPES = new Set([
  'destroyer',
  'supplyShip',
  'vehicleFerry',
  'navalMineLayer',
  'aircraftCarrier'
])

function navalCruiseLoopEvent(unit) {
  if (unit?.type === 'battleship') return 'battleshipCruise'
  if (unit?.type === 'hovercraft') return 'hovercraftMoving'
  if (SMALL_SHIP_CRUISE_TYPES.has(unit?.type)) return 'smallShipCruise'
  return null
}

function stopLoopedMovementSound(soundHandle, fadeSeconds = MOVEMENT_SOUND_STOP_FADE_SECONDS) {
  if (!soundHandle || !audioContext) return

  const { source, gainNode } = soundHandle
  const stopAt = audioContext.currentTime + Math.max(0, fadeSeconds)

  if (gainNode) {
    gainNode.gain.cancelScheduledValues(audioContext.currentTime)
    gainNode.gain.setValueAtTime(gainNode.gain.value, audioContext.currentTime)
    gainNode.gain.linearRampToValueAtTime(0, stopAt)
  }

  if (source) {
    try {
      source.stop(stopAt)
    } catch (e) {
      console.error('Error stopping movement loop sound:', e)
    }
  }
}

function getWaypointReachDistance(unit, targetX, targetY, centerDistance, isFinalWaypoint) {
  if (unit.type !== 'aircraftCarrier' || !isFinalWaypoint || unit.navalReverse) return centerDistance
  const bow = getNavalHullSegment(unit)
  const targetCenterX = targetX + TILE_SIZE / 2
  const targetCenterY = targetY + TILE_SIZE / 2
  // A close command can already lie behind the bow. Accept the forward
  // centerline too, so the carrier does not pass the target and circle back
  // forever trying to place its bow on a point underneath its own hull.
  const forwardX = bow.endX - bow.centerX
  const forwardY = bow.endY - bow.centerY
  const lengthSquared = forwardX * forwardX + forwardY * forwardY
  const projection = lengthSquared > 0
    ? Math.max(0, Math.min(1, (
      (targetCenterX - bow.centerX) * forwardX +
      (targetCenterY - bow.centerY) * forwardY
    ) / lengthSquared))
    : 0
  return Math.hypot(
    bow.centerX + forwardX * projection - targetCenterX,
    bow.centerY + forwardY * projection - targetCenterY
  )
}

function settleCarrierAtBowTarget(unit, movement) {
  unit.path = []
  unit.moveTarget = null
  movement.velocity.x = 0
  movement.velocity.y = 0
  movement.targetVelocity.x = 0
  movement.targetVelocity.y = 0
  movement.currentSpeed = 0
  movement.isMoving = false
  movement.rotation = unit.direction || movement.rotation || 0
  movement.targetRotation = movement.rotation
  unit.rotation = movement.rotation
  unit.navalAngularVelocity = 0
  unit.remoteNavalAngularVelocity = 0
  unit.transportAngularVelocity = 0
  unit.isRotating = false
}

function shouldPlayTankEngineSound(unit, movement) {
  if (!unit || !movement) return false
  if (unit.health <= 0 || unit.destroyed) return false
  return movement.currentSpeed > MOVEMENT_CONFIG.MIN_SPEED
}

function shouldPlayNavalCruiseSound(unit, movement) {
  if (!navalCruiseLoopEvent(unit) || !movement) return false
  if (unit.health <= 0 || unit.destroyed) return false
  return movement.currentSpeed > MOVEMENT_CONFIG.MIN_SPEED
}

function beginLoopedMovementSound(unit, eventName, volume, stillPlaying) {
  if (!unit || unit.engineSound || unit.engineSoundLoading) return

  unit.engineSoundLoading = true
  const requestId = (unit.engineSoundRequestId || 0) + 1
  unit.engineSoundRequestId = requestId

  Promise.resolve(playPositionalSound(eventName, unit.x, unit.y, volume, 0, false, { playLoop: true }))
    .then(handle => {
      unit.engineSoundLoading = false
      if (!handle) return

      const requestStillValid = unit.engineSoundRequestId === requestId
      if (!requestStillValid || !stillPlaying(unit, unit.movement) || unit.engineSound) {
        stopLoopedMovementSound(handle)
        return
      }

      const { pan, volumeFactor } = calculatePositionalAudio(unit.x, unit.y)
      const targetGain = volume * volumeFactor * getMasterVolume()
      if (handle.gainNode && audioContext) {
        handle.gainNode.gain.setValueAtTime(0, audioContext.currentTime)
        handle.gainNode.gain.linearRampToValueAtTime(targetGain, audioContext.currentTime + 0.08)
      }
      if (handle.panner) handle.panner.pan.value = pan
      handle.baseVolume = volume
      unit.engineSound = handle
    })
    .catch(error => {
      unit.engineSoundLoading = false
      console.error(`Error playing ${eventName} loop:`, error)
    })
}

function beginTankEngineLoop(unit) {
  beginLoopedMovementSound(unit, 'tankDriveLoop', TANK_ENGINE_LOOP_VOLUME, shouldPlayTankEngineSound)
}

function beginNavalCruiseLoop(unit) {
  const eventName = navalCruiseLoopEvent(unit)
  if (!eventName) return
  beginLoopedMovementSound(unit, eventName, NAVAL_CRUISE_LOOP_VOLUME, shouldPlayNavalCruiseSound)
}

function stopTankEngineLoop(unit) {
  if (!unit) return

  unit.engineSoundRequestId = (unit.engineSoundRequestId || 0) + 1
  unit.engineSoundLoading = false

  if (unit.engineSound) {
    stopLoopedMovementSound(unit.engineSound)
    unit.engineSound = null
  }
}

export function checkMineDetonation(unit, tileX, tileY, units, buildings) {
  if (!unit) return
  const mine = getMineAtTile(tileX, tileY)
  if (!mine || !mine.active || !isUnitCenterInsideMineCircle(unit, tileX, tileY)) {
    return
  }
  // A layer or sweeper drives over mines its own faction placed.
  // Sweeping still detonates enemy and unowned mines.
  if (unitCrossesOwnMineSafely(unit, mine)) return
  if (unit.type === 'mineSweeper' && unit.sweeping) {
    detonateMine(mine, units, buildings)
    return
  }
  detonateMine(mine, units, buildings)
}

export function isUnitCenterInsideMineCircle(unit, tileX, tileY) {
  if (!unit || typeof tileX !== 'number' || typeof tileY !== 'number') return false
  const offset = TILE_SIZE / 2
  const unitCenterX = unit.x + offset
  const unitCenterY = unit.y + offset
  const tileCenterX = tileX * TILE_SIZE + offset
  const tileCenterY = tileY * TILE_SIZE + offset
  const dx = unitCenterX - tileCenterX
  const dy = unitCenterY - tileCenterY
  const radiusSq = MINE_TRIGGER_RADIUS * MINE_TRIGGER_RADIUS
  return dx * dx + dy * dy <= radiusSq
}

export function hasFriendlyUnitOnTile(unit, tileX, tileY, units = [], collisionIndex = null) {
  if (!unit || !Number.isInteger(tileX) || !Number.isInteger(tileY) || !Array.isArray(units)) {
    return false
  }

  if (collisionIndex) {
    const candidates = collisionIndex.nearby((tileX + 0.5) * TILE_SIZE, (tileY + 0.5) * TILE_SIZE, TILE_SIZE / 2)
    return hasFriendlyCenterOnTile(unit, tileX, tileY, candidates)
  }
  const friendlies = ownerUnitList(unit.owner)
  if (hasFriendlyCenterOnTile(unit, tileX, tileY, friendlies || units)) return true
  const alias = unit.owner === 'player' ? 'player1' : unit.owner === 'player1' ? 'player' : null
  const aliasFriendlies = friendlies && alias ? ownerUnitList(alias) : null
  return Boolean(aliasFriendlies && hasFriendlyCenterOnTile(unit, tileX, tileY, aliasFriendlies))
}

function hasFriendlyCenterOnTile(unit, tileX, tileY, candidates) {
  for (const other of candidates) {
    if (!other || other.id === unit.id || other.health <= 0) continue
    if (Math.floor((other.x + TILE_SIZE / 2) / TILE_SIZE) !== tileX ||
        Math.floor((other.y + TILE_SIZE / 2) / TILE_SIZE) !== tileY) continue
    if (isGroundUnit(other) && !ownersAreEnemies(unit.owner, other.owner)) return true
  }
  return false
}

export function initializeUnitMovement(unit) {
  if (!unit.movement) {
    unit.movement = {
      velocity: { x: 0, y: 0 },
      targetVelocity: { x: 0, y: 0 },
      rotation: unit.rotation || 0,
      targetRotation: unit.rotation || 0,
      isMoving: false,
      currentSpeed: 0
    }
  }
}

// Blocked units may stay here for thousands of ticks. Preserve their zeroed
// vectors and empty path instead of allocating three replacements every tick.
function clearBlockedMovement(unit) {
  if (!Array.isArray(unit.path) || unit.path.length > 0) unit.path = []
  unit.moveTarget = null
  const movement = unit.movement
  if (!movement.velocity) movement.velocity = { x: 0, y: 0 }
  if (!movement.targetVelocity) movement.targetVelocity = { x: 0, y: 0 }
  movement.velocity.x = 0
  movement.velocity.y = 0
  movement.targetVelocity.x = 0
  movement.targetVelocity.y = 0
  movement.isMoving = false
  movement.currentSpeed = 0
}

export function updateUnitPosition(unit, mapGrid, occupancyMap, now, units = [], gameState = globalGameState, factories = null, collisionIndex = null, combatWaypoint = null) {
  initializeUnitMovement(unit)
  if (isCrewlessOffline(unit) || isCrewlessUpgrading(unit)) {
    clearBlockedMovement(unit)
    return
  }

  // Runs once per unit per simulation tick: direct references, no entity scans.
  const serviceTarget = unit.type === 'ambulance' ? unit.healingTarget
    : unit.type === 'tankerTruck' ? unit.refuelTarget
      : unit.type === 'recoveryTank' ? (unit.repairTargetUnit || unit.repairTarget)
        : unit.type === 'ammunitionTruck' ? unit.ammoResupplyTarget : null
  const serviceRange = unit.type === 'ammunitionTruck' ? AMMO_TRUCK_RANGE : SERVICE_SERVING_RANGE
  const serviceWaypoint = serviceTarget && unit.path?.[unit.path.length - 1]
  // A later move order can leave an old service reference behind. Only stop
  // an approach ending beside that target, or an already idle provider.
  const hasServiceDestination = !unit.moveTarget || (serviceWaypoint &&
    Math.abs(serviceWaypoint.x - serviceTarget.tileX) <= 1 &&
    Math.abs(serviceWaypoint.y - serviceTarget.tileY) <= 1)
  const approachingServiceTarget = serviceTarget && Number.isFinite(serviceTarget.tileX) &&
    hasServiceDestination && !(serviceTarget.movement && serviceTarget.movement.isMoving)
  const serviceDistance = approachingServiceTarget ? serviceUnitDistanceTiles(unit, serviceTarget) * TILE_SIZE : Infinity
  if (approachingServiceTarget && serviceDistance <= serviceRange * TILE_SIZE) {
    clearBlockedMovement(unit)
    stopTankEngineLoop(unit)
    return
  }

  const isAirborne = isAirborneUnit(unit)
  const hasRestorationOverride = Boolean(unit.restorationMoveOverride)

  if (!hasRestorationOverride && typeof unit.gas === 'number' && unit.gas <= 0) {
    if (!unit.outOfGasPlayed) {
      playSound('outOfGas')
      unit.outOfGasPlayed = true
    }
    const canEmergencyLand = isStrikeJet(unit) && unit.flightState !== 'grounded'
    if (canEmergencyLand) {
      beginJetEmergencyFuelLanding(unit, now)
    } else {
      clearBlockedMovement(unit)
      if (unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35') {
        unit.flightPlan = null
        unit.autoHoldAltitude = false
        // An Apache already committed to a pad must keep that request, or an
        // empty tank never settles and the pad never refills it.
        const keepHelipadLanding = unit.type === 'apache' &&
          unit.helipadLandingRequested &&
          unit.helipadTargetId
        if (!keepHelipadLanding) {
          unit.helipadLandingRequested = false
        }
        if (unit.flightState !== 'grounded') {
          unit.manualFlightState = 'land'
        }
      }
      return
    }
  } else if (unit.gas > 0 && unit.needsEmergencyFuel) {
    unit.needsEmergencyFuel = false
    unit.emergencyFuelRequestTime = null
  }

  if (unit.type === 'harvester') {
    if (unit.harvesting) {
      clearBlockedMovement(unit)
      return
    }

    if (unit.unloadingAtRefinery) {
      clearBlockedMovement(unit)
      return
    }
  }

  if (!hasRestorationOverride && unit.crew && typeof unit.crew === 'object' && !unit.crew.driver && unit.type !== 'ambulance') {
    clearBlockedMovement(unit)
    return
  }

  if (unit.repairingAtWorkshop) {
    clearBlockedMovement(unit)
    return
  }

  const movement = unit.movement
  const speedModifier = unit.speedModifier || 1
  const tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const tileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  const tile = mapGrid[tileY] && mapGrid[tileY][tileX]
  const onStreet = tile && (tile.type === 'street' || tile.airstripStreet)
  const onOre = Boolean(tile && tile.ore)
  const isGroundMover = !isAirborne

  let terrainMultiplier = onStreet && (!unit.isNaval || unit.type === 'hovercraft') ? STREET_SPEED_MULTIPLIER : 1
  if (unit.type === 'ambulance' && onStreet) {
    const ambulanceProps = unit.ambulanceProps || { streetSpeedMultiplier: 6.0 }
    terrainMultiplier = ambulanceProps.streetSpeedMultiplier || 6.0
  } else if (unit.type === 'rocketTank' && onStreet) {
    terrainMultiplier = STREET_SPEED_MULTIPLIER * 1.3
  }

  if (isGroundMover && onOre && unit.type !== 'harvester') {
    terrainMultiplier *= 0.7
  }

  const effectiveMaxSpeed = MOVEMENT_CONFIG.MAX_SPEED * speedModifier * terrainMultiplier

  if (unit.type === 'f22Raptor') {
    updateF22FlightState(unit, movement, now)
  }

  const isApacheFlightUnit = unit.type === 'apache' || unit.type === 'f35'
  const isF22AirborneState = unit.type === 'f22Raptor' && unit.flightState !== 'grounded'
  const isAirFlightUnit = isApacheFlightUnit || isF22AirborneState
  const isF22RunwayControlled = unit.type === 'f22Raptor' && (
    unit.f22State === 'takeoff_roll' ||
    unit.f22State === 'liftoff' ||
    unit.f22State === 'landing_roll'
  )
  const isF22CrashControlled = unit.type === 'f22Raptor' && unit.f22State === 'crashing'
  let activeFlightPlan = null
  let hadFlightPlanAtStart = false
  if (isAirFlightUnit) {
    if (unit.remoteControlActive) {
      unit.flightPlan = null
    } else {
      activeFlightPlan = unit.flightPlan
      hadFlightPlanAtStart = Boolean(activeFlightPlan)
    }

    if (activeFlightPlan) {
      const unitCenterX = unit.x + TILE_SIZE / 2
      const unitCenterY = unit.y + TILE_SIZE / 2
      const dx = activeFlightPlan.x - unitCenterX
      const dy = activeFlightPlan.y - unitCenterY
      const distance = Math.hypot(dx, dy)
      const stopRadius = Math.max(6, activeFlightPlan.stopRadius || TILE_SIZE * 0.4)

      if (distance <= stopRadius) {
        unit.flightPlan = null
        activeFlightPlan = null
        movement.targetVelocity.x = 0
        movement.targetVelocity.y = 0
        movement.isMoving = false
        movement.targetRotation = movement.rotation
        unit.hovering = unit.flightState === 'airborne'
        if (!unit.helipadLandingRequested) {
          unit.autoHoldAltitude = true
        }
      } else {
        const orbitSpeedMultiplier = unit.type === 'f22Raptor'
          ? (unit.f22OrbitSpeedMultiplier || 1)
          : 1
        const airSpeed = (unit.airCruiseSpeed || unit.speed || MOVEMENT_CONFIG.MAX_SPEED) * (unit.speedModifier || 1) * orbitSpeedMultiplier
        const dirX = dx / distance
        const dirY = dy / distance
        const desiredRotation = normalizeAngle(Math.atan2(dirY, dirX))
        const apacheRotationSpeed = unit.type === 'f22Raptor'
          ? getF22FlightYawPerTick(unit)
          : (unit.rotationSpeed || 0.18)
        const currentRotation = unit.direction || movement.rotation || 0
        const smoothedRotation = smoothRotateTowardsAngle(currentRotation, desiredRotation, apacheRotationSpeed)
        movement.targetRotation = smoothedRotation

        if (unit.type === 'f22Raptor') {
          const angleToTarget = Math.abs(normalizeAngle(desiredRotation - smoothedRotation))
          const forwardThrottle = Math.max(0.22, Math.cos(angleToTarget))
          movement.targetVelocity.x = Math.cos(smoothedRotation) * airSpeed * forwardThrottle
          movement.targetVelocity.y = Math.sin(smoothedRotation) * airSpeed * forwardThrottle
        } else if (activeFlightPlan.mode === 'helipad' || activeFlightPlan.mode === 'airstrip' || activeFlightPlan.mode === 'groundLand') {
          const angleToTarget = Math.abs(normalizeAngle(desiredRotation - smoothedRotation))
          const forwardThrottle = Math.max(0, Math.cos(angleToTarget))
          const minThrottle = angleToTarget < Math.PI * 0.35 ? 0.2 : 0
          const throttle = Math.max(minThrottle, forwardThrottle)
          movement.targetVelocity.x = Math.cos(smoothedRotation) * airSpeed * throttle
          movement.targetVelocity.y = Math.sin(smoothedRotation) * airSpeed * throttle
        } else {
          movement.targetVelocity.x = dirX * airSpeed
          movement.targetVelocity.y = dirY * airSpeed
        }

        movement.isMoving = true
        movement.rotation = smoothedRotation
        unit.direction = smoothedRotation
        unit.rotation = smoothedRotation
        unit.hovering = false
      }
      unit.path = []
    } else if (!unit.remoteControlActive && !isF22RunwayControlled && !isF22CrashControlled) {
      movement.targetVelocity.x = 0
      movement.targetVelocity.y = 0
      movement.targetRotation = movement.rotation
      if (movement.isMoving) {
        movement.isMoving = false
      }
      if (unit.type === 'f22Raptor') {
        unit.f22OrbitSpeedMultiplier = 1
      }
      if (movement.currentSpeed < MOVEMENT_CONFIG.MIN_SPEED) {
        unit.hovering = unit.flightState === 'airborne'
      }
    }
  }

  const skipPathHandlingForAirFlight =
    (isAirFlightUnit && !unit.remoteControlActive && hadFlightPlanAtStart) ||
    isF22RunwayControlled ||
    isF22CrashControlled
  if (combatWaypoint) {
    const dx = combatWaypoint.x - unit.x
    const dy = combatWaypoint.y - unit.y
    const distance = Math.hypot(dx, dy)
    movement.targetVelocity.x = dx / distance * effectiveMaxSpeed
    movement.targetVelocity.y = dy / distance * effectiveMaxSpeed
    movement.targetRotation = Math.atan2(dy, dx)
    movement.isMoving = true
  } else if (!skipPathHandlingForAirFlight && unit.path && unit.path.length > 0) {
    const nextTile = unit.path[0]
    const targetX = nextTile.x * TILE_SIZE
    const targetY = nextTile.y * TILE_SIZE

    const dx = targetX - unit.x
    const dy = targetY - unit.y
    const distance = Math.hypot(dx, dy)
    const isFinalWaypoint = unit.path.length === 1
    const reachDistance = getWaypointReachDistance(
      unit,
      targetX,
      targetY,
      distance,
      isFinalWaypoint
    )

    const baseReachDistance = TILE_SIZE / 3
    let waypointReachDistance = baseReachDistance

    if (distance >= baseReachDistance && hasFriendlyUnitOnTile(unit, nextTile.x, nextTile.y, units, collisionIndex)) {
      const friendlyAllowance = Math.min(TILE_SIZE * 0.95, MOVEMENT_CONFIG.MIN_UNIT_DISTANCE * 1.25)
      waypointReachDistance = Math.max(baseReachDistance, friendlyAllowance)
    }

    // Ordinary service paths must not consume their final waypoint while the
    // service system still sees an out-of-range stationary recipient.
    const stillApproachingOrdinaryService = isFinalWaypoint && approachingServiceTarget &&
      (unit.type === 'ambulance' || unit.type === 'tankerTruck' || unit.type === 'recoveryTank') &&
      serviceDistance > serviceRange * TILE_SIZE && distance > 0.001 &&
      serviceUnitDistanceTiles({ x: targetX, y: targetY }, serviceTarget) <= serviceRange
    if (reachDistance < waypointReachDistance && !stillApproachingOrdinaryService) {
      unit.path.shift()
      if (unit.isDodging && unit.localAvoidanceRemainingSteps > 0) {
        unit.localAvoidanceRemainingSteps = Math.max(0, unit.localAvoidanceRemainingSteps - 1)
        if (unit.localAvoidanceRemainingSteps === 0) {
          unit.isDodging = false
          unit.dodgeEndTime = null
        }
      }

      const humanPlayer = gameState.humanPlayer || 'player1'
      const isPlayerUnit = unit.owner === humanPlayer || (humanPlayer === 'player1' && unit.owner === 'player')
      const isUsingPathPlanning = unit.commandQueue && unit.commandQueue.length > 0
      if (isPlayerUnit && unit.path.length > 0 && isUsingPathPlanning) {
        playPositionalSound('movingAlongThePath', unit.x, unit.y, 0.6, 2)
      }

      unit.tileX = nextTile.x
      unit.tileY = nextTile.y

      checkMineDetonation(unit, nextTile.x, nextTile.y, units, gameState?.buildings || [])

      if (unit.path.length === 0) {
        if (unit.type === 'aircraftCarrier') {
          settleCarrierAtBowTarget(unit, movement)
        } else {
          movement.targetVelocity.x = 0
          movement.targetVelocity.y = 0
          movement.isMoving = false
        }
      }
    } else {
      const dirX = dx / distance
      const dirY = dy / distance

      if (unit.isRetreating) {
        const currentDirection = unit.direction || 0

        if (unit.retreatForceBackward) {
          // Follow each path segment in reverse, including turns around obstacles.
          const reverseDirection = Math.atan2(dy, dx) + Math.PI
          const aligned = Math.abs(normalizeAngle(reverseDirection - currentDirection)) < 0.25
          movement.targetRotation = reverseDirection
          movement.targetVelocity.x = aligned ? dirX * effectiveMaxSpeed : 0
          movement.targetVelocity.y = aligned ? dirY * effectiveMaxSpeed : 0
          movement.isMoving = aligned
        } else if (unit.isMovingBackwards) {
          const forwardX = Math.cos(currentDirection)
          const forwardY = Math.sin(currentDirection)

          const dotProduct = (dirX * forwardX) + (dirY * forwardY)

          if (dotProduct > 0) {
            movement.targetVelocity.x = forwardX * effectiveMaxSpeed
            movement.targetVelocity.y = forwardY * effectiveMaxSpeed
          } else {
            movement.targetVelocity.x = -forwardX * effectiveMaxSpeed
            movement.targetVelocity.y = -forwardY * effectiveMaxSpeed
          }

          movement.isMoving = true
          movement.targetRotation = currentDirection
        } else {
          const targetDirection = unit.retreatTargetDirection || Math.atan2(dy, dx)
          const rotationDiff = Math.abs(normalizeAngle(targetDirection - currentDirection))

          if (rotationDiff < 0.1) {
            const forwardX = Math.cos(currentDirection)
            const forwardY = Math.sin(currentDirection)

            movement.targetVelocity.x = forwardX * effectiveMaxSpeed
            movement.targetVelocity.y = forwardY * effectiveMaxSpeed
            movement.isMoving = true
          } else {
            movement.targetVelocity.x = 0
            movement.targetVelocity.y = 0
            movement.isMoving = false
          }

          movement.targetRotation = targetDirection
        }
      } else {
        const finalNavalApproachScale = unit.isNaval && unit.path.length === 1
          ? Math.max(0.12, Math.min(1, reachDistance / (TILE_SIZE * 2.5)))
          : 1
        movement.targetVelocity.x = dirX * effectiveMaxSpeed * finalNavalApproachScale
        movement.targetVelocity.y = dirY * effectiveMaxSpeed * finalNavalApproachScale
        movement.isMoving = true

        movement.targetRotation = Math.atan2(dy, dx) + (unit.navalReverse ? Math.PI : 0)
      }
    }
  } else if (!skipPathHandlingForAirFlight) {
    if (!unit.remoteControlActive) {
      movement.targetVelocity.x = 0
      movement.targetVelocity.y = 0
      movement.isMoving = false
    }
  }

  const isF22Airborne = unit.type === 'f22Raptor' && unit.flightState !== 'grounded'
  if (!NO_AUTO_ROTATION_TYPES.has(unit.type) && !isF22Airborne) {
    updateUnitRotation(unit)
    if (unit.isNaval) {
      resolveNavalShoreOverlap(unit, mapGrid)
    }
  }

  let canAccelerate = true
  let shouldDecelerate = false

  if (unit.type === 'tank' || unit.type === 'tank_v1' || unit.type === 'tank-v2' || unit.type === 'tank-v3' || unit.type === 'lightTank' || unit.type === 'rocketTank' || unit.type === 'howitzer') {
    if (unit.isRetreating) {
      canAccelerate = unit.canAccelerate !== false
      shouldDecelerate = !canAccelerate
    } else {
      canAccelerate = unit.canAccelerate !== false
      shouldDecelerate = !canAccelerate && movement.isMoving
    }
  } else if (unit.type !== 'apache' && unit.type !== 'f35' && !(unit.type === 'f22Raptor' && unit.flightState !== 'grounded')) {
    const currentBodyRotation = unit.isNaval ? (unit.direction || 0) : movement.rotation
    const rotationDiff = Math.abs(normalizeAngle(movement.targetRotation - currentBodyRotation))
    canAccelerate = rotationDiff < Math.PI / 12
    shouldDecelerate = !canAccelerate && movement.isMoving
  }

  let avoidanceForce = { x: 0, y: 0 }
  if (movement.isMoving && canAccelerate) {
    // F22s never participate in collision avoidance (airborne or grounded taxi)
    if (unit.type === 'f22Raptor') {
      avoidanceForce = { x: 0, y: 0 }
    } else {
      avoidanceForce = isAirborne
        ? calculateAirCollisionAvoidance(unit, collisionIndex?.aircraft || units)
        : calculateCollisionAvoidance(unit, units, mapGrid, occupancyMap)
    }
  }

  let accelRate
  if (shouldDecelerate || !movement.isMoving) {
    accelRate = unit.isNaval ? MOVEMENT_CONFIG.DECELERATION * 0.32 : MOVEMENT_CONFIG.DECELERATION
  } else if (canAccelerate && movement.isMoving) {
    if (unit.type === 'ambulance') {
      accelRate = MOVEMENT_CONFIG.ACCELERATION * 0.25
    } else {
      accelRate = unit.isNaval ? MOVEMENT_CONFIG.ACCELERATION * 0.24 : MOVEMENT_CONFIG.ACCELERATION
      if (unit.accelerationMultiplier) {
        accelRate *= unit.accelerationMultiplier
      }
    }
  } else {
    accelRate = MOVEMENT_CONFIG.DECELERATION
  }

  let targetVelX, targetVelY

  if (shouldDecelerate) {
    targetVelX = 0
    targetVelY = 0
  } else {
    targetVelX = movement.targetVelocity.x + avoidanceForce.x
    targetVelY = movement.targetVelocity.y + avoidanceForce.y
    if (unit.isNaval && unit.type !== 'hovercraft') {
      const current = riverSpeedMultiplier(mapGrid, tileX, tileY, targetVelX, targetVelY)
      targetVelX *= current
      targetVelY *= current
    }
  }

  movement.velocity.x += (targetVelX - movement.velocity.x) * accelRate
  movement.velocity.y += (targetVelY - movement.velocity.y) * accelRate

  const currentSpeed = Math.hypot(movement.velocity.x, movement.velocity.y)
  if (currentSpeed < MOVEMENT_CONFIG.MIN_SPEED && !movement.isMoving) {
    movement.velocity.x = 0
    movement.velocity.y = 0
    movement.currentSpeed = 0
  } else {
    movement.currentSpeed = currentSpeed
  }

  const prevX = unit.x
  const prevY = unit.y
  const prevTileX = Math.floor((prevX + TILE_SIZE / 2) / TILE_SIZE)
  const prevTileY = Math.floor((prevY + TILE_SIZE / 2) / TILE_SIZE)

  // Bound even a fast ambulance's last step before collision/yield processing.
  // A subpixel margin lets diagonal approaches enter serving range despite rounding.
  const serviceStep = serviceDistance - serviceRange * TILE_SIZE + 0.001
  if (approachingServiceTarget && currentSpeed > serviceStep && currentSpeed > 0) {
    const scale = Math.max(0, serviceStep) / currentSpeed
    movement.velocity.x *= scale
    movement.velocity.y *= scale
    movement.currentSpeed = Math.hypot(movement.velocity.x, movement.velocity.y)
  }

  unit.x += movement.velocity.x
  unit.y += movement.velocity.y

  const attemptedX = unit.x
  const attemptedY = unit.y

  if (typeof unit.gas === 'number') {
    const distTiles = Math.hypot(unit.x - prevX, unit.y - prevY) / TILE_SIZE
    const distMeters = distTiles * TILE_LENGTH_METERS
    let fuelMultiplier = 1
    if (unit.type === 'f22Raptor') {
      fuelMultiplier *= 3
      if (
        unit.f22State === 'wait_takeoff_clearance' ||
        unit.f22State === 'taxi_to_runway_start' ||
        unit.f22State === 'takeoff_roll' ||
        unit.f22State === 'liftoff'
      ) {
        fuelMultiplier *= 2
      }
    }
    const usage = (unit.gasConsumption || 0) * distMeters / 100000 * fuelMultiplier
    consumeUnitGas(unit, usage)
  }

  if (
    unit.type === 'tankerTruck' &&
    unit.kamikazeMode &&
    unit.kamikazeTargetType === 'building' &&
    unit.kamikazeTargetPoint
  ) {
    const tankerCenterX = unit.x + TILE_SIZE / 2
    const tankerCenterY = unit.y + TILE_SIZE / 2
    const distanceToTarget = Math.hypot(
      unit.kamikazeTargetPoint.x - tankerCenterX,
      unit.kamikazeTargetPoint.y - tankerCenterY
    )

    if (distanceToTarget <= TILE_SIZE * 0.75) {
      const detonated = detonateTankerTruck(unit, units, factories || [], gameState)
      if (detonated) {
        movement.velocity.x = 0
        movement.velocity.y = 0
        if (movement.targetVelocity) {
          movement.targetVelocity.x = 0
          movement.targetVelocity.y = 0
        }
        movement.currentSpeed = 0
        return
      }
    }
  }

  const wrecks = Array.isArray(gameState?.unitWrecks) ? gameState.unitWrecks : []

  const collisionResult = checkUnitCollision(unit, mapGrid, occupancyMap, units, wrecks, collisionIndex)

  if (collisionResult.collided) {
    unit.x = prevX
    unit.y = prevY

    if (collisionResult.type === 'wreck') {
      applyWreckCollisionResponse(unit, movement, collisionResult)
      applyWreckContactPenalty(unit, collisionResult.wreck, now, attemptedX !== prevX || attemptedY !== prevY)
    } else if (collisionResult.type === 'unit') {
      const detonated = applyUnitCollisionResponse(
        unit,
        movement,
        collisionResult,
        units,
        factories || [],
        gameState,
        mapGrid,
        occupancyMap,
        wrecks,
        collisionIndex
      )
      if (detonated) {
        movement.velocity.x = 0
        movement.velocity.y = 0
        if (movement.targetVelocity) {
          movement.targetVelocity.x = 0
          movement.targetVelocity.y = 0
        }
        movement.currentSpeed = 0
      } else {
        applyPassiveContactPenalty(unit, collisionResult.other, gameState, now,
          !collisionResult.data?.airCollision && (attemptedX !== prevX || attemptedY !== prevY))
      }
    } else if (collisionResult.type === 'building') {
      const detonated = applyBuildingCollisionResponse(unit, movement, collisionResult, units, factories || [], gameState)
      if (detonated) {
        movement.velocity.x = 0
        movement.velocity.y = 0
        if (movement.targetVelocity) {
          movement.targetVelocity.x = 0
          movement.targetVelocity.y = 0
        }
        movement.currentSpeed = 0
      } else {
        applyStaticObstacleCollisionResponse(
          unit,
          movement,
          collisionResult,
          attemptedX,
          attemptedY,
          mapGrid,
          occupancyMap,
          units,
          wrecks,
          collisionIndex
        )
      }
    } else if (collisionResult.type === 'terrain' || collisionResult.type === 'bounds') {
      applyStaticObstacleCollisionResponse(
        unit,
        movement,
        collisionResult,
        attemptedX,
        attemptedY,
        mapGrid,
        occupancyMap,
        units,
        wrecks,
        collisionIndex
      )
    } else {
      trySlideMovement(unit, movement, mapGrid, occupancyMap, units, wrecks, collisionIndex)
    }
  }

  noteNavigationCollision(unit, collisionResult.collided, prevX, prevY, attemptedX, attemptedY, now, collisionResult.type)

  addShipWake(unit, gameState, now)

  unit.tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  unit.tileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)

  unit.tileX = Math.max(0, Math.min(unit.tileX, mapGrid[0].length - 1))
  unit.tileY = Math.max(0, Math.min(unit.tileY, mapGrid.length - 1))
  unit.x = Math.max(0, Math.min(unit.x, (mapGrid[0].length - 1) * TILE_SIZE))
  unit.y = Math.max(0, Math.min(unit.y, (mapGrid.length - 1) * TILE_SIZE))

  // Tile entry happens before the center reaches the smaller mine trigger circle.
  // Keep checking within the tile, including after a mine arms under a unit.
  if (isGroundUnit(unit)) {
    const buildings = gameState?.buildings || []
    checkMineDetonation(unit, unit.tileX, unit.tileY, units, buildings)
  }

  if (unit.type === 'apache' || unit.type === 'f35') {
    updateApacheFlightState(unit, movement, occupancyMap, now)
  }

  const currentTileX = unit.tileX
  const currentTileY = unit.tileY

  if ((prevTileX !== currentTileX || prevTileY !== currentTileY) && occupancyMap) {
    updateUnitOccupancy(unit, prevTileX, prevTileY, occupancyMap)
  }

  if (unit.restorationMoveOverride) {
    const target = unit.restorationMoveTarget || unit.moveTarget
    const noPathRemaining = !unit.path || unit.path.length === 0
    let reachedTarget = false

    if (!target) {
      reachedTarget = noPathRemaining
    } else {
      const targetCenterX = (target.x + 0.5) * TILE_SIZE
      const targetCenterY = (target.y + 0.5) * TILE_SIZE
      const distanceToTarget = Math.hypot((unit.x + TILE_SIZE / 2) - targetCenterX, (unit.y + TILE_SIZE / 2) - targetCenterY)
      const tileDistance = Math.max(Math.abs(currentTileX - target.x), Math.abs(currentTileY - target.y))
      reachedTarget = noPathRemaining && (tileDistance === 0 || distanceToTarget <= TILE_SIZE / 2)
    }

    if (reachedTarget) {
      unit.restorationMoveOverride = false
      unit.restorationMoveTarget = null
      unit.restorationProtectedFromRecovery = false
      if (target && unit.moveTarget && unit.moveTarget.x === target.x && unit.moveTarget.y === target.y) {
        unit.moveTarget = null
      }
      unit.path = []
      unit.movement.velocity = { x: 0, y: 0 }
      unit.movement.targetVelocity = { x: 0, y: 0 }
      unit.movement.isMoving = false
      unit.movement.currentSpeed = 0
    }
  } else if (unit.restorationProtectedFromRecovery) {
    unit.restorationProtectedFromRecovery = false
  }

  if (!combatWaypoint) handleStuckUnit(unit, mapGrid, occupancyMap, units, gameState, factories)

  if (unit.returningFromWorkshop && (!unit.path || unit.path.length === 0) && !unit.moveTarget) {
    unit.returningFromWorkshop = false
    unit.returnTile = null
  }

  const isTank = unit.type && unit.type.includes('tank')
  if (isTank) {
    const shouldPlayEngineLoop = shouldPlayTankEngineSound(unit, movement)
    if (shouldPlayEngineLoop) {
      if (!unit.engineSound) {
        beginTankEngineLoop(unit)
      } else if (!unit.nextEngineAudioAt || now >= unit.nextEngineAudioAt) {
        unit.nextEngineAudioAt = now + ENGINE_AUDIO_UPDATE_MS
        const { pan, volumeFactor } = calculatePositionalAudio(unit.x, unit.y)
        const targetGain = TANK_ENGINE_LOOP_VOLUME * volumeFactor * getMasterVolume()
        if (unit.engineSound.panner) unit.engineSound.panner.pan.value = pan
        if (unit.engineSound.gainNode) {
          unit.engineSound.gainNode.gain.setTargetAtTime(targetGain, audioContext.currentTime, 0.05)
        }
      }
    } else {
      stopTankEngineLoop(unit)
    }
  }

  if (navalCruiseLoopEvent(unit)) {
    if (shouldPlayNavalCruiseSound(unit, movement)) {
      if (!unit.engineSound) {
        beginNavalCruiseLoop(unit)
      } else if (audioContext) {
        const { pan, volumeFactor } = calculatePositionalAudio(unit.x, unit.y)
        const targetGain = (unit.engineSound.baseVolume || NAVAL_CRUISE_LOOP_VOLUME) * volumeFactor * getMasterVolume()
        if (unit.engineSound.panner) unit.engineSound.panner.pan.value = pan
        if (unit.engineSound.gainNode) {
          unit.engineSound.gainNode.gain.setTargetAtTime(targetGain, audioContext.currentTime, 0.05)
        }
      }
    } else {
      stopTankEngineLoop(unit)
    }
  }
}

function updateUnitRotation(unit) {
  const movement = unit.movement

  if (unit.isNaval) {
    movement.rotation = unit.direction || movement.rotation || 0
    unit.rotation = movement.rotation
    return
  }

  const rotationDiff = normalizeAngle(movement.targetRotation - movement.rotation)

  if (Math.abs(rotationDiff) > 0.1) {
    const rotationStep = MOVEMENT_CONFIG.ROTATION_SPEED

    if (rotationDiff > 0) {
      movement.rotation += Math.min(rotationStep, rotationDiff)
    } else {
      movement.rotation -= Math.min(rotationStep, Math.abs(rotationDiff))
    }

    movement.rotation = normalizeAngle(movement.rotation)
  }

  unit.rotation = movement.rotation
}

export function stopUnitMovement(unit) {
  initializeUnitMovement(unit)

  unit.movement.velocity.x = 0
  unit.movement.velocity.y = 0
  unit.movement.targetVelocity.x = 0
  unit.movement.targetVelocity.y = 0
  unit.movement.isMoving = false
  unit.movement.currentSpeed = 0

  stopTankEngineLoop(unit)

  if (unit.path?.length > 0) {
    unit.path = []
  }
}

export function cancelUnitMovement(unit) {
  cancelRescueSupport(unit)
  if (isQuadcopterType(unit.type)) {
    unit.scoutSupplyOrder = unit.quadcopterStrikeOrder = unit.quadcopterRechargeOrder = null
    unit.quadcopterWaitAttack = null
  }
  initializeUnitMovement(unit)

  if (unit.path?.length > 0) {
    unit.path = []
  }

  unit.movement.targetVelocity.x = 0
  unit.movement.targetVelocity.y = 0
  unit.movement.isMoving = false
  unit.moveTarget = null

  if (unit.engineSound) {
    stopLoopedMovementSound(unit.engineSound)
    unit.engineSound = null
  }
}

export function resetUnitVelocityForNewPath(unit) {
  initializeUnitMovement(unit)

  unit.movement.velocity.x = 0
  unit.movement.velocity.y = 0
  unit.movement.currentSpeed = 0
}

export function isUnitMoving(unit) {
  initializeUnitMovement(unit)
  return unit.movement.currentSpeed > MOVEMENT_CONFIG.MIN_SPEED
}

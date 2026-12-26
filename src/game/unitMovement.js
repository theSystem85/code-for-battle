import { RESCUE_HELICOPTER, updateRescueSupport } from './rescueSupport.js'
import { updateCarriedQuadcopter } from './quadcopterRecovery.js'
import { isQuadcopterType } from '../production/aircraftProductionRules.js'
import { DESTROYER_AIR_DEFENCE, isAirDefenceTarget } from './unitCombat/destroyerCombat.js'
import { isHoldingStance, isStanceTarget } from './combatStanceState.js'
import { getCombatManeuver, prepareCombatManeuvers } from './combatManeuvers.js'
import { isGroundAircraftDelivery } from '../production/aircraftProduction.js'
// unitMovement.js - Handles all unit movement logic
import {
  TILE_SIZE,
  PATH_CALC_INTERVAL,
  PATHFINDING_THRESHOLD,
  ATTACK_PATH_CALC_INTERVAL,
  MOVE_TARGET_REACHED_THRESHOLD,
  MAP_TILES_X,
  MAP_TILES_Y,
  MOVING_TARGET_CHECK_INTERVAL,
  TARGET_MOVEMENT_THRESHOLD
} from '../config.js'
import { gameState } from '../gameState.js'
import { findPath } from '../units.js'
import { getCachedPath } from './pathfinding.js'
import { selectedUnits, cleanupDestroyedSelectedUnits } from '../inputHandler.js'
import { angleDiff, smoothRotateTowardsAngle, findAdjacentTile } from '../logic.js'
import { updateUnitPosition, initializeUnitMovement } from './unifiedMovement.js'
import { updateHowitzerGunState } from './howitzerGunController.js'
import { updateRetreatBehavior, shouldExitRetreat, cancelRetreat } from '../behaviours/retreat.js'
import { logPerformance } from '../performanceUtils.js'
import { getEffectiveFireRange, needsMinimumRangeMovement } from './unitCombat/combatHelpers.js'
import { observeUnitCommandSignals, pruneUnitCommandHistory } from './unitCommandHistory.js'
import { MovementCollisionIndex } from './movementCollisionIndex.js'
import { updateScoutQuadcopter } from './scoutQuadcopter.js'
import { getAircraftAltitudeLift } from './aircraftTargeting.js'
import { navalTurnBlocked } from './navalClearance.js'

const REMOTE_ATTACK_CHASE_SUPPRESSION_MS = 5000
const ROCKET_CHASE_RETRY_MS = 500
const movementCollisionIndex = new MovementCollisionIndex()
const rescueHospitalsById = new Map()

function signedAngleDelta(currentAngle, targetAngle) {
  let difference = (targetAngle - currentAngle) % (Math.PI * 2)
  if (difference > Math.PI) difference -= Math.PI * 2
  if (difference < -Math.PI) difference += Math.PI * 2
  return difference
}

function isAiControlledUnit(unit, gameState) {
  if (!unit?.owner) return false
  if (Array.isArray(gameState?.partyStates) && gameState.partyStates.length > 0) {
    const partyState = gameState.partyStates.find(p => p.partyId === unit.owner)
    if (partyState) {
      return partyState.aiActive !== false
    }
  }

  const humanPlayer = gameState?.humanPlayer
  const isHumanOwner = unit.owner === humanPlayer || (humanPlayer === 'player1' && unit.owner === 'player')
  return !isHumanOwner
}

/**
 * Updates unit movement, pathfinding, and formation handling
 */
export const updateUnitMovement = logPerformance(function updateUnitMovement(units, mapGrid, occupancyMap, gameState, now, factories = null, bullets = null, deltaMs = 1000 / 60) {
  prepareCombatManeuvers(units, bullets)
  movementCollisionIndex.rebuild(units, mapGrid[0]?.length || 0)
  // Clean up unit selection - prevent null references
  cleanupDestroyedSelectedUnits()

  let quadCargoContext
  let indexedRescueHospitals = false
  for (let i = units.length - 1; i >= 0; i--) {
    const unit = units[i]

    // Skip destroyed units. Cleanup and removal are handled by cleanupDestroyedUnits()
    // so units can remain frozen briefly before spawning explosion/wreck effects.
    if (unit.health <= 0) {
      if (unit.selected) {
        const idx = selectedUnits.findIndex(u => u === unit)
        if (idx !== -1) {
          selectedUnits.splice(idx, 1)
        }
      }
      continue
    }

    if (unit.ordinaryWorkshopMotionLocked === true) continue

    if (unit.type === RESCUE_HELICOPTER) {
      if (!indexedRescueHospitals && unit.rescueSupport?.allotment === 0) {
        rescueHospitalsById.clear()
        for (const building of gameState.buildings || []) {
          if (building.type === 'hospital') rescueHospitalsById.set(building.id, building)
        }
        indexedRescueHospitals = true
      }
      updateRescueSupport(unit, movementCollisionIndex.unitsById, gameState, mapGrid, occupancyMap, deltaMs, now,
        indexedRescueHospitals ? rescueHospitalsById : null)
      movementCollisionIndex.update(unit)
      continue
    }

    if (unit.quadRecoveryCarrierId) {
      quadCargoContext ||= { units, mapGrid, occupancyMap }
      updateCarriedQuadcopter(unit, movementCollisionIndex.unitsById, quadCargoContext)
      continue
    } else if (isQuadcopterType(unit.type)) {
      updateScoutQuadcopter(unit, mapGrid, deltaMs, movementCollisionIndex.unitsById, gameState)
      movementCollisionIndex.update(unit)
      continue
    }

    if (unit.factoryExit || isGroundAircraftDelivery(unit) || unit.type === 'c5Galaxy' || unit.c5Drop || unit.c5Boarding?.loading) continue
    if (unit.embarkedOnId || unit.carrierOperation || unit.transportOperation || unit.transportTransfer || unit.transportBoardingLocked) {
      initializeUnitMovement(unit)
      unit.movement.velocity = { x: 0, y: 0 }
      unit.movement.targetVelocity = { x: 0, y: 0 }
      unit.movement.currentSpeed = 0
      unit.movement.isMoving = false
      continue
    }

    // Initialize movement system for all units
    initializeUnitMovement(unit)

    // Store previous position for collision detection
    const prevX = unit.x, prevY = unit.y

    // Handle local avoidance completion/timeout
    if (unit.isDodging) {
      const dodgeExpired = unit.dodgeEndTime && now > unit.dodgeEndTime
      const dodgeFinished = !unit.path || unit.path.length === 0 || (unit.localAvoidanceRemainingSteps || 0) <= 0
      if (dodgeExpired || dodgeFinished) {
        if (dodgeExpired && unit.path && unit.localAvoidanceRemainingSteps > 0) {
          unit.path.splice(0, unit.localAvoidanceRemainingSteps)
        }
        unit.isDodging = false
        unit.dodgeEndTime = null
        unit.localAvoidanceRemainingSteps = 0
      }
    }

    // Handle retreat behavior
    if (shouldExitRetreat(unit, now)) {
      cancelRetreat(unit)
    }

    // Update retreat behavior
    updateRetreatBehavior(unit, now, mapGrid, units)

    // Clear targets that are destroyed
    if (unit.target && unit.target.health !== undefined && unit.target.health <= 0) {
      unit.target = null
      // Clear tracking data when target is lost
      unit.lastKnownTargetPos = null
      unit.lastDistanceToTarget = null
    }

    const isSelectedByHuman = Array.isArray(selectedUnits) && selectedUnits.includes(unit)
    const remoteControlCooldownActive =
      unit.remoteControlActive ||
      (unit.lastRemoteControlTime && now - unit.lastRemoteControlTime < 1000)
    const remoteAttackChaseSuppressed = Boolean(
      isSelectedByHuman &&
      unit.lastRemoteControlTime &&
      now - unit.lastRemoteControlTime < REMOTE_ATTACK_CHASE_SUPPRESSION_MS
    )
    const aiControlledUnit = isAiControlledUnit(unit, gameState)
    const combatWaypoint = getCombatManeuver(unit, mapGrid, occupancyMap, now)

    // --- ATTACK-MOVE FIX: If not retreating, and has a target, and is out of range, set moveTarget/path to target ---
    // Regression guard: while a human-selected unit was recently remote-controlled, keep attack auto-chase paused
    // so remote control can aim/fire at a selected target without forcing movement until deselect or timeout.
    if (
      !unit.isRetreating &&
      !combatWaypoint &&
      !unit.patrol &&
      !isHoldingStance(unit) &&
      !unit.mapHoldPosition &&
      !unit.mapArrivalAction &&
      unit.target &&
      unit.target.health > 0 &&
      !remoteControlCooldownActive &&
      !remoteAttackChaseSuppressed &&
      unit.type !== 'apache' &&
      unit.type !== 'f22Raptor' &&
      unit.type !== 'f35' &&
      unit.type !== 'battleship'
    ) {
      // Calculate distance to target center
      let targetCenterX, targetCenterY
      if (unit.target.tileX !== undefined) {
        targetCenterX = unit.target.x + TILE_SIZE / 2
        targetCenterY = unit.target.y + TILE_SIZE / 2
        if (unit.type === 'rocketTank') targetCenterY -= getAircraftAltitudeLift(unit.target)
      } else {
        targetCenterX = unit.target.x * TILE_SIZE + (unit.target.width * TILE_SIZE) / 2
        targetCenterY = unit.target.y * TILE_SIZE + (unit.target.height * TILE_SIZE) / 2
      }
      const unitCenterX = unit.x + TILE_SIZE / 2
      const unitCenterY = unit.y + TILE_SIZE / 2
      const distToTarget = Math.hypot(targetCenterX - unitCenterX, targetCenterY - unitCenterY)
      // Use the same effective fire range calculation as combat system to avoid range mismatch
      // This includes level bonuses and unit-specific range modifiers
      const ATTACK_RANGE = unit.type === 'destroyer' && isStanceTarget(unit) && isAirDefenceTarget(unit.target)
        ? DESTROYER_AIR_DEFENCE.range : getEffectiveFireRange(unit, unit.target, mapGrid)
      if (distToTarget > ATTACK_RANGE) {
        // Calculate target tile position
        const targetTileX = unit.target.tileX !== undefined ? unit.target.tileX : unit.target.x
        const targetTileY = unit.target.tileY !== undefined ? unit.target.tileY : unit.target.y

        // Check if target has moved significantly from last known position
        const lastTargetPos = unit.lastKnownTargetPos
        const targetHasMoved = !lastTargetPos ||
          Math.abs(targetTileX - lastTargetPos.x) > TARGET_MOVEMENT_THRESHOLD ||
          Math.abs(targetTileY - lastTargetPos.y) > TARGET_MOVEMENT_THRESHOLD

        // Check if we should recalculate path based on distance trend (for moving targets)
        let shouldRecalcForDistance = false
        const lastDistance = unit.lastDistanceToTarget
        const checkIntervalPassed = !unit.lastDistanceCheckTime || (now - unit.lastDistanceCheckTime > MOVING_TARGET_CHECK_INTERVAL)

        if (checkIntervalPassed) {
          unit.lastDistanceCheckTime = now
          // Only recalculate if distance is increasing (unit going wrong direction)
          // or if this is the first check (no last distance recorded)
          if (lastDistance === null || lastDistance === undefined || distToTarget > lastDistance) {
            shouldRecalcForDistance = unit.path && unit.path.length > 0 // Only if we had a path before
          }
          unit.lastDistanceToTarget = distToTarget
        }

        // Determine if recalculation is needed
        const needsInitialPath = !unit.moveTarget || !unit.path || unit.path.length === 0
        const pathRecalcNeeded = !unit.lastAttackPathCalcTime || (now - unit.lastAttackPathCalcTime > ATTACK_PATH_CALC_INTERVAL)

        // Only recalculate if:
        // 1. We need an initial path
        // 2. Target has moved significantly
        // 3. We're getting farther from target (and interval passed)
        const rocketTank = unit.type === 'rocketTank'
        const canRetryRocketPath = !unit.lastAttackPathCalcTime || now - unit.lastAttackPathCalcTime >= ROCKET_CHASE_RETRY_MS
        const shouldRecalculatePath = (needsInitialPath && (!rocketTank || canRetryRocketPath || targetHasMoved)) ||
          ((!aiControlledUnit || unit.type === 'flareTank') && pathRecalcNeeded && (targetHasMoved || shouldRecalcForDistance))

        if (shouldRecalculatePath) {
          unit.moveTarget = { x: targetTileX, y: targetTileY }
          unit.lastAttackPathCalcTime = now
          unit.lastPathCalcTime = now // Also set regular path calc time to prevent global pathfinding from overriding
          // Store target position for movement tracking
          unit.lastKnownTargetPos = { x: targetTileX, y: targetTileY }
          // Use proper pathfinding with occupancy map for attack movement
          const path = getCachedPath(
            { x: unit.tileX, y: unit.tileY, owner: unit.owner, type: unit.type },
            { x: targetTileX, y: targetTileY },
            mapGrid,
            occupancyMap,
            unit.isNaval ? { unitOwner: unit.owner, movementType: unit.type === 'hovercraft' ? 'amphibious' : 'water' } : { unitOwner: unit.owner }
          )
          if (path.length > 1) {
            unit.path = path.slice(1)
            unit.pathComputedWithOccupancy = true
          } else if (rocketTank) {
            unit.moveTarget = null
            if (unit.path?.length) unit.path = []
          } else {
            unit.path = [{ x: targetTileX, y: targetTileY }]
          }
        } else {
          // Update distance tracking even if we don't recalculate path
          // This ensures we keep tracking progress along current path
          if (!unit.lastDistanceToTarget || distToTarget < unit.lastDistanceToTarget) {
            unit.lastDistanceToTarget = distToTarget
          }
        }
      } else if (!needsMinimumRangeMovement(unit, distToTarget, aiControlledUnit)) {
        // In the allowed distance interval, stop moving
        unit.moveTarget = null
        if (!Array.isArray(unit.path) || unit.path.length > 0) unit.path = []
        // Reset tracking when in range
        unit.lastDistanceToTarget = distToTarget
      }
    }

    // Apply speed modifiers
    const speedMod = (typeof unit.speedModifier === 'number') ? unit.speedModifier : 1
    unit.speedModifier = speedMod

    // Update rotation BEFORE position update so canAccelerate is current
    // This ensures tanks rotate to face target before starting to move
    updateUnitRotation(unit, now, combatWaypoint, mapGrid)

    // Use unified movement system for natural movement
    updateUnitPosition(unit, mapGrid, occupancyMap, now, units, gameState, factories, movementCollisionIndex, combatWaypoint)

    // Update last moved time
    if (unit.x !== prevX || unit.y !== prevY) {
      movementCollisionIndex.update(unit)
      unit.lastMovedTime = now
    }

    // Clamp tile indices again after repositioning
    unit.tileX = Math.max(0, Math.min(unit.tileX || 0, mapGrid[0].length - 1))
    unit.tileY = Math.max(0, Math.min(unit.tileY || 0, mapGrid.length - 1))

    // Clear moveTarget when close enough and no further path exists
    if (unit.moveTarget && (!unit.path || unit.path.length === 0)) {
      const distToTarget = Math.hypot(
        unit.x / TILE_SIZE - unit.moveTarget.x,
        unit.y / TILE_SIZE - unit.moveTarget.y
      )
      if (distToTarget < MOVE_TARGET_REACHED_THRESHOLD) {
        unit.moveTarget = null
      }
    }

    observeUnitCommandSignals(unit, now, gameState)
  }

  pruneUnitCommandHistory(units)
}, false)

/**
 * Updates unit pathfinding based on movement targets
 * NOTE: This function is primarily used in tests. The main game uses updateGlobalPathfinding().
 */
export function updateUnitPathfinding(units, mapGrid, gameState) {
  const now = performance.now()
  const occupancyMap = gameState.occupancyMap

  // Update pathfinding for units with movement targets
  // Skip units with attack targets - they are handled by updateUnitMovement()
  const unitsWithMoveTarget = units.filter(unit =>
    !unit.factoryExit &&
    unit.moveTarget &&
    !unit.sweepingOverrideMovement &&
    !(unit.target && unit.target.health > 0) && // Skip attack mode units
    (!unit.lastPathCalcTime || now - unit.lastPathCalcTime > PATH_CALC_INTERVAL)
  )

  unitsWithMoveTarget.forEach(unit => {
    const targetPos = unit.moveTarget
    let adjustedTarget = targetPos

    // Handle formation offsets
    if (unit.formationOffset) {
      const distance = Math.hypot(targetPos.x - unit.tileX, targetPos.y - unit.tileY)
      if (distance > 3) {
        adjustedTarget = {
          x: Math.floor((targetPos.x * TILE_SIZE + unit.formationOffset.x) / TILE_SIZE),
          y: Math.floor((targetPos.y * TILE_SIZE + unit.formationOffset.y) / TILE_SIZE)
        }
      }
    }

    // Compute distance to decide pathfinding strategy
    const distance = Math.hypot(adjustedTarget.x - unit.tileX, adjustedTarget.y - unit.tileY)

    // Always use occupancy map for units with targets (attack mode) or attack queues (AGF mode) to prevent moving over occupied tiles
    // For regular movement commands, use occupancy map for close range, ignore for long distance
    const isAttackMode = (unit.target && unit.target.health !== undefined) || (unit.attackQueue && unit.attackQueue.length > 0)
    const useOccupancyMap = isAttackMode || distance <= PATHFINDING_THRESHOLD
    const startNode = { x: unit.tileX, y: unit.tileY, owner: unit.owner, type: unit.type }
    const pathOptions = unit.isNaval ? { unitOwner: unit.owner, movementType: unit.type === 'hovercraft' ? 'amphibious' : 'water' } : { unitOwner: unit.owner }
    const newPath = useOccupancyMap
      ? findPath(startNode, adjustedTarget, mapGrid, occupancyMap, undefined, pathOptions)
      : findPath(startNode, adjustedTarget, mapGrid, null, undefined, pathOptions)

    if (newPath.length > 1) {
      unit.path = newPath.slice(1)
      unit.lastPathCalcTime = now
    } else if (Math.hypot(unit.tileX - targetPos.x, unit.tileY - targetPos.y) < MOVE_TARGET_REACHED_THRESHOLD) {
      // Clear moveTarget if we've reached destination
      unit.moveTarget = null
    }
  })
}

/**
 * Handles spawn exit logic for newly created units
 */
export function updateSpawnExit(units, factories, mapGrid, occupancyMap) {
  const now = performance.now()

  units.forEach(unit => {
    if (unit.factoryExit) return
    if (unit.spawnedInFactory) {
      // Check if the unit should still be held in the factory (for AI units)
      if (unit.holdInFactory && unit.owner !== gameState.humanPlayer) {
        if (now < unit.factoryBuildEndTime) {
          // Don't allow the unit to leave the factory yet
          return
        } else {
          // Unit can now leave the factory
          unit.holdInFactory = false
        }
      }

      // Find the appropriate factory for this unit
      const factory = unit.owner === gameState.humanPlayer
        ? factories.find(f => f.id === gameState.humanPlayer || f.id === 'player')
        : factories.find(f => f.owner === unit.owner)

      if (factory && unit.tileX >= factory.x && unit.tileX < factory.x + factory.width &&
        unit.tileY >= factory.y && unit.tileY < factory.y + factory.height) {
        const exitTile = findAdjacentTile(factory, mapGrid)
        if (exitTile) {
          const exitPath = findPath(
            { x: unit.tileX, y: unit.tileY, owner: unit.owner, type: unit.type },
            exitTile,
            mapGrid,
            occupancyMap,
            undefined,
            unit.isNaval ? { unitOwner: unit.owner, movementType: unit.type === 'hovercraft' ? 'amphibious' : 'water' } : { unitOwner: unit.owner }
          )
          if (exitPath && exitPath.length > 1) {
            unit.path = exitPath.slice(1)
          }
        }
      } else {
        unit.spawnedInFactory = false
      }
    }
  })
}

/**
 * Updates unit rotation (body and turret)
 */
function updateUnitRotation(unit, now, combatWaypoint, mapGrid) {
  // Initialize rotation properties if missing
  if (unit.direction === undefined) unit.direction = 0
  if (unit.turretDirection === undefined) unit.turretDirection = 0
  if (unit.rotationSpeed === undefined) unit.rotationSpeed = 0.1
  if (unit.turretRotationSpeed === undefined) unit.turretRotationSpeed = unit.rotationSpeed

  let bodyNeedsRotation = false
  let bodyTargetDirection = unit.direction
  const isHowitzer = unit.type === 'howitzer'

  // Determine body's target direction
  if (unit.isRetreating && unit.retreatIssuedByPlayer && unit.targetDirection !== undefined) {
    // For player retreat, the target direction is explicitly set by the retreat behavior.
    bodyTargetDirection = unit.targetDirection
  } else if (combatWaypoint) {
    bodyTargetDirection = Math.atan2(combatWaypoint.y - unit.y, combatWaypoint.x - unit.x)
  } else if (unit.path && unit.path.length > 0) {
    // For normal movement, face the next tile in the path.
    const nextTile = unit.path[0]
    if (nextTile && !(nextTile.x < 0 || nextTile.x >= MAP_TILES_X || nextTile.y < 0 || nextTile.y >= MAP_TILES_Y)) {
      const targetPos = { x: nextTile.x * TILE_SIZE, y: nextTile.y * TILE_SIZE }
      const dx = targetPos.x - unit.x
      const dy = targetPos.y - unit.y
      bodyTargetDirection = Math.atan2(dy, dx)
    }
  } else if (isHowitzer && unit.target) {
    let targetCenterX
    let targetCenterY

    if (unit.target.tileX !== undefined) {
      targetCenterX = unit.target.x + TILE_SIZE / 2
      targetCenterY = unit.target.y + TILE_SIZE / 2
    } else {
      targetCenterX = unit.target.x * TILE_SIZE + (unit.target.width * TILE_SIZE) / 2
      targetCenterY = unit.target.y * TILE_SIZE + (unit.target.height * TILE_SIZE) / 2
    }

    const unitCenterX = unit.x + TILE_SIZE / 2
    const unitCenterY = unit.y + TILE_SIZE / 2
    bodyTargetDirection = Math.atan2(targetCenterY - unitCenterY, targetCenterX - unitCenterX)
  }

  if (unit.isNaval) {
    unit.navalReverse = Boolean(unit.type !== 'hovercraft' && !unit.remoteControlActive && !unit.isRetreating && !combatWaypoint &&
      unit.path?.length && Math.abs(signedAngleDelta(unit.direction, bodyTargetDirection)) > Math.PI / 2 &&
      navalTurnBlocked(mapGrid, unit))
    if (unit.navalReverse) bodyTargetDirection = signedAngleDelta(0, bodyTargetDirection + Math.PI)
  }

  // Rotate the body if needed
  const angleDifference = angleDiff(unit.direction, bodyTargetDirection)
  const navalAngleDifference = unit.isNaval ? signedAngleDelta(unit.direction, bodyTargetDirection) : 0
  if (unit.isNaval && Math.abs(navalAngleDifference) > 0.008) {
    bodyNeedsRotation = true
    const maxAngularSpeed = Math.max(0.012, (unit.rotationSpeed || 0.1) * 0.6)
    const desiredAngularVelocity = Math.max(-maxAngularSpeed, Math.min(maxAngularSpeed, navalAngleDifference * 0.2))
    const nextAngularVelocity = (unit.navalAngularVelocity || 0) * 0.55 + desiredAngularVelocity * 0.45
    if (Math.abs(nextAngularVelocity) >= Math.abs(navalAngleDifference)) {
      unit.direction = bodyTargetDirection
      unit.navalAngularVelocity = 0
      bodyNeedsRotation = false
    } else {
      unit.navalAngularVelocity = nextAngularVelocity
      unit.direction = signedAngleDelta(0, unit.direction + nextAngularVelocity)
    }
  } else if (unit.isNaval) {
    unit.direction = bodyTargetDirection
    unit.navalAngularVelocity = 0
    bodyNeedsRotation = false
  } else if (Math.abs(angleDifference) > 0.05) { // Small threshold to avoid jitter
    bodyNeedsRotation = true
    unit.direction = smoothRotateTowardsAngle(unit.direction, bodyTargetDirection, unit.rotationSpeed)
  } else {
    bodyNeedsRotation = false
  }
  if (unit.isNaval && unit.movement) {
    unit.movement.rotation = unit.direction
    unit.movement.targetRotation = bodyTargetDirection
    unit.rotation = unit.direction
  }
  unit.isRotating = bodyNeedsRotation

  // Update turret direction for combat units with tracked guns (after body direction is updated)
  if (unit.type === 'tank' || unit.type === 'tank_v1' || unit.type === 'tank-v2' || unit.type === 'tank-v3' || unit.type === 'lightTank' || unit.type === 'rocketTank' || unit.type === 'destroyer') {
    if (unit.target) {
      // Tank has a target - rotate turret to track target
      let targetCenterX, targetCenterY

      if (unit.target.tileX !== undefined) {
        // Target is a unit
        targetCenterX = unit.target.x + TILE_SIZE / 2
        targetCenterY = unit.target.y + TILE_SIZE / 2
      } else {
        // Target is a building
        targetCenterX = unit.target.x * TILE_SIZE + (unit.target.width * TILE_SIZE) / 2
        targetCenterY = unit.target.y * TILE_SIZE + (unit.target.height * TILE_SIZE) / 2
      }

      const unitCenterX = unit.x + TILE_SIZE / 2
      const unitCenterY = unit.y + TILE_SIZE / 2

      // Calculate target turret angle
      if ((combatWaypoint && unit.type === 'rocketTank') ||
          (unit.type === 'lightTank' && isQuadcopterType(unit.target.type))) {
        targetCenterY -= getAircraftAltitudeLift(unit.target)
      }
      const turretAngle = Math.atan2(targetCenterY - unitCenterY, targetCenterX - unitCenterX)

      // Check crew restrictions for turret rotation
      if (unit.crew && typeof unit.crew === 'object' && !unit.crew.gunner) {
        // Tank cannot rotate turret without gunner - turret follows wagon direction
        unit.turretDirection = unit.direction
        // When gunner is out, the tank can still aim and fire by rotating the entire wagon
        // This is handled by the unit's direction already pointing towards target
      } else {
        // Smoothly rotate the turret using separate turret rotation speed
        unit.turretDirection = smoothRotateTowardsAngle(unit.turretDirection, turretAngle, unit.turretRotationSpeed)
      }

      // Clear movement turret flag when actively targeting
      unit.turretShouldFollowMovement = false
    } else if (unit.turretShouldFollowMovement && unit.path && unit.path.length > 0) {
      // Tank is moving and turret should follow movement direction
      // Calculate direction to final destination (not just next tile)
      const finalDestination = unit.moveTarget || unit.path[unit.path.length - 1]
      const destX = finalDestination.x * TILE_SIZE + TILE_SIZE / 2
      const destY = finalDestination.y * TILE_SIZE + TILE_SIZE / 2
      const unitCenterX = unit.x + TILE_SIZE / 2
      const unitCenterY = unit.y + TILE_SIZE / 2

      const movementDirection = Math.atan2(destY - unitCenterY, destX - unitCenterX)

      // Rotate turret towards movement direction using turret rotation speed
      unit.turretDirection = smoothRotateTowardsAngle(unit.turretDirection, movementDirection, unit.turretRotationSpeed)
    }
    // If no target AND turretShouldFollowMovement is false, leave turret direction unchanged (idle state)

    // Clear the movement flag when path is complete
    if (!unit.path || unit.path.length === 0) {
      unit.turretShouldFollowMovement = false
    }
  }

  if (isHowitzer) {
    if (combatWaypoint && unit.target) {
      const target = unit.target
      const x = target.tileX === undefined ? (target.x + target.width / 2) * TILE_SIZE : target.x + TILE_SIZE / 2
      const y = target.tileY === undefined ? (target.y + target.height / 2) * TILE_SIZE : target.y + TILE_SIZE / 2
      unit.turretDirection = Math.atan2(y - unit.y - TILE_SIZE / 2, x - unit.x - TILE_SIZE / 2)
    } else unit.turretDirection = unit.direction
  }

  // Set movement restriction flag
  if (unit.isRetreating && unit.retreatIssuedByPlayer) {
    // For player retreating units, `unit.canAccelerate` is managed exclusively by `updateRetreatBehavior`.
    // We don't touch it here, allowing the retreat logic to control movement.
  } else {
    // For normal movement (and AI-initiated retreats which use forward path-following),
    // only accelerate if facing the right way.
    unit.canAccelerate = !bodyNeedsRotation
  }

  if (isHowitzer) {
    updateHowitzerGunState(unit, now, combatWaypoint ? unit.turretDirection : unit.direction)
    if (!combatWaypoint && !unit.isRetreating && unit.howitzerMovementLock) {
      unit.canAccelerate = false
    }
  }
}

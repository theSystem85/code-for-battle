import { canQuadcopterStrike } from '../scoutQuadcopter.js'
import { isQuadcopterType } from '../../production/aircraftProductionRules.js'
import { areAllied } from '../diplomacy.js'
import { isHoldingStance } from '../combatStanceState.js'
import { combatManeuverActive } from '../combatManeuvers.js'
import { getEffectiveFireRange } from './fireRange.js'
import {
  TILE_SIZE,
  TURRET_AIMING_THRESHOLD,
  HOWITZER_MIN_RANGE,
  HOWITZER_FIREPOWER,
  HOWITZER_FIRE_COOLDOWN
} from '../../config.js'
import { hasClearShot, angleDiff, findPositionWithClearShot } from '../../logic.js'
import { stopUnitMovement } from '../unifiedMovement.js'
import { gameState } from '../../gameState.js'
import { isPositionVisibleToPlayer } from '../shadowOfWar.js'
import { canEngageAirborneTarget, getAircraftAltitudeLift } from '../aircraftTargeting.js'
import { gameRandom } from '../../utils/gameRandom.js'
import { COMBAT_CONFIG } from './combatConfig.js'
import { canSubmarineTargetEntity } from '../navalTargeting.js'
import { getSimulationTime } from '../time.js'

const CLEAR_SHOT_SEARCH_INTERVAL_MS = 300

/**
 * Check if a party is controlled by a human player (not AI)
 * In multiplayer, any party with aiActive === false is human-controlled
 * @param {string} owner - The owner/partyId to check
 * @returns {boolean} True if the party is human-controlled
 */
export function isHumanControlledParty(owner) {
  // Always allow the local human player
  if (owner === gameState.humanPlayer) {
    return true
  }
  // Check partyStates for multiplayer - any party with aiActive === false is human
  if (Array.isArray(gameState.partyStates)) {
    const partyState = gameState.partyStates.find(p => p.partyId === owner)
    if (partyState && partyState.aiActive === false) {
      return true
    }
  }
  return false
}

export function isAirborneCombatTarget(target) {
  if (!target) return false
  const isAirUnitType = isQuadcopterType(target.type) || target.type === 'apache' || target.type === 'f22Raptor' || target.type === 'f35'
  return isAirUnitType && target.flightState !== 'grounded'
}

export function canUnitTargetEntity(unit, target) {
  if (unit?.type === 'strikeQuadcopter') return canQuadcopterStrike(unit, target, gameState)
  if (!unit || isQuadcopterType(unit.type) || !target || target.type === 'street') return false
  if (areAllied(gameState, unit.owner, target.owner)) return false
  if (target.factoryExit || target.embarkedOnId) return false
  if (unit.type === 'submarine') {
    return canSubmarineTargetEntity(unit, target)
  }
  if (target.type === 'submarine' && target.depthState !== 'surfaced') {
    return unit.type === 'destroyer' && Boolean(target.detectedByOwners?.[unit.owner])
  }
  if (!isAirborneCombatTarget(target)) return true

  return canEngageAirborneTarget(unit, target)
}

/**
 * Check if the turret is properly aimed at the target
 * @param {Object} unit - Tank unit
 * @param {Object} target - Target to aim at
 * @returns {boolean} True if turret is aimed within threshold
 */
export function isTurretAimedAtTarget(unit, target) {
  if (!target) {
    return false
  }

  // Rocket launchers use hull heading, including the aircraft's altitude lift.
  if (unit.type === 'howitzer' || unit.type === 'rocketTank') {
    const unitCenterX = unit.x + TILE_SIZE / 2
    const unitCenterY = unit.y + TILE_SIZE / 2

    let targetCenterX
    let targetCenterY

    if (target.tileX !== undefined) {
      targetCenterX = target.x + TILE_SIZE / 2
      targetCenterY = target.y + TILE_SIZE / 2
    } else {
      targetCenterX = target.x * TILE_SIZE + (target.width * TILE_SIZE) / 2
      targetCenterY = target.y * TILE_SIZE + (target.height * TILE_SIZE) / 2
    }

    if (unit.type === 'rocketTank') targetCenterY -= getAircraftAltitudeLift(target)

    const angleToTarget = Math.atan2(targetCenterY - unitCenterY, targetCenterX - unitCenterX)
    const angleDifference = Math.abs(angleDiff((combatManeuverActive(unit) ? unit.turretDirection : unit.direction) || 0, angleToTarget))
    return angleDifference <= TURRET_AIMING_THRESHOLD
  }

  if (unit.turretDirection === undefined) {
    return false
  }

  const unitCenterX = unit.x + TILE_SIZE / 2
  const unitCenterY = unit.y + TILE_SIZE / 2

  let targetCenterX, targetCenterY

  if (target.tileX !== undefined) {
    // Target is a unit
    targetCenterX = target.x + TILE_SIZE / 2
    targetCenterY = target.y + TILE_SIZE / 2
  } else {
    // Target is a building
    targetCenterX = target.x * TILE_SIZE + (target.width * TILE_SIZE) / 2
    targetCenterY = target.y * TILE_SIZE + (target.height * TILE_SIZE) / 2
  }

  if (unit.type === 'lightTank' && isQuadcopterType(target.type)) targetCenterY -= getAircraftAltitudeLift(target)

  // Calculate the angle to target
  const angleToTarget = Math.atan2(targetCenterY - unitCenterY, targetCenterX - unitCenterX)

  // Check if turret is aimed within the threshold
  const angleDifference = Math.abs(angleDiff(unit.turretDirection, angleToTarget))

  // Tank V3 has better aiming precision
  const aimingThreshold = unit.type === 'tank-v3' ? TURRET_AIMING_THRESHOLD * 0.5 : TURRET_AIMING_THRESHOLD

  return angleDifference <= aimingThreshold
}

/**
 * Enhanced targeting spread with controlled randomness for better accuracy
 */
export function applyTargetingSpread(shooterX, shooterY, targetX, targetY, projectileType, unitType = null) {
  // Skip spread for rockets to maintain precision
  if (projectileType === 'rocket') {
    return { x: targetX, y: targetY }
  }

  // Calculate base angle and distance from shooter to target
  const baseAngle = Math.atan2(targetY - shooterY, targetX - shooterX)
  const distance = Math.hypot(targetX - shooterX, targetY - shooterY)

  // Different spread amounts based on unit type
  let maxAngleOffset
  if (unitType === 'tank-v3') {
    maxAngleOffset = 0.009 // about 0.5 degrees - very accurate
  } else if (unitType === 'lightTank') {
    maxAngleOffset = COMBAT_CONFIG.LIGHT_TANK_PROJECTILE.SPREAD_RADIANS // ~0.3 degrees: direct-fire autocannon
  } else if (unitType === 'tank-v2') {
    maxAngleOffset = 0.017 // about 1 degree
  } else {
    maxAngleOffset = 0.035 // about 2 degrees for standard tanks
  }

  const angleOffset = (gameRandom() * 2 - 1) * maxAngleOffset
  const finalAngle = baseAngle + angleOffset

  return {
    x: shooterX + Math.cos(finalAngle) * distance,
    y: shooterY + Math.sin(finalAngle) * distance
  }
}


export function getTargetVelocity(target, currentTargetCenterX, currentTargetCenterY) {
  if (!target) {
    return { x: 0, y: 0 }
  }

  const movementVelocityX = target.movement?.velocity?.x
  const movementVelocityY = target.movement?.velocity?.y
  if (Number.isFinite(movementVelocityX) && Number.isFinite(movementVelocityY)) {
    return { x: movementVelocityX, y: movementVelocityY }
  }

  if (Number.isFinite(target.velocityX) || Number.isFinite(target.velocityY)) {
    return {
      x: Number.isFinite(target.velocityX) ? target.velocityX : 0,
      y: Number.isFinite(target.velocityY) ? target.velocityY : 0
    }
  }

  if (Number.isFinite(target.lastKnownX) && Number.isFinite(target.lastKnownY)) {
    return {
      x: currentTargetCenterX - target.lastKnownX,
      y: currentTargetCenterY - target.lastKnownY
    }
  }

  return { x: 0, y: 0 }
}

export function computeProjectileInterceptPoint({
  shooterX,
  shooterY,
  spawnX = shooterX,
  spawnY = shooterY,
  targetX,
  targetY,
  targetVelocityX = 0,
  targetVelocityY = 0,
  projectileSpeed,
  fallbackTimeScale = 1
}) {
  if (!Number.isFinite(projectileSpeed) || projectileSpeed <= 0) {
    return { x: targetX, y: targetY, travelTime: 0 }
  }

  const originX = Number.isFinite(spawnX) ? spawnX : shooterX
  const originY = Number.isFinite(spawnY) ? spawnY : shooterY
  const relX = targetX - originX
  const relY = targetY - originY
  const velSq = targetVelocityX * targetVelocityX + targetVelocityY * targetVelocityY
  const speedSq = projectileSpeed * projectileSpeed
  const a = velSq - speedSq
  const b = 2 * (relX * targetVelocityX + relY * targetVelocityY)
  const c = relX * relX + relY * relY

  let travelTime = null
  if (Math.abs(a) < 1e-6) {
    if (Math.abs(b) > 1e-6) {
      const candidate = -c / b
      if (candidate > 0) {
        travelTime = candidate
      }
    }
  } else {
    const discriminant = b * b - 4 * a * c
    if (discriminant >= 0) {
      const sqrtDiscriminant = Math.sqrt(discriminant)
      const candidates = [
        (-b - sqrtDiscriminant) / (2 * a),
        (-b + sqrtDiscriminant) / (2 * a)
      ].filter(value => Number.isFinite(value) && value > 0)

      if (candidates.length > 0) {
        travelTime = Math.min(...candidates)
      }
    }
  }

  if (!Number.isFinite(travelTime) || travelTime === null) {
    const fallbackDistance = Math.hypot(relX, relY)
    travelTime = (fallbackDistance / projectileSpeed) * fallbackTimeScale
  }

  return {
    x: targetX + targetVelocityX * travelTime,
    y: targetY + targetVelocityY * travelTime,
    travelTime
  }
}

/**
 * Full predictive (lead) aim point for a straight-flying projectile: solves the intercept of
 * the projectile with the target's current velocity, so moving targets are not missed.
 */
export function computeLeadAimPoint({ shooterX, shooterY, spawnX, spawnY, target, targetCenterX, targetCenterY, projectileSpeed }) {
  const velocity = getTargetVelocity(target, targetCenterX, targetCenterY)
  const intercept = computeProjectileInterceptPoint({
    shooterX,
    shooterY,
    spawnX,
    spawnY,
    targetX: targetCenterX,
    targetY: targetCenterY,
    targetVelocityX: velocity.x,
    targetVelocityY: velocity.y,
    projectileSpeed
  })
  return { x: intercept.x, y: intercept.y, travelTime: intercept.travelTime }
}

/**
 * Common combat logic helper - handles stopping when in range
 * NOTE: Path calculation is handled by updateUnitMovement() in unitMovement.js
 * This function only handles the "stop when in range" logic
 */

export function handleTankMovement(unit, target, now, occupancyMap, chaseThreshold, mapGrid, rangeOverride = null, stopWhenInRange = true) {
  // Skip movement handling if unit is retreating (retreat behavior handles movement)
  if (unit.isRetreating || combatManeuverActive(unit) || isHoldingStance(unit) || unit.patrol || unit.mapHoldPosition || unit.mapArrivalAction) {
    // Still calculate distance for firing decisions
    const unitCenterX = unit.x + TILE_SIZE / 2
    const unitCenterY = unit.y + TILE_SIZE / 2

    let targetCenterX, targetCenterY

    if (target.tileX !== undefined) {
      // Target is a unit
      targetCenterX = target.x + TILE_SIZE / 2
      targetCenterY = target.y + TILE_SIZE / 2
      targetCenterY -= getAircraftAltitudeLift(target)
    } else {
      // Target is a building
      targetCenterX = target.x * TILE_SIZE + (target.width * TILE_SIZE) / 2
      targetCenterY = target.y * TILE_SIZE + (target.height * TILE_SIZE) / 2
    }

    const distance = Math.hypot(targetCenterX - unitCenterX, targetCenterY - unitCenterY)
    return { distance, targetCenterX, targetCenterY }
  }

  const unitCenterX = unit.x + TILE_SIZE / 2
  const unitCenterY = unit.y + TILE_SIZE / 2

  let targetCenterX, targetCenterY

  if (target.tileX !== undefined) {
    // Target is a unit
    targetCenterX = target.x + TILE_SIZE / 2
    targetCenterY = target.y + TILE_SIZE / 2
    targetCenterY -= getAircraftAltitudeLift(target)
  } else {
    // Target is a building
    targetCenterX = target.x * TILE_SIZE + (target.width * TILE_SIZE) / 2
    targetCenterY = target.y * TILE_SIZE + (target.height * TILE_SIZE) / 2
  }

  const distance = Math.hypot(targetCenterX - unitCenterX, targetCenterY - unitCenterY)

  // Combat movement logic - stop and attack if in range
  // Exception: Don't stop movement if unit is retreating
  const effectiveRange = typeof rangeOverride === 'number' ? rangeOverride : getEffectiveFireRange(unit, target, mapGrid)
  if (stopWhenInRange && distance <= effectiveRange && !unit.isRetreating && !unit.remoteControlActive &&
      !needsMinimumRangeMovement(unit, distance)) {
    // In firing range - stop all movement and clear path
    if (unit.path && unit.path.length > 0) {
      unit.path = [] // Clear path to stop movement when in range
      unit.moveTarget = null // Clear movement target when in firing range
    }
    // Force stop using unified movement system
    stopUnitMovement(unit)
  }
  // NOTE: Path calculation when out of range is handled by updateUnitMovement() in unitMovement.js
  // This function should NOT recalculate paths - that causes duplicate path calculations and erratic movement

  return { distance, targetCenterX, targetCenterY }
}

export function ensureLineOfSight(unit, target, units, mapGrid) {
  if (!target) {
    return false
  }

  if (!mapGrid) {
    return true
  }

  const clearShot = hasClearShot(unit, target, units, mapGrid)

  // A packed formation blocks the shot every tick. Searching a sidestep every
  // frame cloned work and rewrote the path; a few searches per second is enough.
  if (!clearShot && !combatManeuverActive(unit) && !isHoldingStance(unit) && !unit.patrol && !unit.mapHoldPosition && !unit.mapArrivalAction) {
    const now = getSimulationTime(gameState)
    if (now >= (unit.clearShotSearchAt || 0)) {
      unit.clearShotSearchAt = now + CLEAR_SHOT_SEARCH_INTERVAL_MS
      unit.findingClearShot = true
      findPositionWithClearShot(unit, target, units, mapGrid)
    }
  }

  return clearShot
}

/**
 * Get damage value based on unit type
 */
export function getDamageForUnitType(unitType) {
  switch (unitType) {
    case 'tank-v3': return COMBAT_CONFIG.DAMAGE.TANK_V3
    case 'lightTank': return COMBAT_CONFIG.DAMAGE.LIGHT_TANK
    case 'rocketTank': return COMBAT_CONFIG.DAMAGE.ROCKET
    case 'destroyer': return 34
    case 'battleship': return 78
    case 'submarine': return 95
    case 'apache': return COMBAT_CONFIG.DAMAGE.APACHE
    case 'f22Raptor': return COMBAT_CONFIG.DAMAGE.F22
    case 'f35': return COMBAT_CONFIG.DAMAGE.F35_BOMB
    default: return COMBAT_CONFIG.DAMAGE.STANDARD
  }
}

/**
 * Get the effective fire range for a unit (including level bonuses)
 * @param {Object} unit - The unit to get fire range for
 * @returns {number} Effective fire range in pixels
 */
export { getEffectiveFireRange }
/**
 * Get the effective fire rate for a unit (including level bonuses)
 * @param {Object} unit - The unit to get fire rate for
 * @param {number} baseFireRate - Base fire rate in milliseconds
 * @returns {number} Effective fire rate in milliseconds
 */
export function getEffectiveFireRate(unit, baseFireRate) {
  let effectiveRate = baseFireRate

  // Apply level 3 bonus: 33% fire rate increase (faster firing = lower milliseconds)
  if (unit.level >= 3) {
    effectiveRate = baseFireRate / (unit.fireRateMultiplier || 1.33)
  }

  return effectiveRate
}

export function getHowitzerRange(unit, target, grid) {
  return getEffectiveFireRange(unit, target, grid)
}

export function getHowitzerMinRange() {
  return HOWITZER_MIN_RANGE * TILE_SIZE
}

// BUG-4df96134097b40c89ced212f3dc4d3fa: preserve an AI game piece's existing correction
// path while it is outside the lower end of its allowed action-distance interval.
export function needsMinimumRangeMovement(unit, distance, aiControlled) {
  return unit.type === 'howitzer' && distance < getHowitzerMinRange() &&
    (aiControlled ?? !isHumanControlledParty(unit.owner))
}

export function getHowitzerCooldown(unit) {
  const fireRateMultiplier = unit.fireRateMultiplier || 1
  return HOWITZER_FIRE_COOLDOWN / fireRateMultiplier
}

export function getHowitzerDamage(unit) {
  const damageMultiplier = unit.damageMultiplier || 1
  return HOWITZER_FIREPOWER * damageMultiplier
}

export function isHowitzerTargetVisible(unit, target, mapGrid) {
  if (!gameState.shadowOfWarEnabled) {
    return true
  }

  if (!target) return false

  let targetCenterX
  let targetCenterY

  if (target.tileX !== undefined) {
    targetCenterX = target.x + TILE_SIZE / 2
    targetCenterY = target.y + TILE_SIZE / 2
  } else {
    targetCenterX = target.x * TILE_SIZE + (target.width * TILE_SIZE) / 2
    targetCenterY = target.y * TILE_SIZE + (target.height * TILE_SIZE) / 2
  }

  return isPositionVisibleToPlayer(gameState, mapGrid, targetCenterX, targetCenterY)
}

/**
 * Apply armor reduction to incoming damage
 * @param {Object} unit - The unit taking damage
 * @param {number} baseDamage - Base damage amount
 * @returns {number} Reduced damage after armor
 */
export function _applyArmorReduction(unit, baseDamage) {
  if (unit.armor && unit.armor > 1) {
    // Armor reduces damage by a percentage
    // Level 2 gives 50% armor increase
    const armorMultiplier = unit.armor
    return baseDamage / armorMultiplier
  }
  return baseDamage
}

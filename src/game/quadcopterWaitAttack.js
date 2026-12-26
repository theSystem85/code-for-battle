import { TILE_SIZE } from '../config.js'
import { isQuadcopterLandingPoint } from './quadcopterShore.js'
import {
  QUADCOPTER_FLIGHT_ALTITUDE, beginQuadcopterLanding, canOrderQuadcopter, clearQuadcopterOrders, getQuadcopterBattery
} from './quadcopterBattery.js'
import { canQuadcopterStrikeTarget, orderQuadcopterStrike } from './scoutQuadcopter.js'
import { getEffectiveFireRange } from './unitCombat/fireRange.js'

// FEAT-2375873f3ab54ae1849a2532417e9d68 — Strike quadcopter "Wait and Attack": land at a chosen tile, then lift off before
// hostiles enter weapon range and execute the normal arcade strike.
export const QUADCOPTER_WAIT_ATTACK_MONITOR_RANGE = 18 * TILE_SIZE
const MIN_MARGIN_TILES = 2
const TAKEOFF_RISE_MS = 320

export function canOrderQuadcopterWaitAttack(unit) {
  return Boolean(unit?.type === 'strikeQuadcopter' && unit.health > 0 && canOrderQuadcopter(unit) &&
    !unit.quadRecoveryCarrierId && !unit.embarkedOnId)
}

export function canQuadcopterWaitAttackAt(unit, tileX, tileY, mapGrid) {
  if (!canOrderQuadcopterWaitAttack(unit)) return false
  return isQuadcopterLandingPoint(mapGrid, tileX * TILE_SIZE, tileY * TILE_SIZE)
}

export function orderQuadcopterWaitAttack(unit, tileX, tileY, mapGrid) {
  if (!canQuadcopterWaitAttackAt(unit, tileX, tileY, mapGrid)) return false
  clearQuadcopterOrders(unit)
  unit.quadcopterWaitAttack = { tileX, tileY, phase: 'approach' }
  unit.moveTarget = { x: tileX, y: tileY }
  unit.quadcopterManualWait = false
  return true
}

export function clearQuadcopterWaitAttack(unit) {
  if (unit?.quadcopterWaitAttack) unit.quadcopterWaitAttack = null
}

export function waitAttackTriggerDistance(enemy, drone, mapGrid) {
  const enemyRange = getEffectiveFireRange(enemy, drone, mapGrid)
  const enemySpeed = Math.max(0, (enemy.speed || 0) * TILE_SIZE * 0.06)
  const droneSpeed = Math.max(0, (drone.speed || 0) * TILE_SIZE * 0.06)
  const closingSpeed = Math.max(enemySpeed - droneSpeed, enemySpeed * 0.35)
  const margin = Math.max(
    MIN_MARGIN_TILES * TILE_SIZE,
    QUADCOPTER_WAIT_ATTACK_MONITOR_RANGE * 0.2,
    closingSpeed * TAKEOFF_RISE_MS + TILE_SIZE
  )
  return enemyRange + margin
}

function unitCenter(unit) {
  return { x: unit.x + TILE_SIZE / 2, y: unit.y + TILE_SIZE / 2 }
}

export function findWaitAttackThreat(drone, state, mapGrid) {
  const units = state?.units
  if (!units?.length) return null
  const center = unitCenter(drone)
  const coarseRange = QUADCOPTER_WAIT_ATTACK_MONITOR_RANGE + 22 * TILE_SIZE
  let best = null
  let bestDistance = Infinity
  for (const enemy of units) {
    if (!canQuadcopterStrikeTarget(drone, enemy, state)) continue
    const other = unitCenter(enemy)
    const distance = Math.hypot(other.x - center.x, other.y - center.y)
    if (distance > coarseRange) continue
    const trigger = waitAttackTriggerDistance(enemy, drone, mapGrid)
    if (distance > trigger || distance >= bestDistance) continue
    best = enemy
    bestDistance = distance
  }
  return best
}

export function launchWaitAttackEngagement(unit, enemy, state) {
  if (!enemy || !canQuadcopterStrikeTarget(unit, enemy, state)) {
    clearQuadcopterWaitAttack(unit)
    return false
  }
  clearQuadcopterWaitAttack(unit)
  if (unit.flightState === 'grounded' || unit.flightState === 'landing') {
    unit.flightState = 'airborne'
    unit.altitude = QUADCOPTER_FLIGHT_ALTITUDE
    unit.quadcopterLandingMs = null
    unit.quadcopterCharging = false
  }
  return orderQuadcopterStrike(unit, enemy, state)
}

export function updateQuadcopterWaitAttackGround(unit, mapGrid, deltaMs, state) {
  const order = unit.quadcopterWaitAttack
  if (!order || unit.type !== 'strikeQuadcopter') return false
  const threat = findWaitAttackThreat(unit, state, mapGrid)
  if (threat) {
    launchWaitAttackEngagement(unit, threat, state)
    return true
  }
  if (order.phase === 'landing' && unit.flightState === 'grounded') order.phase = 'holding'
  if (order.phase === 'holding' && getQuadcopterBattery(unit) <= 0) clearQuadcopterWaitAttack(unit)
  return Boolean(order.phase === 'landing' || order.phase === 'holding')
}

export function completeWaitAttackApproach(unit, mapGrid, state) {
  const order = unit.quadcopterWaitAttack
  if (!order || order.phase !== 'approach') return false
  const threat = findWaitAttackThreat(unit, state, mapGrid)
  if (threat) {
    launchWaitAttackEngagement(unit, threat, state)
    return true
  }
  if (!canQuadcopterWaitAttackAt(unit, order.tileX, order.tileY, mapGrid)) {
    clearQuadcopterWaitAttack(unit)
    return false
  }
  order.phase = 'landing'
  beginQuadcopterLanding(unit, { preserveWaitAttack: true })
  unit.quadcopterWaitAttack = order
  return true
}

import { TILE_SIZE } from '../config.js'
import { isQuadcopterLandingPoint } from './quadcopterShore.js'
import { isQuadcopterType } from '../production/aircraftProductionRules.js'

export const QUADCOPTER_BATTERY_DISTANCE = 200 * TILE_SIZE
export const QUADCOPTER_FLIGHT_ALTITUDE = 35
const LANDING_DURATION_MS = 320

export function getQuadcopterBattery(unit) {
  return unit.quadcopterBattery ?? QUADCOPTER_BATTERY_DISTANCE
}

export function canQuadcopterFly(unit) {
  return Boolean(unit && unit.flightState !== 'grounded' && unit.flightState !== 'landing' && getQuadcopterBattery(unit) > 0)
}

export function canOrderQuadcopter(unit) {
  return canQuadcopterFly(unit) && !unit.quadcopterDiversion
}

export function getQuadcopterBatteryPercent(unit) {
  return Math.ceil(100 * getQuadcopterBattery(unit) / QUADCOPTER_BATTERY_DISTANCE)
}

export function clearQuadcopterOrders(unit) {
  unit.quadcopterManualWait = false
  if (unit.quadcopterWaitAttack) unit.quadcopterWaitAttack = null
  unit.moveTarget = null
  unit.scoutSupplyOrder = null
  unit.quadcopterStrikeOrder = null
  unit.quadcopterRechargeOrder = null
  unit.quadcopterDiversion = null
  unit.patrol = null
  unit.target = null
  unit.attackTarget = null
  unit.currentCommand = null
  if (unit.path) unit.path.length = 0
  if (unit.commandQueue) unit.commandQueue.length = 0
}

// Charge actual horizontal travel only; begin an in-place descent on depletion.
export function spendQuadcopterTravel(unit, distance) {
  unit.quadcopterBattery = Math.max(0, getQuadcopterBattery(unit) - distance)
  if (unit.quadcopterBattery > 0) return
  beginQuadcopterLanding(unit)
}

export function beginQuadcopterLanding(unit, { preserveWaitAttack = false } = {}) {
  const waitAttack = preserveWaitAttack ? unit.quadcopterWaitAttack : null
  clearQuadcopterOrders(unit)
  if (waitAttack) unit.quadcopterWaitAttack = waitAttack
  unit.flightState = 'landing'
  unit.quadcopterLandingMs = LANDING_DURATION_MS
  unit.groundedOccupancyApplied = false
}

export function advanceQuadcopterLanding(unit, deltaMs) {
  if (unit.flightState !== 'landing') return
  const remaining = Math.max(0, (unit.quadcopterLandingMs ?? LANDING_DURATION_MS) - deltaMs)
  unit.quadcopterLandingMs = remaining
  unit.altitude = QUADCOPTER_FLIGHT_ALTITUDE * remaining / LANDING_DURATION_MS
  if (remaining === 0) unit.flightState = 'grounded'
}

// Manual parking is a player-controlled game presentation state. No automated
// detection, selection, movement or responses are associated with it.
export function canParkQuadcopter(unit, mapGrid) {
  return Boolean(unit?.health > 0 && isQuadcopterType(unit.type) && !unit.quadRecoveryCarrierId && !unit.embarkedOnId &&
    canOrderQuadcopter(unit) && Number.isFinite(unit.x) && Number.isFinite(unit.y) &&
    isQuadcopterLandingPoint(mapGrid, unit.x, unit.y))
}

export function canResumeParkedQuadcopter(unit) {
  return Boolean(unit?.health > 0 && isQuadcopterType(unit.type) && !unit.quadRecoveryCarrierId && !unit.embarkedOnId &&
    unit.quadcopterManualWait === true && unit.flightState === 'grounded' && getQuadcopterBattery(unit) > 0)
}

export function parkQuadcopter(unit, mapGrid) {
  if (!canParkQuadcopter(unit, mapGrid)) return false
  beginQuadcopterLanding(unit)
  unit.quadcopterManualWait = true
  return true
}

export function resumeParkedQuadcopter(unit) {
  if (!canResumeParkedQuadcopter(unit)) return false
  clearQuadcopterOrders(unit)
  unit.flightState = 'airborne'
  unit.altitude = QUADCOPTER_FLIGHT_ALTITUDE
  unit.quadcopterLandingMs = null
  unit.quadcopterCharging = false
  return true
}

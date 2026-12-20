import { isQuadcopterType } from '../production/aircraftProductionRules.js'
export function isAirborneCombatTarget(target) {
  return Boolean(target?.c5Drop || (target && (
    isQuadcopterType(target.type) || target.type === 'apache' || target.type === 'f22Raptor' || target.type === 'f35' || target.type === 'c5Galaxy'
  ) && (target.type === 'c5Galaxy' ? target.altitude > 0 : target.flightState !== 'grounded')))
}

export function getAircraftAltitudeLift(target) {
  return isAirborneCombatTarget(target) && Number.isFinite(target.altitude) ? target.altitude * 0.4 : 0
}

export function isAntiAirWeapon(shooter) {
  return shooter?.type === 'rocketTurret' || shooter?.type === 'rocketTank' || shooter?.type === 'apache' ||
    shooter?.type === 'f22Raptor' || shooter?.type === 'destroyer'
}

// The light tank's game-only counter applies to quadcopters, not full-size aircraft.
export function canEngageAirborneTarget(shooter, target) {
  return isAntiAirWeapon(shooter) || (shooter?.type === 'lightTank' && isQuadcopterType(target?.type))
}

export function getQuadcopterDirectHitDamage(unit, projectile, damage) {
  if (!isQuadcopterType(unit?.type) || !(damage > 0)) return damage
  if (projectile?.projectileType === 'rocket') return Math.max(damage, unit.health)
  if (projectile?.quadCounterRound && unit.id === projectile.target?.id) return unit.maxHealth / 2
  return damage
}

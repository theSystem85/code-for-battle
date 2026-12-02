import { STANCE_PERK_ID } from '../perks/perkCatalog.js'
import { isPurchasedCommandPerkActive } from '../perks/perkState.js'

export const COMBAT_STANCES = Object.freeze({
  passive: 'Passive',
  flee: 'Flee to base on attack',
  returnFire: 'Hold position and fire back',
  pursueAttacker: 'Fire back and chase attacker',
  engage: 'Attack enemies in range',
  pursueEnemies: 'Attack enemies in range and chase'
})

const COMBAT_TYPES = new Set([
  'tank', 'tank_v1', 'tank-v2', 'tank-v3', 'lightTank', 'rocketTank', 'howitzer',
  'apache', 'f22Raptor', 'f35', 'destroyer', 'battleship', 'submarine', 'aircraftCarrier'
])

export function canSetCombatStance(unit) {
  return unit?.health > 0 && !unit.isBuilding && COMBAT_TYPES.has(unit.type)
}

export function canUseCombatStances(owner) {
  return isPurchasedCommandPerkActive(owner, STANCE_PERK_ID)
}

export function activeCombatStance(unit) {
  return Object.hasOwn(COMBAT_STANCES, unit.combatStance) && canUseCombatStances(unit.owner) ? unit.combatStance : null
}

export function isStanceTarget(unit) {
  return unit.stanceTargetId != null && unit.stanceTargetId === unit.target?.id
}

export function isHoldingStance(unit) {
  return isStanceTarget(unit) && (unit.combatStance === 'returnFire' || unit.combatStance === 'engage')
}

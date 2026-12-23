import { isQuadcopterType } from '../production/aircraftProductionRules.js'
import { isCrewlessOffline, isCrewlessUpgrading } from './crewlessRetrofits.js'
import { clearTankerKamikazeState } from './tankerTruckUtils.js'
import { areAllied } from './diplomacy.js'
import { activeCombatStance } from './combatStanceState.js'
// unitCombat.js - Handles all unit combat and targeting logic
import { logPerformance } from '../performanceUtils.js'
import { gameState } from '../gameState.js'
import { handleTeslaEffects, processAttackQueue, updateGuardTargeting } from './unitCombat/combatState.js'
import { updateTankCombat, updateTankV2Combat, updateTankV3Combat, updateRocketTankCombat } from './unitCombat/tankCombat.js'
import { updateApacheCombat, updateF35Combat } from './unitCombat/apacheCombat.js'
import { updateHowitzerCombat } from './unitCombat/howitzerCombat.js'
import { updateDestroyerAirDefence, isAirDefenceTarget } from './unitCombat/destroyerCombat.js'
import { rebuildOwnerUnitIndex } from './unitOwnerIndex.js'
import { updateZippoCombat } from './zippoCombat.js'
import { canUnitTargetEntity } from './unitCombat/combatHelpers.js'

const airborneTargets = []

/**
 * Clean up attack group targets that have been destroyed
 */
export function cleanupAttackGroupTargets() {
  if (gameState.attackGroupTargets && gameState.attackGroupTargets.length > 0) {
    gameState.attackGroupTargets = gameState.attackGroupTargets.filter(target =>
      target && target.health > 0
    )
  }
}

/**
 * Updates unit combat behavior including targeting and shooting
 */
export const updateUnitCombat = logPerformance(function updateUnitCombat(units, bullets, mapGrid, gameState, now) {
  rebuildOwnerUnitIndex(units)
  const occupancyMap = gameState.occupancyMap

  // One shared list per combat pass; never scan all units per destroyer.
  airborneTargets.length = 0
  for (const candidate of units) {
    if (isAirDefenceTarget(candidate)) airborneTargets.push(candidate)
  }

  units.forEach(unit => {
    if (!unit || unit.health <= 0 || isCrewlessOffline(unit) || isCrewlessUpgrading(unit)) return
    if (unit.factoryExit || unit.aircraftDelivery || unit.type === 'c5Galaxy' || unit.c5Drop || unit.c5Boarding || unit.embarkedOnId || unit.carrierOperation || unit.transportTransfer) return

    // Skip if unit has no combat capabilities
    if (unit.type === 'harvester' || unit.type === 'rescueHelicopter' || isQuadcopterType(unit.type)) return

    // Handle status effects
    handleTeslaEffects(unit, now)

    if (unit.guardTarget && unit.guardOrderMode === 'follow') {
      unit.target = null
      return
    }

    if (unit.target && areAllied(gameState, unit.owner, unit.target.owner)) {
      unit.target = null
      unit.forcedAttack = false
      unit.burstState = null
      if (unit.type === 'tankerTruck') clearTankerKamikazeState(unit)
      if (!unit.isAirUnit && !unit.isNaval && !unit.moveOrderActive) {
        unit.path = []
        unit.moveTarget = null
      }
    }

    // Process attack queue for units with queued targets
    processAttackQueue(unit, units, mapGrid)

    updateGuardTargeting(unit, units)

    // Combat logic for different unit types
    if (unit.type === 'flareTank') {
      if (unit.target && !canUnitTargetEntity(unit, unit.target)) unit.target = null
      updateZippoCombat(unit, gameState, mapGrid)
    } else if (unit.type === 'tank' || unit.type === 'tank_v1' || unit.type === 'lightTank') {
      updateTankCombat(unit, units, bullets, mapGrid, now, occupancyMap)
    } else if (unit.type === 'tank-v2') {
      updateTankV2Combat(unit, units, bullets, mapGrid, now, occupancyMap)
    } else if (unit.type === 'tank-v3') {
      updateTankV3Combat(unit, units, bullets, mapGrid, now, occupancyMap)
    } else if (unit.type === 'rocketTank') {
      updateRocketTankCombat(unit, units, bullets, mapGrid, now, occupancyMap)
    } else if (unit.type === 'apache') {
      updateApacheCombat(unit, units, bullets, mapGrid, now, occupancyMap)
    } else if (unit.type === 'f22Raptor') {
      updateRocketTankCombat(unit, units, bullets, mapGrid, now, occupancyMap)
    } else if (unit.type === 'f35') {
      updateF35Combat(unit, units, bullets, mapGrid, now, occupancyMap)
    } else if (unit.type === 'destroyer') {
      const stance = activeCombatStance(unit)
      const airTarget = isAirDefenceTarget(unit.target)
      const targets = stance && !['engage', 'pursueEnemies'].includes(stance) ? null : airborneTargets
      updateDestroyerAirDefence(unit, targets, bullets, now, airTarget ? unit.target : null)
      // Air targets belong to the independent missile battery, not the cannon.
      if (airTarget && !stance) unit.target = null
      if (airTarget && stance) return
      updateTankCombat(unit, units, bullets, mapGrid, now, occupancyMap)
    } else if (unit.type === 'howitzer') {
      updateHowitzerCombat(unit, units, bullets, mapGrid, now, occupancyMap)
    }
  })
}, false)

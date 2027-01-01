// FEAT-e6a3c5c043fb65f9e0bc75478224f3d7 simulation tick for ammo production
import { gameState } from '../../gameState.js'
import { createAmmoEconomyState, restoreAmmoEconomy, tickAmmoBatches } from './economy.js'
import { ensureTruckCargo, loadTruckFromDepots, resupplyTargetFromTruck, transferTruckCargo } from './truck.js'
import { ensureTypedAmmo } from './typedAmmo.js'
import { updateSulfurHarvesters } from './sulfur.js'
import { getPlatformAmmoLoadout } from './mapping.js'

export function ensureAmmoEconomy(state = gameState) {
  // Missing economy on an already running or restored world keeps free resupply.
  if (!state.ammoEconomy) state.ammoEconomy = restoreAmmoEconomy(null)
  return state.ammoEconomy
}

export function usesTypedAmmoEconomy(state = gameState) {
  return Boolean(state?.ammoEconomy) && state.ammoEconomy.legacyFreeResupply !== true
}

export function initializeNewMatchAmmoEconomy(state = gameState) {
  state.ammoEconomy = createAmmoEconomyState()
  state.ammoEconomy.legacyFreeResupply = false
}

export function restoreMatchAmmoEconomy(saved, state = gameState) {
  state.ammoEconomy = restoreAmmoEconomy(saved)
}

export function updateAmmoProduction(units, buildings, mapGrid, deltaMs) {
  const economy = ensureAmmoEconomy(gameState)
  tickAmmoBatches(economy, buildings, deltaMs)
  updateSulfurHarvesters(units, buildings, mapGrid)

  for (const unit of units || []) {
    if (getPlatformAmmoLoadout(unit.type)) ensureTypedAmmo(unit)
    if (unit.type === 'ammunitionTruck' && usesTypedAmmoEconomy(gameState)) ensureTruckCargo(unit)
  }
  for (const building of buildings || []) {
    if (getPlatformAmmoLoadout(building.type)) ensureTypedAmmo(building)
    if (building.type === 'sulfurSilo') {
      if (!Number.isFinite(building.sulfurTnt)) building.sulfurTnt = 0
      if (!Number.isFinite(building.siloCapacityTnt)) building.siloCapacityTnt = 4000
    }
    if (building.type === 'ammunitionDepot' && !building.ammoStore) {
      building.ammoStore = {}
    }
  }

  if (economy.legacyFreeResupply) return

  let unitsById = null
  for (const truck of units || []) {
    if (truck.type !== 'ammunitionTruck' || truck.health <= 0) continue
    if (truck.ammoTransferTargetId) {
      if (!unitsById) {
        unitsById = new Map()
        for (const unit of units || []) unitsById.set(unit.id, unit)
      }
      const other = unitsById.get(truck.ammoTransferTargetId)
      if (other && other.type === 'ammunitionTruck') {
        const dist = Math.hypot((truck.tileX || 0) - (other.tileX || 0), (truck.tileY || 0) - (other.tileY || 0))
        if (dist <= 1.75) {
          transferTruckCargo(truck, other)
          truck.ammoTransferTargetId = null
        }
      } else {
        truck.ammoTransferTargetId = null
      }
    }
    const nearDepot = (buildings || []).some(building =>
      building.owner === truck.owner &&
      building.health > 0 &&
      (building.type === 'ammunitionDepot' || building.type === 'ammunitionFactory') &&
      Math.hypot((truck.tileX || 0) - building.x, (truck.tileY || 0) - building.y) <= 3
    )
    if (nearDepot && !(truck.movement && truck.movement.isMoving)) {
      loadTruckFromDepots(truck, buildings)
    }
  }
}

export function tryTypedTruckResupply(truck, target) {
  if (!truck || !target) return 0
  ensureTypedAmmo(target)
  return resupplyTargetFromTruck(truck, target)
}

export function assignTruckTransfer(fromTruck, toTruck) {
  if (!fromTruck || !toTruck) return false
  if (fromTruck.type !== 'ammunitionTruck' || toTruck.type !== 'ammunitionTruck') return false
  if (fromTruck.id === toTruck.id) return false
  fromTruck.ammoTransferTargetId = toTruck.id
  return true
}

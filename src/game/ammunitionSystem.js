import { isReturningForSupplies } from './serviceUnitIndex.js'
import { getAmmoCapacityKey, getAmmoCurrentKey } from '../utils/ammunition.js'
// Ammunition System Module - Handles ammunition resupply at factories and by supply trucks
import { TILE_SIZE, AMMO_RESUPPLY_TIME, AMMO_TRUCK_RANGE } from '../config.js'
import { logPerformance } from '../performanceUtils.js'
import { getServiceRadiusPixels } from '../utils/serviceRadius.js'
import { gameState } from '../gameState.js'
import { playVisiblePositionalSound } from '../audio/worldSound.js'
import { ensureTypedAmmo, refillTypedAmmo } from './ammoProduction/typedAmmo.js'
import { getPlatformAmmoLoadout } from './ammoProduction/mapping.js'
import { takeDepotAmmo } from './ammoProduction/economy.js'
import { ensureTruckCargo, loadTruckFromDepots, resupplyTargetFromTruck } from './ammoProduction/truck.js'

function usesTypedAmmoEconomy() {
  return Boolean(gameState.ammoEconomy) && gameState.ammoEconomy.legacyFreeResupply !== true
}
function normalizeServiceOwner(owner) {
  return owner === 'player' ? 'player1' : owner
}

function isAirborneServiceTarget(unit) {
  if (!unit) return false
  const isAirUnit = Boolean(unit.isAirUnit) || unit.type === 'apache' || unit.type === 'f35' || unit.type === 'f22Raptor'
  return isAirUnit && unit.flightState !== 'grounded'
}

function isEligibleFriendlyGroundServiceTarget(source, unit) {
  if (!source || !unit) return false
  return normalizeServiceOwner(source.owner) === normalizeServiceOwner(unit.owner) && !isAirborneServiceTarget(unit)
}

function isUnitWithinServiceRadius(unit, building) {
  if (!unit || !building) {
    return false
  }

  const serviceRadius = getServiceRadiusPixels(building)
  if (serviceRadius <= 0) {
    return false
  }

  const unitCenterX = (unit.x ?? unit.tileX * TILE_SIZE) + TILE_SIZE / 2
  const unitCenterY = (unit.y ?? unit.tileY * TILE_SIZE) + TILE_SIZE / 2
  const buildingCenterX = building.x * TILE_SIZE + (building.width * TILE_SIZE) / 2
  const buildingCenterY = building.y * TILE_SIZE + (building.height * TILE_SIZE) / 2

  return Math.hypot(unitCenterX - buildingCenterX, unitCenterY - buildingCenterY) <= serviceRadius
}

/**
 * Updates ammunition resupply logic for all units near ammunition factories or supply trucks
 * @param {Array} units - Array of unit objects
 * @param {Array} buildings - Array of building objects
 * @param {Object} gameState - Game state object
 * @param {number} delta - Time delta in milliseconds
 */
export const updateAmmunitionSystem = logPerformance(function(units, buildings, gameState, delta) {
  // Process ammunition factories
  const ammoFactories = buildings.filter(b => b.type === 'ammunitionFactory' && b.health > 0)
  ammoFactories.forEach(factory => {
    processAmmunitionResupply(factory, units, delta)
  })

  // Process ammunition supply trucks
  const ammoTrucks = units.filter(u => u.type === 'ammunitionTruck' && u.health > 0)
  ammoTrucks.forEach(truck => {
    processAmmunitionTruckResupply(truck, units, delta)
    // Reload ammunition truck at factories
    reloadAmmunitionTruck(truck, ammoFactories, delta)
  })
})

/**
 * Process ammunition resupply from a factory or building
 * @param {Object} source - The ammunition factory building
 * @param {Array} units - Array of unit objects
 * @param {number} delta - Time delta in milliseconds
 */
function processAmmunitionResupply(source, units, delta) {
  const serviceRadius = getServiceRadiusPixels(source)
  if (serviceRadius <= 0) return

  const centerX = source.x * TILE_SIZE + (source.width * TILE_SIZE) / 2
  const centerY = source.y * TILE_SIZE + (source.height * TILE_SIZE) / 2

  // Get power supply for the factory owner
  const powerSupply = source.owner === 'player' ? gameState.playerPowerSupply : gameState.enemyPowerSupply
  // If power is insufficient, resupply takes 2x longer (same as harvester unload time)
  const powerMultiplier = powerSupply < 0 ? 2 : 1

  units.forEach(unit => {
    // Only resupply units with ammunition system
    if (typeof unit[getAmmoCapacityKey(unit)] !== 'number' || unit.health <= 0) return
    if (!isEligibleFriendlyGroundServiceTarget(source, unit)) return

    const unitCenterX = (unit.x ?? unit.tileX * TILE_SIZE) + TILE_SIZE / 2
    const unitCenterY = (unit.y ?? unit.tileY * TILE_SIZE) + TILE_SIZE / 2
    const distance = Math.hypot(unitCenterX - centerX, unitCenterY - centerY)
    const inArea = distance <= serviceRadius

    const stationary = !(unit.movement && unit.movement.isMoving)

    const maxAmmo = unit[getAmmoCapacityKey(unit)]
    const currentAmmo = unit[getAmmoCurrentKey(unit)]

    if (inArea && stationary) {
      if (currentAmmo < maxAmmo) {
        const baseRefillRate = maxAmmo / AMMO_RESUPPLY_TIME
        const refillRate = baseRefillRate / powerMultiplier
        if (usesTypedAmmoEconomy()) {
          applyTypedFactoryResupply(unit, refillRate * delta, delta, unitCenterX, unitCenterY, source.owner)
        } else {
          applyAmmoResupply(unit, currentAmmo, maxAmmo, refillRate * delta, delta, unitCenterX, unitCenterY)
        }
      } else {
        unit.ammoRefillTimer = 0
        unit.resupplyingAmmo = false
      }
    } else {
      unit.ammoRefillTimer = 0
      unit.resupplyingAmmo = false
    }
  })
}

function applyTypedFactoryResupply(unit, transfer, delta, centerX, centerY, owner) {
  ensureTypedAmmo(unit)
  const loadout = getPlatformAmmoLoadout(unit.type)
  if (!loadout) return
  let remaining = Math.max(0, transfer)
  let gained = 0
  for (const slot of loadout) {
    if (remaining <= 0) break
    const have = unit.typedAmmo[slot.type] || 0
    const need = Math.max(0, slot.capacity - have)
    const want = Math.min(need, remaining)
    if (want <= 0) continue
    const taken = takeDepotAmmo(gameState.buildings, owner, slot.type, Math.max(1, Math.floor(want) || (want > 0 ? 1 : 0)))
    if (taken <= 0) continue
    gained += refillTypedAmmo(unit, slot.type, taken)
    remaining -= taken
  }
  if (gained > 0) {
    unit.resupplyingAmmo = true
    unit.ammoRefillTimer = (unit.ammoRefillTimer || 0) + delta
    const maxAmmo = unit[getAmmoCapacityKey(unit)]
    const currentAmmo = unit[getAmmoCurrentKey(unit)]
    if (currentAmmo === maxAmmo) {
      playVisiblePositionalSound('ammoReloadClunk', centerX, centerY, 0.65, unit.owner)
    }
  }
}

function applyAmmoResupply(unit, currentAmmo, maxAmmo, transfer, delta, centerX, centerY) {
  const updatedAmmo = Math.min(maxAmmo, currentAmmo + transfer)
  unit.resupplyingAmmo = true
  unit.ammoRefillTimer = (unit.ammoRefillTimer || 0) + delta
  unit[getAmmoCurrentKey(unit)] = updatedAmmo
  // Other sources can clear resupplyingAmmo during the same tick. Play the
  // clunk only when the magazine actually transitions to full.
  if (updatedAmmo === maxAmmo) {
    playVisiblePositionalSound('ammoReloadClunk', centerX, centerY, 0.65, unit.owner)
  }
}

/**
 * Process ammunition resupply from an ammunition supply truck
 * @param {Object} truck - The ammunition supply truck unit
 * @param {Array} units - Array of unit objects
 * @param {number} delta - Time delta in milliseconds
 */
function processAmmunitionTruckResupply(truck, units, delta) {
  if (usesTypedAmmoEconomy()) ensureTruckCargo(truck)
  if (truck.ammoCargo <= 0 || isReturningForSupplies(truck)) return

  const truckCenterX = truck.x + TILE_SIZE / 2
  const truckCenterY = truck.y + TILE_SIZE / 2
  const range = AMMO_TRUCK_RANGE * TILE_SIZE

  units.forEach(unit => {
    // Only resupply units with ammunition system (not the truck itself or other supply units)
    if (typeof unit[getAmmoCapacityKey(unit)] !== 'number' || unit.health <= 0 || unit.id === truck.id) return
    if (unit.type === 'ammunitionTruck') return // Don't resupply other ammo trucks
    if (!isEligibleFriendlyGroundServiceTarget(truck, unit)) return

    const unitCenterX = unit.x + TILE_SIZE / 2
    const unitCenterY = unit.y + TILE_SIZE / 2
    const distance = Math.hypot(unitCenterX - truckCenterX, unitCenterY - truckCenterY)
    const inRange = distance <= range

    const stationary = !(unit.movement && unit.movement.isMoving)

    const maxAmmo = unit[getAmmoCapacityKey(unit)]
    const currentAmmo = unit[getAmmoCurrentKey(unit)]

    if (inRange && stationary && currentAmmo < maxAmmo && truck.ammoCargo > 0) {
      const refillRate = maxAmmo / AMMO_RESUPPLY_TIME
      const ammoNeeded = (refillRate * delta)
      if (usesTypedAmmoEconomy()) {
        const before = truck.ammoCargo
        resupplyTargetFromTruck(truck, unit)
        if (truck.ammoCargo < before) {
          unit.resupplyingAmmo = true
          unit.ammoRefillTimer = (unit.ammoRefillTimer || 0) + delta
        }
      } else {
        const ammoToTransfer = Math.min(ammoNeeded, truck.ammoCargo, maxAmmo - currentAmmo)
        applyAmmoResupply(unit, currentAmmo, maxAmmo, ammoToTransfer, delta, unitCenterX, unitCenterY)
        truck.ammoCargo = Math.max(0, truck.ammoCargo - ammoToTransfer)
      }
    } else if (!inRange || !stationary) {
      if (unit.resupplyingAmmo) {
        unit.ammoRefillTimer = 0
        unit.resupplyingAmmo = false
      }
    }
  })
}

/**
 * Reload ammunition supply truck's cargo at an ammunition factory
 * @param {Object} truck - The ammunition supply truck unit
 * @param {Array} factories - Array of ammunition factory buildings
 * @param {number} delta - Time delta in milliseconds
 */
function reloadAmmunitionTruck(truck, factories, delta) {
  if (usesTypedAmmoEconomy()) {
    ensureTruckCargo(truck)
    const stationary = !(truck.movement && truck.movement.isMoving)
    const nearSupply = (gameState.buildings || []).some(building =>
      building.owner === truck.owner &&
      building.health > 0 &&
      (building.type === 'ammunitionDepot' || building.type === 'ammunitionFactory') &&
      isUnitWithinServiceRadius(truck, building)
    )
    if (nearSupply && stationary) {
      truck.reloadingAmmo = true
      loadTruckFromDepots(truck, gameState.buildings)
    } else {
      truck.reloadingAmmo = false
    }
    return
  }
  if (truck.ammoCargo >= truck.maxAmmoCargo) {
    truck.reloadingAmmo = false
    truck.ammoReloadTimer = 0
    if (truck.ammoReloadTargetId) {
      truck.ammoReloadTargetId = null
    }
    return
  }

  const stationary = !(truck.movement && truck.movement.isMoving)

  for (const factory of factories) {
    if (factory.health <= 0) continue

    const inRange = isUnitWithinServiceRadius(truck, factory)

    if (inRange && stationary) {
      if (!truck.reloadingAmmo) {
        truck.reloadingAmmo = true
      }

      const reloadRate = truck.maxAmmoCargo / (AMMO_RESUPPLY_TIME * 1.4) // Slightly slower reload (10s)
      truck.ammoReloadTimer = (truck.ammoReloadTimer || 0) + delta
      truck.ammoCargo = Math.min(truck.maxAmmoCargo, truck.ammoCargo + reloadRate * delta)
      if (truck.ammoReloadTargetId && truck.ammoReloadTargetId !== factory.id) {
        truck.ammoReloadTargetId = factory.id
      } else if (!truck.ammoReloadTargetId) {
        truck.ammoReloadTargetId = factory.id
      }
      return // Only reload from one factory at a time
    }
  }

  // If not in range of any factory, stop reloading
  truck.reloadingAmmo = false
  truck.ammoReloadTimer = 0
}

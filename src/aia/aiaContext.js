// Bounded aggregate context builder for AIA model requests.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// The model receives ONLY aggregate own-economy facts, ordinary
// building/service counts and benign progress deltas. No entity ids, no
// coordinates, no opponent state, no tactical detail is ever placed into a
// context object. All counts are own-party only and filtered through the
// finite whitelists below.

import { resolveAiaOwnParty, resolveAiaOwnPowerNet } from './aiaUnlock.js'

/** Ordinary infrastructure the assistant may summarise. */
export const AIA_CONTEXT_BUILDING_TYPES = Object.freeze([
  'powerPlant',
  'oreRefinery',
  'gasStation',
  'hospital',
  'fireDepartment',
  'vehicleWorkshop',
  'aiCenter'
])

/** Ordinary economy/service ground vehicles the assistant may summarise. */
export const AIA_CONTEXT_UNIT_TYPES = Object.freeze([
  'harvester',
  'ambulance',
  'fireEngine',
  'tankerTruck'
])

const LOW_FUEL_RATIO = 0.75

function countBuildings(state, ownPartyId, type) {
  const buildings = Array.isArray(state?.buildings) ? state.buildings : []
  let count = 0
  for (const building of buildings) {
    if (!building || building.type !== type) continue
    if ((building.owner === 'player' ? 'player1' : building.owner) !== ownPartyId) continue
    if (!(building.health > 0) || building.constructionFinished === false) continue
    count += 1
  }
  return count
}

function ownUnits(state, ownPartyId, suppliedUnits) {
  const units = Array.isArray(suppliedUnits) ? suppliedUnits : Array.isArray(state?.units) ? state.units : []
  const result = []
  for (const unit of units) {
    if (!unit || !(unit.health > 0) || unit.isBuilding) continue
    if ((unit.owner === 'player' ? 'player1' : unit.owner) !== ownPartyId) continue
    result.push(unit)
  }
  return result
}

function countQueuedBuildings(productionQueue) {
  const queued = Object.create(null)
  const items = Array.isArray(productionQueue?.buildingItems) ? productionQueue.buildingItems : []
  for (const item of items) {
    const type = item?.type
    if (!AIA_CONTEXT_BUILDING_TYPES.includes(type)) continue
    queued[type] = (queued[type] || 0) + 1
  }
  return queued
}

/**
 * Build the sanitized aggregate snapshot sent to the model (and reused for
 * local commentary composition). Pure function of the given state.
 *
 * @param {object} state game state (read-only)
 * @param {{ productionQueue?: object|null }} [options]
 */
export function buildAiaContext(state, options = {}) {
  const ownPartyId = resolveAiaOwnParty(state) || 'player1'

  const buildings = Object.create(null)
  for (const type of AIA_CONTEXT_BUILDING_TYPES) {
    buildings[type] = countBuildings(state, ownPartyId, type)
  }

  const units = ownUnits(state, ownPartyId, options.units)
  const unitCounts = Object.create(null)
  let damagedServiceVehicles = 0
  let lowFuelServiceVehicles = 0
  for (const type of AIA_CONTEXT_UNIT_TYPES) unitCounts[type] = 0
  for (const unit of units) {
    if (!AIA_CONTEXT_UNIT_TYPES.includes(unit.type)) continue
    unitCounts[unit.type] += 1
    if (Number.isFinite(unit.maxHealth) && unit.health < unit.maxHealth) damagedServiceVehicles += 1
    if (Number.isFinite(unit.maxGas) && Number.isFinite(unit.gas) && unit.gas < unit.maxGas * LOW_FUEL_RATIO) {
      lowFuelServiceVehicles += 1
    }
  }

  const net = resolveAiaOwnPowerNet(state, ownPartyId)
  const production = Number.isFinite(state?.playerTotalPowerProduction) ? state.playerTotalPowerProduction : 0
  const consumption = Number.isFinite(state?.playerPowerConsumption) ? state.playerPowerConsumption : 0

  const productionQueue = options.productionQueue || null
  const currentBuildingType = productionQueue?.currentBuilding?.type
  const queued = countQueuedBuildings(productionQueue)

  return {
    partyId: ownPartyId,
    money: Math.max(0, Math.floor(Number(state?.money) || 0)),
    power: {
      net,
      production,
      consumption,
      lowEnergy: state?.lowEnergyMode === true || net < 0
    },
    buildings,
    units: unitCounts,
    service: {
      vehicles: AIA_CONTEXT_UNIT_TYPES.reduce((sum, type) => sum + unitCounts[type], 0),
      damagedVehicles: damagedServiceVehicles,
      lowFuelVehicles: lowFuelServiceVehicles
    },
    queue: {
      currentBuilding: AIA_CONTEXT_BUILDING_TYPES.includes(currentBuildingType) ? currentBuildingType : null,
      queued,
      readyToPlace: Array.isArray(productionQueue?.completedBuildings) ? productionQueue.completedBuildings.length : 0
    },
    aiCenter: {
      count: buildings.aiCenter,
      powered: buildings.aiCenter > 0 && !state?.lowEnergyMode && net >= 0
    }
  }
}

/**
 * Benign progress delta between two context snapshots: per-type building and
 * unit count increases plus the money change. Used as "prior benign progress"
 * for the next model turn and for local "what went well" commentary. No ids,
 * positions or opponent data can appear because both inputs are aggregates.
 */
export function diffAiaContexts(previous, next) {
  if (!previous || !next) return null
  const buildings = []
  for (const type of AIA_CONTEXT_BUILDING_TYPES) {
    const delta = (next.buildings?.[type] || 0) - (previous.buildings?.[type] || 0)
    if (delta > 0) buildings.push({ type, delta })
  }
  const units = []
  for (const type of AIA_CONTEXT_UNIT_TYPES) {
    const delta = (next.units?.[type] || 0) - (previous.units?.[type] || 0)
    if (delta > 0) units.push({ type, delta })
  }
  return {
    buildings,
    units,
    moneyDelta: next.money - previous.money
  }
}

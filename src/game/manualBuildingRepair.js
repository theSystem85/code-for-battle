import { buildingData, calculateRepairCost } from '../buildings.js'
import { BUILDING_REPAIR_COOLDOWN_MS } from './buildingRepairStatus.js'

// FEAT-97500bf4401d44fb8d764d75689e66c7 — a remote human manual repair
// enters the same cooldown/deferred repair system, without granting automation.
// This helper is run on the authoritative host; the existing update loop bills
// the building owner's economy, not the host's local player.
export function queueManualBuildingRepair(state, building, owner, now, { replay = false } = {}) {
  if (!building || typeof owner !== 'string' || building.owner !== owner || !state.buildings?.includes(building) ||
    (!replay && (state.gamePaused || state.replayMode || state.mapEditMode || state.gameOver)) ||
    building.isBeingSold || building.type === 'concreteWall' || !Number.isFinite(building.health) || !Number.isFinite(building.maxHealth) ||
    building.health <= 0 || building.health >= building.maxHealth || !(buildingData[building.type]?.cost > 0) ||
    state.buildingsUnderRepair?.some(item => item.building === building) || state.buildingsAwaitingRepair?.some(item => item.building === building)) return false
  const repairCost = calculateRepairCost(building)
  if (!Number.isFinite(repairCost) || repairCost < 0 || !Number.isFinite(now)) return false
  state.buildingsAwaitingRepair ||= []
  state.buildingsAwaitingRepair.push({ building, repairCost, healthToRepair: building.maxHealth - building.health,
    lastAttackedTime: Number.isFinite(building.lastAttackedTime) ? building.lastAttackedTime : now - BUILDING_REPAIR_COOLDOWN_MS,
    isFactory: false, initiatedByAI: false })
  return true
}

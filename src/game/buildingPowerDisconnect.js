import { canCommandPolicy } from '../policies/policyStore.js'
import { ORDINARY_CIVILIAN_BUILDING_TYPES } from '../planning/ordinaryBlueprintPolicy.js'
import { playSound } from '../sound.js'
import { showNotification } from '../ui/notifications.js'

export { ORDINARY_CIVILIAN_BUILDING_TYPES }

export function isPowerDisconnectEligible(building) {
  // FEAT-9c1a1d9c6dbf45d3a0682e876792488a: grid eligibility is independent
  // of construction blueprint scope and of the numeric MW contribution.
  // All real map buildings carry isBuilding=true at creation/load/sync.
  // Keep the original ordinary types as a legacy-record fallback.
  return Boolean(building?.type && (building.isBuilding === true ||
    ORDINARY_CIVILIAN_BUILDING_TYPES.includes(building.type)) &&
    building.type !== 'street' && building.type !== 'concreteWall')
}

export function canToggleBuildingPowerDisconnect(building, owner) {
  if (!building || !isPowerDisconnectEligible(building)) return false
  if (!canCommandPolicy(owner, building.owner)) return false
  if (building.health <= 0 || building.isBeingSold || building.constructionFinished === false) return false
  return true
}

/** Ordinary civilian buildings provide grid/services only while operational. */
export function isOrdinaryCivilianBuildingOperational(building) {
  if (!isPowerDisconnectEligible(building)) return true
  if (building.health <= 0 || building.isBeingSold) return false
  if (building.powerDisconnected && building.constructionFinished !== false) return false
  return true
}

// Tell ordinary production queues when the existing service site(s) are
// deliberately offline, rather than destroyed or absent. Existing cancellation
// and destruction semantics remain distinct.
export function areOwnedFacilitiesDisconnected(buildings, owner, type) {
  let found = false
  for (const building of buildings || []) {
    if (building?.type !== type || building.owner !== owner || building.health <= 0 ||
        building.isBeingSold || building.constructionFinished === false) continue
    if (building.powerDisconnected !== true) return false
    found = true
  }
  return found
}

export function effectiveBuildingGridPower(building) {
  if (!building?.owner || building.health <= 0 || building.isBeingSold) {
    return 0
  }
  if (building.powerDisconnected && building.constructionFinished !== false) return 0
  return Number.isFinite(building.power) ? building.power : 0
}

export function syncBuildingPowerRuntimeFlags(building) {
  if (!isPowerDisconnectEligible(building)) return
  // Preserve other existing runtime flags for newly eligible buildings that
  // have never been switched. Only explicit disconnect state owns these flags.
  if (!ORDINARY_CIVILIAN_BUILDING_TYPES.includes(building.type) &&
      typeof building.powerDisconnected !== 'boolean') return
  const operational = isOrdinaryCivilianBuildingOperational(building)
  building.powered = operational
  building.isPowered = operational
  if (building.powerDisconnected) {
    building.lowPower = false
  }
}

export function syncAllBuildingPowerRuntimeFlags(buildings = []) {
  for (const building of buildings) {
    syncBuildingPowerRuntimeFlags(building)
  }
}

export function applyLocalBuildingPowerDisconnect(building, owner, state, { notify = true } = {}) {
  if (!canToggleBuildingPowerDisconnect(building, owner)) return false
  building.powerDisconnected = !building.powerDisconnected
  if (building.type === 'civilianReceiverStation') state.pendingButtonUpdate = true
  syncBuildingPowerRuntimeFlags(building)
  if (notify && canCommandPolicy(owner, state.humanPlayer)) {
    playSound(building.powerDisconnected ? 'uiToggleOff' : 'uiToggleOn', 0.9)
    showNotification(
      building.powerDisconnected
        ? 'Building power disconnected.'
        : 'Building power restored.'
    )
  }
  return true
}

export function applyRemoteBuildingPowerDisconnect(building, disconnected) {
  if (!building || !isPowerDisconnectEligible(building)) return false
  building.powerDisconnected = Boolean(disconnected)
  syncBuildingPowerRuntimeFlags(building)
  return true
}

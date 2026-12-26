import { canCommandPolicy } from '../policies/policyStore.js'
import { ORDINARY_CIVILIAN_BUILDING_TYPES } from '../planning/ordinaryBlueprintPolicy.js'
import { playSound } from '../sound.js'
import { showNotification } from '../ui/notifications.js'

export { ORDINARY_CIVILIAN_BUILDING_TYPES }

export function isPowerDisconnectEligible(building) {
  return Boolean(building?.type && ORDINARY_CIVILIAN_BUILDING_TYPES.includes(building.type))
}

export function canToggleBuildingPowerDisconnect(building, owner, state) {
  if (!building || !isPowerDisconnectEligible(building)) return false
  if (!canCommandPolicy(owner, building.owner)) return false
  if (building.health <= 0 || building.isBeingSold || building.constructionFinished === false) return false
  if (state?.factories?.some(factory => factory === building)) return false
  return true
}

/** Ordinary civilian buildings provide grid/services only while operational. */
export function isOrdinaryCivilianBuildingOperational(building) {
  if (!isPowerDisconnectEligible(building)) return true
  if (building.health <= 0 || building.isBeingSold) return false
  if (building.powerDisconnected && building.constructionFinished !== false) return false
  return true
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
  if (!canToggleBuildingPowerDisconnect(building, owner, state)) return false
  building.powerDisconnected = !building.powerDisconnected
  syncBuildingPowerRuntimeFlags(building)
  if (notify && canCommandPolicy(owner, state.humanPlayer)) {
    playSound(building.powerDisconnected ? 'uiToggleOff' : 'uiToggleOn', 0.9)
    showNotification(
      building.powerDisconnected
        ? 'Building power disconnected. Ordinary services are offline.'
        : 'Building power restored. Ordinary services resumed.'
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

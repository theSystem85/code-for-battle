import { TILE_SIZE } from '../config.js'
import { getHelipadLandingCenter } from '../utils/helipadUtils.js'
import { getHospitalLandingCenter } from '../utils/hospitalLandingUtils.js'
import { projectBuildingSourcePoint } from '../rendering/buildingPerspective.js'
import { isOrdinaryLocalGameScope } from './scopedProductionLedger.js'
import { isMultiplayerActive } from '../pwa/liveUpdate.js'

export const rescueFacilityTypes = new Set(['hospital', 'helipad', 'vehicleWorkshop'])
const ownerKey = owner => owner === 'player' ? 'player1' : owner

export function isLocalRescueFacilityScope(state) {
  if (isOrdinaryLocalGameScope(state)) return true
  const session = state?.multiplayerSession
  if (!state || isMultiplayerActive(state) || state.replayMode || state.replay?.recordingActive || state.mapEditMode || state.isSpectator ||
    !Array.isArray(state.partyStates) || (session && (session.localRole !== 'host' || session.isRemote || session.status !== 'idle'))) return false
  const own = state.partyStates.find(p => p.partyId === state.humanPlayer)
  return own?.aiActive === false && !own.localAutomationEnabled && !own.llmControlled && typeof own.owner === 'string' && own.owner && own.owner !== 'AI' &&
    state.partyStates.every(p => p.partyId === state.humanPlayer || (p.owner === 'AI' && p.aiActive === true && p.lastConnectedAt == null && !p.localAutomationEnabled && !p.llmControlled))
}

export function isRescueFacility(building, owner) {
  return Boolean(rescueFacilityTypes.has(building?.type) && ownerKey(building.owner) === ownerKey(owner) && building.id && building.health > 0 &&
    building.constructionFinished !== false && !building.powerDisconnected && !building.isBeingSold && !building.destroyed && building.powered !== false && building.isPowered !== false && !building.lowPower)
}

export function getRescueFacilityCenter(building) {
  if (building?.type === 'hospital') return getHospitalLandingCenter(building)
  if (building?.type === 'helipad') return getHelipadLandingCenter(building)
  if (building?.type !== 'vehicleWorkshop' || building.width !== 3 || building.height !== 3) return null
  // Same measured painted lift source point used by the ordinary ground workshop.
  const p = projectBuildingSourcePoint('vehicleWorkshop', building.width * TILE_SIZE, building.height * TILE_SIZE, 95, 106)
  return { x: building.x * TILE_SIZE + p.x, y: building.y * TILE_SIZE + p.y }
}

export function isRescueParkedAtFacility(unit, building) {
  if (unit?.type !== 'rescueHelicopter' || unit.health <= 0 || unit.flightState !== 'grounded' || !unit.groundedOccupancyApplied) return false
  const pad = getRescueFacilityCenter(building)
  return Boolean(pad && Math.hypot(unit.x + TILE_SIZE / 2 - pad.x, unit.y + TILE_SIZE / 2 - pad.y) < 1)
}

export function hasOrdinaryRescueOnWorkshop(building, units) {
  return (units || []).some(unit => isRescueParkedAtFacility(unit, building))
}

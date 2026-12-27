import { isOrdinaryLocalGameScope } from '../game/scopedProductionLedger.js'
import { isMultiplayerActive } from '../pwa/liveUpdate.js'
import { isOrdinaryWorkshopEligible, requestOrdinaryWorkshopService, cancelOrdinaryWorkshopService } from '../game/ordinaryWorkshopLift.js'
import { isOrdinaryCivilianBuildingOperational } from '../game/buildingPowerDisconnect.js'

const ordinaryGround = new Set(['harvester', 'ambulance', 'fireEngine', 'tankerTruck', 'recoveryTank'])
const usableUnit = (unit, state) => ordinaryGround.has(unit?.type) && unit.owner === state.humanPlayer &&
  unit.health > 0 && !unit.isBuilding && !unit.embarkedOnId && !unit.transportOperation && !unit.factoryExit && !unit.remoteControlActive

export function localVoiceServiceScope(state) {
  return Boolean(state?.gameStarted && !state.gameOver && !state.gamePaused && !state.localPlayerDefeated &&
    !state.mapEditMode && !state.replayMode && !state.isSpectator && !isMultiplayerActive(state) && isOrdinaryLocalGameScope(state))
}

export function eligibleVoiceSelection(state, selection, units) {
  if (!localVoiceServiceScope(state) || !Array.isArray(selection) || !selection.length || !Array.isArray(units)) return []
  // A mixed selection is not silently narrowed. No other unit classes or party are dispatched.
  return selection.every(unit => units.includes(unit) && usableUnit(unit, state)) ? [...new Set(selection)] : []
}

function nearest(list, unit) {
  return list.reduce((best, item) => {
    const distance = item => Math.hypot((item.tileX ?? item.x) - unit.tileX, (item.tileY ?? item.y) - unit.tileY)
    return !best || distance(item) < distance(best) ? item : best
  }, null)
}

function ordinaryFacilities(state, type) {
  return (state.buildings || []).filter(building => building.type === type && building.owner === state.humanPlayer &&
    building.health > 0 && building.constructionFinished !== false && !building.isBeingSold &&
    isOrdinaryCivilianBuildingOperational(building))
}

export function runOrdinaryServiceAction(id, state, selected, units, handler) {
  const selection = eligibleVoiceSelection(state, selected, units)
  if (!selection.length) return 'Select only your ordinary ground service vehicles in local play'
  let requested = 0
  if (id === 'cancel-workshop-service') {
    for (const unit of selection) if (cancelOrdinaryWorkshopService(unit)) requested++
    return requested ? 'Workshop service cancellation requested' : 'No workshop service to cancel'
  }
  if (id === 'return-workshop') {
    for (const unit of selection) {
      if (!(unit.health < unit.maxHealth)) continue
      const facility = nearest(ordinaryFacilities(state, 'vehicleWorkshop').filter(b => isOrdinaryWorkshopEligible(unit, b, state)), unit)
      if (facility && requestOrdinaryWorkshopService(unit, facility, state, null, { x: unit.tileX, y: unit.tileY })) requested++
    }
    return requested ? 'Workshop repair requested' : 'No eligible workshop repair'
  }
  if (id === 'return-gas' || id === 'return-hospital') {
    const type = id === 'return-gas' ? 'gasStation' : 'hospital'
    const method = id === 'return-gas' ? 'handleGasStationRefillCommand' : 'handleAmbulanceRefillCommand'
    if (typeof handler?.[method] !== 'function') return 'Service unavailable'
    for (const unit of selection) {
      if (id === 'return-gas' ? !(typeof unit.maxGas === 'number' && unit.gas < unit.maxGas * 0.75) : !(unit.type === 'ambulance' && unit.medics < 4)) continue
      const facility = nearest(ordinaryFacilities(state, type), unit)
      if (!facility) continue
      handler[method]([unit], facility, state.mapGrid)
      requested++
    }
    return requested ? 'Facility service requested' : 'No eligible facility refill'
  }
  const providerType = ({ 'request-fuel': 'tankerTruck', 'request-crew': 'ambulance', 'request-repair': 'recoveryTank' })[id]
  if (!providerType || typeof handler?.handleServiceProviderRequest !== 'function') return 'Service unavailable'
  for (const unit of selection) {
    const provider = nearest(units.filter(candidate => candidate !== unit && candidate.type === providerType && usableUnit(candidate, state)), unit)
    if (provider && handler.handleServiceProviderRequest(provider, [unit], state.mapGrid)) requested++
  }
  return requested ? 'Ordinary service requested' : 'No available service provider'
}

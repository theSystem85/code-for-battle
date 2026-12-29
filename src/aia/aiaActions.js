// AIA click-time action execution.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// Every offered option is executed only after the player explicitly clicks
// it, and every click revalidates the CURRENT state: session support, own
// ownership, building/service eligibility, power, queue and funds. Actions
// dispatch through the EXISTING ordinary UI handlers (production button
// activation event, benign camera focus, ordinary workshop
// service requests, gas station refill handler, settings modal). No movement,
// weapon, combat or target-selection orders exist here, and nothing is
// executed without the player's click.

import { gameState as fallbackGameState } from '../gameState.js'
import { getAiaAction, isAiaActionId } from './aiaCatalog.js'
import { AIA_CONTEXT_BUILDING_TYPES, AIA_CONTEXT_UNIT_TYPES } from './aiaContext.js'
import { resolveAiaSessionBlock, AIA_SESSION_BLOCK } from './aiaSession.js'
import { evaluateAiaUnlock, normalizeAiaOwner, resolveAiaOwnParty } from './aiaUnlock.js'
import { isOrdinaryCivilianBuildingOperational } from '../game/buildingPowerDisconnect.js'
import { isOrdinaryWorkshopEligible, requestOrdinaryWorkshopService } from '../game/ordinaryWorkshopLift.js'
import { productionQueue } from '../productionQueue.js'
import { getAiaSettings } from './aiaSettings.js'
import { focusCameraOnPoint } from '../ui/tutorialSystem/helpers.js'
import { openSettingsModal } from '../ui/settingsModal.js'
import { showNotification } from '../ui/notifications.js'
import { buildingData } from '../data/buildingData.js'
import { TILE_SIZE } from '../config.js'

const SERVICE_VEHICLE_TYPES = new Set(AIA_CONTEXT_UNIT_TYPES)
const FOCUS_BUILDING_ACTION_TARGETS = Object.freeze({
  'focus-gas-station': 'gasStation',
  'focus-hospital': 'hospital',
  'focus-fire-department': 'fireDepartment',
  'focus-workshop': 'vehicleWorkshop',
  'focus-ai-center': 'aiCenter'
})

const LOW_FUEL_RATIO = 0.75
const MAX_SERVICE_REQUESTS_PER_CLICK = 4

function resolveDeps(deps) {
  return {
    state: deps?.state || fallbackGameState,
    productionQueue: deps?.productionQueue || productionQueue,
    units: Array.isArray(deps?.units) ? deps.units : (deps?.state?.units || (typeof window !== 'undefined' ? window.gameInstance?.units : null) || fallbackGameState?.units || []),
    commandHandler: deps?.commandHandler !== undefined ? deps.commandHandler : (typeof window !== 'undefined' ? window.unitCommandsHandler : null),
    documentImpl: deps?.documentImpl || (typeof document !== 'undefined' ? document : null)
  }
}

function ownBuildings(state, ownPartyId) {
  const list = []
  for (const source of [state?.buildings, state?.factories]) {
    if (!Array.isArray(source)) continue
    for (const entity of source) {
      if (!entity || !(entity.health > 0) || entity.isBeingSold) continue
      if (normalizeAiaOwner(entity.owner) !== ownPartyId) continue
      list.push(entity)
    }
  }
  return list
}

function cameraCenterTile(state) {
  const scroll = state?.scrollOffset || { x: 0, y: 0 }
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 720
  return {
    x: (scroll.x + viewportWidth / 2) / TILE_SIZE,
    y: (scroll.y + viewportHeight / 2) / TILE_SIZE
  }
}

function nearestToCamera(state, entities) {
  const center = cameraCenterTile(state)
  const distance = entity => Math.hypot(
    (entity.x + (entity.width || 1) / 2) - center.x,
    (entity.y + (entity.height || 1) / 2) - center.y
  )
  return [...entities].sort((a, b) => distance(a) - distance(b) || String(a.id).localeCompare(String(b.id)))[0] || null
}

function usableServiceUnit(unit, ownPartyId) {
  return Boolean(unit && SERVICE_VEHICLE_TYPES.has(unit.type) && unit.health > 0 && !unit.isBuilding &&
    normalizeAiaOwner(unit.owner) === ownPartyId && !unit.factoryExit && !unit.transportOperation && !unit.embarkedOnId)
}

function findProductionButton(documentImpl, buildingType) {
  const button = documentImpl?.querySelector?.(`.production-button[data-building-type="${buildingType}"]`)
  if (!button || button.disabled || button.hidden || button.style?.display === 'none' ||
      button.classList.contains('disabled') || button.classList.contains('ready-for-placement')) {
    return null
  }
  return button
}

function validateQueueAction(action, resolved) {
  const { state } = resolved
  const sessionBlock = resolveAiaSessionBlock(state)
  if (sessionBlock) return { ok: false, reason: `AIA actions are unavailable right now (${sessionBlock}).` }
  const buildingType = action.buildingType
  const data = buildingData?.[buildingType]
  if (!data) return { ok: false, reason: 'Unknown building type.' }
  if (!Number.isFinite(state?.money) || state.money < data.cost) {
    return { ok: false, reason: `Not enough funds for a ${data.displayName} ($${data.cost}).` }
  }
  const documentImpl = resolved.documentImpl
  if (!findProductionButton(documentImpl, buildingType)) {
    return { ok: false, reason: `The ${data.displayName} production button is not available.` }
  }
  return { ok: true, reason: null }
}

function runQueueAction(action, resolved) {
  const validation = validateQueueAction(action, resolved)
  if (!validation.ok) return validation
  const { documentImpl } = resolved
  const button = findProductionButton(documentImpl, action.buildingType)
  const before = (resolved.productionQueue?.buildingItems || []).filter(item => item.type === action.buildingType).length
  const rect = button.getBoundingClientRect?.() || { top: 0 }
  button.dispatchEvent(new window.CustomEvent('production-button-activate', {
    detail: { clientY: rect.top + 1 },
    bubbles: false
  }))
  const after = (resolved.productionQueue?.buildingItems || []).filter(item => item.type === action.buildingType).length
  if (after <= before) {
    return { ok: false, reason: 'The production queue did not accept the request.' }
  }
  return { ok: true, reason: null, message: `Queued a ${buildingData[action.buildingType].displayName}.` }
}

function validateFocusBuildingAction(action, resolved) {
  const { state } = resolved
  const sessionBlock = resolveAiaSessionBlock(state, { checkVisibility: false })
  if (sessionBlock === AIA_SESSION_BLOCK.REPLAY || sessionBlock === AIA_SESSION_BLOCK.SPECTATOR ||
      sessionBlock === AIA_SESSION_BLOCK.EDITOR || sessionBlock === AIA_SESSION_BLOCK.REMOTE_CLIENT) {
    return { ok: false, reason: 'Focus links are unavailable in this session.' }
  }
  const ownPartyId = resolveAiaOwnParty(state)
  const targetType = FOCUS_BUILDING_ACTION_TARGETS[action.id]
  const target = targetType
    ? ownBuildings(state, ownPartyId).find(entity => entity.type === targetType && entity.constructionFinished !== false)
    : null
  if (!target) return { ok: false, reason: 'No own existing building of this type to focus.' }
  return { ok: true, reason: null }
}

function runFocusBuildingAction(action, resolved) {
  const validation = validateFocusBuildingAction(action, resolved)
  if (!validation.ok) return validation
  const { state } = resolved
  const ownPartyId = resolveAiaOwnParty(state)
  const targetType = FOCUS_BUILDING_ACTION_TARGETS[action.id]
  const candidates = ownBuildings(state, ownPartyId)
    .filter(entity => entity.type === targetType && entity.constructionFinished !== false && !entity.powerDisconnected)
  const target = nearestToCamera(state, candidates.length > 0 ? candidates : ownBuildings(state, ownPartyId)
    .filter(entity => entity.type === targetType && entity.constructionFinished !== false))
  if (!target) return { ok: false, reason: 'No own existing building of this type to focus.' }

  // Reuse the existing selection/focus behaviour: clear other selections,
  // select this own building and center the camera on it.
  for (const unit of state.units || []) unit.selected = false
  for (const building of state.buildings || []) building.selected = false
  for (const factory of state.factories || []) factory.selected = false
  target.selected = true
  focusCameraOnPoint({
    x: (target.x + target.width / 2) * TILE_SIZE,
    y: (target.y + target.height / 2) * TILE_SIZE
  })
  const label = buildingData?.[target.type]?.displayName || target.type
  return { ok: true, reason: null, message: `Focused your ${label}.` }
}

function validateFocusServiceVehicleAction(_action, resolved) {
  const { state, units } = resolved
  const sessionBlock = resolveAiaSessionBlock(state, { checkVisibility: false })
  if (sessionBlock === AIA_SESSION_BLOCK.REPLAY || sessionBlock === AIA_SESSION_BLOCK.SPECTATOR ||
      sessionBlock === AIA_SESSION_BLOCK.EDITOR || sessionBlock === AIA_SESSION_BLOCK.REMOTE_CLIENT) {
    return { ok: false, reason: 'Focus links are unavailable in this session.' }
  }
  const ownPartyId = resolveAiaOwnParty(state)
  const candidate = units.find(unit => usableServiceUnit(unit, ownPartyId))
  if (!candidate) return { ok: false, reason: 'No own ordinary service or economy vehicles to focus.' }
  return { ok: true, reason: null }
}

function runFocusServiceVehicleAction(_action, resolved) {
  const validation = validateFocusServiceVehicleAction(_action, resolved)
  if (!validation.ok) return validation
  const { state, units } = resolved
  const ownPartyId = resolveAiaOwnParty(state)
  const candidates = units.filter(unit => usableServiceUnit(unit, ownPartyId))
  const damaged = candidates.filter(unit => Number.isFinite(unit.maxHealth) && unit.health < unit.maxHealth)
  const lowFuel = candidates.filter(unit => Number.isFinite(unit.maxGas) && Number.isFinite(unit.gas) &&
    unit.gas < unit.maxGas * LOW_FUEL_RATIO)
  const harvesters = candidates.filter(unit => unit.type === 'harvester')
  // Deterministic priority: damaged first, then low fuel, then harvesters,
  // then any; ties resolved by nearest-to-camera and stable id order.
  const target = nearestToCamera(state, damaged) || nearestToCamera(state, lowFuel) ||
    nearestToCamera(state, harvesters) || nearestToCamera(state, candidates)
  if (!target) return { ok: false, reason: 'No own ordinary service or economy vehicles to focus.' }
  // Existing unit focus handler: selection, selectedUnits and camera centering.
  focusCameraOnPoint({ x: target.x, y: target.y })
  return { ok: true, reason: null, message: `Focused your ${target.type.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())}.` }
}

function validateRepairAction(_action, resolved) {
  const { state } = resolved
  const sessionBlock = resolveAiaSessionBlock(state)
  if (sessionBlock) return { ok: false, reason: `AIA actions are unavailable right now (${sessionBlock}).` }
  const ownPartyId = resolveAiaOwnParty(state)
  const workshops = ownBuildings(state, ownPartyId)
    .filter(entity => entity.type === 'vehicleWorkshop' && entity.constructionFinished !== false &&
      isOrdinaryCivilianBuildingOperational(entity))
  if (workshops.length === 0) return { ok: false, reason: 'No operational own Vehicle Workshop for repairs.' }
  const damaged = (resolved.units || []).filter(unit => usableServiceUnit(unit, ownPartyId) &&
    Number.isFinite(unit.maxHealth) && unit.health < unit.maxHealth && !unit.ordinaryWorkshopService)
  if (damaged.length === 0) return { ok: false, reason: 'No own damaged service vehicles need repair.' }
  return { ok: true, reason: null }
}

function runRepairAction(_action, resolved) {
  const validation = validateRepairAction(_action, resolved)
  if (!validation.ok) return validation
  const { state } = resolved
  const ownPartyId = resolveAiaOwnParty(state)
  const workshops = ownBuildings(state, ownPartyId)
    .filter(entity => entity.type === 'vehicleWorkshop' && entity.width === 3 && entity.height === 3)
  const damaged = (resolved.units || [])
    .filter(unit => usableServiceUnit(unit, ownPartyId) && Number.isFinite(unit.maxHealth) &&
      unit.health < unit.maxHealth && !unit.ordinaryWorkshopService)
    .sort((a, b) => (a.health / (a.maxHealth || 1)) - (b.health / (b.maxHealth || 1)))
  let requested = 0
  for (const unit of damaged.slice(0, MAX_SERVICE_REQUESTS_PER_CLICK)) {
    const eligible = workshops
      .filter(workshop => isOrdinaryWorkshopEligible(unit, workshop, state))
      .sort((a, b) => Math.hypot(a.x - unit.x, a.y - unit.y) - Math.hypot(b.x - unit.x, b.y - unit.y))[0]
    if (eligible && requestOrdinaryWorkshopService(unit, eligible, state, null, { x: unit.tileX, y: unit.tileY })) {
      requested += 1
    }
  }
  if (requested === 0) return { ok: false, reason: 'No eligible workshop repair could be requested.' }
  return { ok: true, reason: null, message: `Workshop repair requested for ${requested} vehicle${requested === 1 ? '' : 's'}.` }
}

function validateRefuelAction(_action, resolved) {
  const { state } = resolved
  const sessionBlock = resolveAiaSessionBlock(state)
  if (sessionBlock) return { ok: false, reason: `AIA actions are unavailable right now (${sessionBlock}).` }
  const ownPartyId = resolveAiaOwnParty(state)
  const stations = ownBuildings(state, ownPartyId)
    .filter(entity => entity.type === 'gasStation' && entity.constructionFinished !== false &&
      isOrdinaryCivilianBuildingOperational(entity))
  if (stations.length === 0) return { ok: false, reason: 'No operational own Gas Station for refueling.' }
  const lowFuel = (resolved.units || []).filter(unit => usableServiceUnit(unit, ownPartyId) &&
    Number.isFinite(unit.maxGas) && Number.isFinite(unit.gas) && unit.gas < unit.maxGas * LOW_FUEL_RATIO)
  if (lowFuel.length === 0) return { ok: false, reason: 'No own service vehicles are low on fuel.' }
  return { ok: true, reason: null }
}

function runRefuelAction(_action, resolved) {
  const validation = validateRefuelAction(_action, resolved)
  if (!validation.ok) return validation
  const { state, commandHandler } = resolved
  if (!commandHandler || typeof commandHandler.handleGasStationRefillCommand !== 'function') {
    return { ok: false, reason: 'The gas station service handler is unavailable.' }
  }
  const ownPartyId = resolveAiaOwnParty(state)
  const stations = ownBuildings(state, ownPartyId)
    .filter(entity => entity.type === 'gasStation' && entity.constructionFinished !== false &&
      isOrdinaryCivilianBuildingOperational(entity))
  const lowFuel = (resolved.units || [])
    .filter(unit => usableServiceUnit(unit, ownPartyId) && Number.isFinite(unit.maxGas) &&
      Number.isFinite(unit.gas) && unit.gas < unit.maxGas * LOW_FUEL_RATIO)
    .sort((a, b) => a.gas / (a.maxGas || 1) - b.gas / (b.maxGas || 1))
  let requested = 0
  for (const unit of lowFuel.slice(0, MAX_SERVICE_REQUESTS_PER_CLICK)) {
    const station = stations
      .sort((a, b) => Math.hypot(a.x - unit.x, a.y - unit.y) - Math.hypot(b.x - unit.x, b.y - unit.y))[0]
    if (!station) continue
    const result = commandHandler.handleGasStationRefillCommand([unit], station, state.mapGrid)
    if (result !== false) requested += 1
  }
  if (requested === 0) return { ok: false, reason: 'No eligible gas station refill could be requested.' }
  return { ok: true, reason: null, message: `Refuel requested for ${requested} vehicle${requested === 1 ? '' : 's'}.` }
}

const VALIDATORS = {
  'open-settings': () => ({ ok: true, reason: null }),
  'queue-power-plant': validateQueueAction,
  'queue-ore-refinery': validateQueueAction,
  'focus-service-vehicle': validateFocusServiceVehicleAction,
  'request-repair': validateRepairAction,
  'request-refuel': validateRefuelAction
}

const RUNNERS = {
  'open-settings': (action, resolved) => {
    const { state, documentImpl } = resolved
    const sessionBlock = resolveAiaSessionBlock(state, { checkVisibility: false })
    if (sessionBlock === AIA_SESSION_BLOCK.REPLAY || sessionBlock === AIA_SESSION_BLOCK.SPECTATOR ||
        sessionBlock === AIA_SESSION_BLOCK.EDITOR) {
      return { ok: false, reason: 'Settings are unavailable in this session.' }
    }
    openSettingsModal('runtime')
    documentImpl?.getElementById?.('settingsAiaSection')?.scrollIntoView?.({ block: 'center' })
    return { ok: true, reason: null, message: 'Settings opened.' }
  },
  'queue-power-plant': runQueueAction,
  'queue-ore-refinery': runQueueAction,
  'focus-service-vehicle': runFocusServiceVehicleAction,
  'request-repair': runRepairAction,
  'request-refuel': runRefuelAction
}

for (const actionId of Object.keys(FOCUS_BUILDING_ACTION_TARGETS)) {
  VALIDATORS[actionId] = validateFocusBuildingAction
  RUNNERS[actionId] = runFocusBuildingAction
}

/**
 * Revalidate one catalog action against the current state without running it.
 * @returns {{ ok: boolean, reason: string|null }}
 */
export function validateAiaAction(actionId, deps = {}) {
  const action = getAiaAction(actionId)
  if (!action || !isAiaActionId(actionId)) return { ok: false, reason: 'Unknown AIA action.' }
  const validator = VALIDATORS[actionId]
  if (!validator) return { ok: false, reason: 'Unknown AIA action.' }
  const resolved = resolveDeps(deps)
  if (actionId !== 'open-settings' && (!getAiaSettings().enabled || resolveAiaSessionBlock(resolved.state) || !evaluateAiaUnlock(resolved.state).unlocked)) {
    return { ok: false, reason: 'AIA is not currently unlocked.' }
  }
  return validator(action, resolved)
}

/**
 * Execute one catalog action after the player's explicit click. Revalidates
 * the current state first and only then dispatches through existing ordinary
 * UI handlers. Never issues movement, weapon or combat orders.
 * @returns {{ ok: boolean, reason?: string, message?: string }}
 */
export function runAiaAction(actionId, deps = {}) {
  const action = getAiaAction(actionId)
  if (!action || !isAiaActionId(actionId)) return { ok: false, reason: 'Unknown AIA action.' }
  const runner = RUNNERS[actionId]
  if (!runner) return { ok: false, reason: 'Unknown AIA action.' }
  const resolved = resolveDeps(deps)
  const validation = validateAiaAction(actionId, deps)
  if (!validation.ok) {
    showNotification(`AIA: ${validation.reason}`)
    return validation
  }
  const result = runner(action, resolved)
  if (result.ok && result.message) {
    showNotification(`AIA: ${result.message}`)
  } else if (!result.ok && result.reason) {
    showNotification(`AIA: ${result.reason}`)
  }
  return result
}

export { AIA_CONTEXT_BUILDING_TYPES }

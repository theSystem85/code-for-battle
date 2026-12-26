import { RESCUE_HELICOPTER, RESCUE_AUTO_PERK, canRescueCrew } from '../../game/rescueSupport.js'
import { findQuadcopterDock } from '../../game/quadcopterRecharge.js'
import { canPickUpQuadcopter, canDeliverQuadcopters } from '../../game/quadcopterRecovery.js'
import { getCrewlessOrder, getCrewlessRoster, isCrewlessActive } from '../../game/crewlessRetrofits.js'
import { requestCrewlessRetrofit } from '../../network/gameCommandSync.js'
import { getPlayableViewportWidth, getPlayableViewportHeight } from '../../utils/layoutMetrics.js'
import { canSetCombatStance, canUseCombatStances, COMBAT_STANCES } from '../../game/combatStanceState.js'
import { findOwnedUnitAtPoint } from '../../input/unitHitTest.js'
import { patrolUnitAvailable, PATROL_PERK_ID } from '../../game/patrolRoutes.js'
import { FLARE_TANK_TYPE } from '../../game/oilTrails.js'
import { GROUND_ACTIONS, SUPPLY_TYPES, GROUND_COMMANDS, groundSelection, buildingActionOptions, availableSupply } from './groundActions.js'
import { createMapOrderDraft } from './mapOrderDraft.js'
import { unitContainsPoint } from '../../input/unitHitTest.js'
import { unitActionOptions, canServeUnit } from './unitActions.js'
import { TILE_SIZE, MAP_ACTION_LONG_PRESS_MS, setMapActionLongPressMs } from '../../config.js'
import { gameState } from '../../gameState.js'
import { createRadialMenu } from '../radialMenu/radialMenu.js'
import { createMapLongPressController } from './longPressController.js'
import { commandableSelection, applicableAutomations, mapActionOptions } from './mapActionCommands.js'
import { dispatchMapAction } from './mapActionDispatch.js'
import { findCoverTargetAtWorld } from '../../game/coverObjects.js'
import { canUnitTakeCover } from '../../game/unitCover.js'
import { isLocalPartyAutomationLocked } from '../../network/multiplayerStore.js'
import { fitMapActionLabels } from './mapActionLabels.js'
import { isCommandPerkActive, hasLivingCommandCenter, getPolicyLock } from '../../perks/perkState.js'
import { showNotification } from '../notifications.js'
import { inspectableAiParty, normalizePerkInspectionOwner } from '../perks/perkInspection.js'
import './mapActionMenu.css'

function showOrderFailure() { showNotification('No available service or reachable destination for this order', 2000) }

const installedMenus = new WeakMap()
const perkMenus = {
  commandCenter: { tree: 'command', label: 'Automation Perks' },
  technologyResearchCenter: { tree: 'research', label: 'Research Perks' }
}

function isOwnPerkBuilding(building, owner) {
  return normalizePerkInspectionOwner(building.owner) === normalizePerkInspectionOwner(owner)
}

function canInspectPerkBuilding(building, owner) {
  return building && Object.hasOwn(perkMenus, building.type) && building.health > 0 && !building.isBeingSold &&
    (isOwnPerkBuilding(building, owner) || inspectableAiParty(building.owner))
}

function perkBuildingAt(point, owner) {
  const x = Math.floor(point.x / TILE_SIZE)
  const y = Math.floor(point.y / TILE_SIZE)
  return gameState.buildings?.find(building => canInspectPerkBuilding(building, owner) &&
    x >= building.x && x < building.x + building.width && y >= building.y && y < building.y + building.height)
}

const labels = {
  rescueCrewGroup: 'Rescue crew', rescueAutoOn: 'Auto rescue on', rescueAutoOff: 'Auto rescue off',
  rechargeQuadcopterAt: 'Recharge battery', quadPark: 'Land and wait (current position)', quadResume: 'Resume flight',
  quadWaitAttackAt: 'Wait and Attack here',
  recoverQuadcopter: 'Recover quadcopter', deliverQuadcopters: 'Unload quadcopters', takeCover: 'Take cover',
  scoutFuelUnit: 'Supply fuel', scoutAmmoUnit: 'Supply ammo',
  attackUnit: 'Attack', forceAttackUnit: 'Force attack', guardUnit: 'Guard', serveUnit: 'Serve', followUnit: 'Follow', landOnUnit: 'Land on', embarkUnit: 'Embark',
  flameCarpet: 'Flame Carpet', flameCarpetArea: 'Flame Carpet (AGF area)', stance: 'Stance', patrol: 'Patrol', retreatTo: 'Retreat to…', retreatToBase: 'Retreat to base', planPath: 'Plan path', callSupply: 'Call supply',
  supplyAmmo: 'Ammo', supplyRepair: 'Repair', supplyGas: 'Gas', supplyCrew: 'Crew',
  defendBuilding: 'Defend building', repairAtBuilding: 'Get repair', fuelAtBuilding: 'Get fuel', crewAtBuilding: 'Get crew', ammoAtBuilding: 'Get ammo', unloadAtBuilding: 'Unload ore',
  crewlessRetrofit: 'Retrofit crews',
  c5Airdrop: 'Airdrop here', c5Unload: 'Unload / cancel',
  forceAttackAt: 'Force attack here', defendHoldAt: 'Defend and hold here',
  applyAutomationOnArrival: 'Automation on arrival', holdFire: 'Hold fire', clearTarget: 'Clear target'
}

export function installMapActionMenu(canvas, { selection, units, commands, handler }) {
  if (installedMenus.has(canvas)) return installedMenus.get(canvas)
  const menu = createRadialMenu({ onSubmenuOpen: fitMapActionLabels })
  menu.element.dataset.mapActionMenu = 'true'
  const ring = document.createElement('div')
  ring.className = 'map-action-progress'
  ring.hidden = true
  document.body.appendChild(ring)
  let origin = null
  let targetUnit = null
  let targetBuilding = null
  let stanceUnits = []
  let rightDown = null
  let heldPointer = null
  let pressCamera = null
  let cameraTimer = 0
  let swallowUntil = 0
  const pointers = new Set()
  const owner = () => gameState.humanPlayer || 'player1'
  const locked = () => Boolean(gameState.mapEditMode || gameState.isSpectator || gameState.localPlayerDefeated ||
    gameState.hostPausedByRemote || gameState.replayMode || gameState.paused || gameState.buildingPlacementMode ||
    gameState.mobileBuildPaintMode || gameState.repairMode || gameState.sellMode || gameState.powerDisconnectMode ||
    isLocalPartyAutomationLocked())
  const world = point => {
    const rect = canvas.getBoundingClientRect()
    return { x: point.x - rect.left + gameState.scrollOffset.x, y: point.y - rect.top + gameState.scrollOffset.y }
  }
  function resetInput() {
    handler.isSelecting = false
    handler.wasDragging = false
    handler.forceAttackClick = false
    handler.guardClick = false
    handler.utilityQueueCandidate = false
    if (handler.attackGroupHandler) handler.attackGroupHandler.isAttackGroupSelecting = false
    gameState.selectionActive = false
    gameState.isRightDragging = false
    for (const pointer of handler.activeTouchPointers.values()) clearTimeout(pointer.longPressTimer)
    handler.activeTouchPointers.clear()
    handler.twoFingerPan = null
  }
  const draft = createMapOrderDraft({ canvas, locked, resetInput,
    requestRender: () => handler.requestRenderFrame?.(),
    commit: (action, point, entityIds) => {
      const accepted = dispatch(action, point, entityIds)
      if (!accepted) showOrderFailure()
      return accepted
    } })
  function dispatch(action, point = origin, entityIds = null) {
    if (locked() || !point) return false
    const payload = { action, ...point, ...((targetUnit || targetBuilding) ? { targetId: (action === 'deliverQuadcopters' ? targetBuilding : targetUnit || targetBuilding)?.id } : {}), entityIds: entityIds || commandableSelection(selection, owner()).map(entity => entity.id) }
    if (!payload.entityIds.length || !(entityIds ? [...GROUND_COMMANDS, 'patrol', 'flameCarpet', 'takeCover'] : [...optionsForTarget(), ...Object.keys(SUPPLY_TYPES)]).includes(action) ||
      !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.y < 0 ||
      point.x >= (gameState.mapGrid?.[0]?.length || 0) * TILE_SIZE || point.y >= (gameState.mapGrid?.length || 0) * TILE_SIZE) return false
    if (action === 'applyAutomationOnArrival' && !applicableAutomations(selection, owner()).some(entry => entry.policy.id === point.policyId)) return false
    const accepted = dispatchMapAction(payload, { units, buildings: gameState.buildings, commands, mapGrid: gameState.mapGrid, occupancyMap: gameState.occupancyMap })
    if (accepted) handler.requestRenderFrame?.()
    return accepted
  }
  function close() { menu.close(); targetUnit = null; targetBuilding = null; stanceUnits = [] }
  function stanceUnitAt(point) {
    if (!canUseCombatStances(owner())) return null
    const unit = findOwnedUnitAtPoint(units, point.x, point.y, owner())
    return canSetCombatStance(unit) ? unit : null
  }
  function rescueUnitAt(point) {
    if (!isCommandPerkActive(owner(), RESCUE_AUTO_PERK)) return null
    const unit = findOwnedUnitAtPoint(units, point.x, point.y, owner())
    return unit?.type === RESCUE_HELICOPTER ? unit : null
  }
  function stanceItems() {
    return Object.entries(COMBAT_STANCES).map(([stance, label]) => ({
      id: stance, label, text: label, customTooltip: true, ready: stanceUnits.every(unit => unit.combatStance === stance),
      onSelect() {
        const accepted = !locked() && canUseCombatStances(owner()) && dispatchMapAction(
          { action: 'stance', stance, entityIds: stanceUnits.map(unit => unit.id) },
          { units, buildings: gameState.buildings, commands, mapGrid: gameState.mapGrid }
        )
        if (!accepted) showOrderFailure()
        close()
      }
    }))
  }
  function optionsForTarget() {
    const ownTanks = selection.filter(unit => unit.owner === owner() || (owner() === 'player1' && unit.owner === 'player'))
    const recoveryOptions = []
    const point = origin || (targetUnit ? { x: targetUnit.x, y: targetUnit.y } : null)
    if (point && groundSelection(selection, owner()).some(canUnitTakeCover) &&
      findCoverTargetAtWorld(gameState, point.x, point.y, gameState.mapGrid)) {
      recoveryOptions.push('takeCover')
    }
    if (targetUnit && ownTanks.some(tank => canPickUpQuadcopter(tank, targetUnit))) recoveryOptions.push('recoverQuadcopter')
    if (targetBuilding && ownTanks.some(tank => canDeliverQuadcopters(tank, targetBuilding))) recoveryOptions.push('deliverQuadcopters')
    const tileOptions = mapActionOptions(selection, owner())
    const groundOptions = groundSelection(selection, owner()).length ? GROUND_ACTIONS : []
    if (targetBuilding && selection.some(unit => findQuadcopterDock(unit, targetBuilding, gameState.mapGrid, gameState.occupancyMap))) return ['rechargeQuadcopterAt', ...recoveryOptions]
    if (targetBuilding && !(targetUnit && selection.some(unit => unit.type === 'supplyQuadcopter'))) return [...recoveryOptions, ...buildingActionOptions(selection, targetBuilding, owner()), ...groundOptions, ...tileOptions.filter(action => action === 'patrol')]
    if (!targetUnit) return tileOptions
    return [...recoveryOptions, ...unitActionOptions(selection, targetUnit, owner(), gameState.buildings), ...tileOptions.filter(action => action === 'c5Airdrop' || action === 'patrol' || action === 'quadPark' || action === 'quadResume' || groundOptions.includes(action))]
  }
  function openPerkBuilding(building, anchor) {
    if (locked() || !canInspectPerkBuilding(building, owner())) return false
    const { tree, label } = perkMenus[building.type]
    const own = isOwnPerkBuilding(building, owner())
    const targetOwner = normalizePerkInspectionOwner(building.owner)
    targetUnit = null
    origin = null
    menu.open(anchor, [{
      id: 'open-building-perks', label: own ? label : `View AI ${label}`, text: own ? 'Perks' : 'AI Perks',
      onSelect() {
        close()
        const current = () => gameState.buildings?.includes(building) && !locked() &&
          normalizePerkInspectionOwner(building.owner) === targetOwner && isOwnPerkBuilding(building, owner()) === own && canInspectPerkBuilding(building, owner())
        if (current()) import('../perks/perkTree.js').then(({ openPerkTree, openAiPerkTree }) => {
          if (!current()) return
          if (own) openPerkTree(tree)
          else openAiPerkTree(tree, targetOwner)
        })
      }
    }])
    return true
  }
  function open(point) {
    if (locked() || !Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return false
    const rect = canvas.getBoundingClientRect()
    const anchor = { x: rect.left + point.x - gameState.scrollOffset.x, y: rect.top + point.y - gameState.scrollOffset.y }
    if (!groundSelection(selection, owner()).length && openPerkBuilding(perkBuildingAt(point, owner()), anchor)) {
      resetInput()
      return true
    }
    targetBuilding = gameState.buildings?.find(building => building.health > 0 &&
      point.x >= building.x * TILE_SIZE && point.x < (building.x + building.width) * TILE_SIZE &&
      point.y >= building.y * TILE_SIZE && point.y < (building.y + building.height) * TILE_SIZE) || null
    if (targetBuilding?.type === 'aiCenter' &&
      (targetBuilding.owner === owner() || (targetBuilding.owner === 'player' && owner() === 'player1'))) {
      const center = targetBuilding
      const { units: roster, used, capacity } = getCrewlessRoster(center, units, gameState.buildings)
      const heading = `AI capacity ${used}/${capacity}`
      menu.open(anchor, [{
        id: 'ai-center-roster',
        label: heading,
        text: heading,
        customTooltip: true,
        disabled: roster.length === 0,
        children: roster.map((unit, index) => {
          const status = unit.crewlessInstalled ? (isCrewlessActive(unit) ? '🤖' : '🤖 Offline:') : '⏳'
          const label = `${status} ${unit.name || unit.type} ${index + 1}`
          return {
            id: 'crewless-roster-' + unit.id, label, text: label, customTooltip: true,
            onSelect() {
              close()
              if (locked() || !units.includes(unit) || unit.health <= 0 ||
                !getCrewlessRoster(center, units, gameState.buildings).units.includes(unit)) return
              const width = getPlayableViewportWidth(canvas)
              const height = getPlayableViewportHeight(canvas)
              const worldWidth = (gameState.mapGrid?.[0]?.length ?? 0) * TILE_SIZE
              const worldHeight = (gameState.mapGrid?.length ?? 0) * TILE_SIZE
              gameState.scrollOffset.x = Math.max(0, Math.min(worldWidth - width, unit.x + TILE_SIZE / 2 - width / 2))
              gameState.scrollOffset.y = Math.max(0, Math.min(worldHeight - height, unit.y + TILE_SIZE / 2 - height / 2))
              handler.selectionManager?.handleUnitSelection(unit, { detail: 1, shiftKey: false }, units,
                [...(gameState.buildings || []), ...(gameState.factories || [])], selection)
              handler.updateAGFCapability?.(selection)
              handler.requestRenderFrame?.()
            }
          }
        })
      }])
      fitMapActionLabels(menu.element)
      resetInput()
      return true
    }
    targetUnit = units.find(unit => !selection.includes(unit) && unitContainsPoint(unit, point.x, point.y)) || null
    const stanceUnit = stanceUnitAt(point)
    stanceUnits = stanceUnit
      ? (selection.includes(stanceUnit) ? commandableSelection(selection, owner()).filter(canSetCombatStance) : [stanceUnit])
      : []
    const options = optionsForTarget()
    if (!targetUnit && !targetBuilding && options.includes('flameCarpet')) options.push('flameCarpetArea')
    const clickedRescue = rescueUnitAt(point)
    const selectedRescues = clickedRescue && !selection.includes(clickedRescue) ? [clickedRescue] :
      commandableSelection(selection, owner()).filter(unit => unit.type === RESCUE_HELICOPTER)
    if (targetUnit && selectedRescues.some(unit => canRescueCrew(unit, targetUnit))) options.unshift('rescueCrewGroup')
    if (selectedRescues.length && isCommandPerkActive(owner(), RESCUE_AUTO_PERK)) {
      options.unshift(selectedRescues.every(unit => unit.rescueSupport?.auto) ? 'rescueAutoOff' : 'rescueAutoOn')
    }
    if (stanceUnits.length) options.push('stance')
    if (targetBuilding?.type === 'droneFactory' && commandableSelection(selection, owner()).some(unit =>
      getCrewlessOrder(unit, targetBuilding, units, gameState.buildings).ok)) options.unshift('crewlessRetrofit')
    if (!options.length) return false
    origin = { x: point.x, y: point.y }
    const items = options.map(id => ({
      id, label: labels[id], text: labels[id], customTooltip: true,
      disabled: id === 'patrol' && !isCommandPerkActive(owner(), PATROL_PERK_ID) || id === 'serveUnit' && !selection.some(unit => canServeUnit(unit, targetUnit, gameState.buildings, commands)),
      onDisabledSelect: id === 'patrol' ? () => {
        close()
        if (hasLivingCommandCenter(owner())) import('../perks/perkTree.js').then(({ openPerkTree }) => openPerkTree('command', PATROL_PERK_ID))
        else showNotification('Build a Command Center to unlock Patrol Routes (2 stars)', 2500)
      } : undefined,
      children: id === 'stance' ? stanceItems() : id === 'callSupply' ? Object.keys(SUPPLY_TYPES).map(action => ({
        id: action, label: labels[action], text: labels[action], customTooltip: true,
        disabled: !availableSupply(selection, owner(), { units, buildings: gameState.buildings, commands }, action).length,
        onSelect() { if (!dispatch(action)) showOrderFailure(); close() }
      })) : undefined,
      onSelect() {
        if (['rescueCrewGroup', 'rescueAutoOn', 'rescueAutoOff'].includes(id)) {
          const payload = { action: id, entityIds: selectedRescues.map(unit => unit.id), ...(id === 'rescueCrewGroup' ? { targetIds: [targetUnit.id] } : {}) }
          if (!locked() && !dispatchMapAction(payload, { units, buildings: gameState.buildings || [], commands, mapGrid: gameState.mapGrid, occupancyMap: gameState.occupancyMap })) showOrderFailure()
          close()
        } else if (id === 'crewlessRetrofit') {
          if (!locked() && !requestCrewlessRetrofit(commandableSelection(selection, owner()), targetBuilding)) showOrderFailure()
          close()
        } else if (id === 'flameCarpet' || id === 'flameCarpetArea') {
          const ids = commandableSelection(selection, owner()).filter(unit => unit.type === FLARE_TANK_TYPE &&
            (unit.owner === owner() || owner() === 'player1' && unit.owner === 'player')).map(unit => unit.id)
          close()
          draft.start(id, ids)
        } else if (id === 'planPath' || id === 'patrol') {
          const ids = (id === 'patrol' ? commandableSelection(selection, owner()).filter(patrolUnitAvailable) : groundSelection(selection, owner())).map(unit => unit.id)
          close()
          draft.start(id, ids)
        } else if (id === 'applyAutomationOnArrival') {
          menu.open(anchor, applicableAutomations(selection, owner()).map(entry => ({
            id: entry.policy.id, label: entry.policy.name, text: entry.policy.name, customTooltip: true,
            disabled: Boolean(getPolicyLock(owner(), entry.policy)),
            tooltipLines: getPolicyLock(owner(), entry.policy) ? [`🔒 ${getPolicyLock(owner(), entry.policy)}`] : [],
            onSelect: () => { dispatch(id, { ...origin, policyId: entry.policy.id }); close() }
          })))
          fitMapActionLabels(menu.element)
        } else { if (!dispatch(id)) showOrderFailure(); close() }
      }
    }))
    menu.open(anchor, items)
    fitMapActionLabels(menu.element)
    resetInput()
    return true
  }
  const controller = createMapLongPressController({
    duration: () => MAP_ACTION_LONG_PRESS_MS,
    open: point => !locked() && !handler.wasDragging && pressCamera &&
      pressCamera.x === gameState.scrollOffset.x && pressCamera.y === gameState.scrollOffset.y && open(world(point)),
    progress(point, remaining) {
      ring.hidden = !point
      if (!point) return
      ring.style.left = `${point.x}px`
      ring.style.top = `${point.y}px`
      ring.style.setProperty('--hold-time', `${remaining}ms`)
    }
  })
  function cancel() {
    controller.cancel()
    canvas.dataset.mapActionTracking = 'false'
    delete canvas.dataset.mapActionGroundContext
    clearInterval(cameraTimer)
    cameraTimer = 0
  }
  function stop(event) { event.preventDefault(); event.stopImmediatePropagation() }
  window.addEventListener('mousedown', event => {
    rightDown = null
    if (event.target !== canvas || event.button !== 2 || locked() || menu.isOpen()) return
    const anchor = { x: event.clientX, y: event.clientY }
    const point = world(anchor)
    const candidate = perkBuildingAt(point, owner())
    const building = candidate && (isOwnPerkBuilding(candidate, owner()) || !groundSelection(selection, owner()).length) ? candidate : null
    const unit = !building && (stanceUnitAt(point) || rescueUnitAt(point))
    if (building || unit) rightDown = { ...anchor, building, unit }
  }, true)
  window.addEventListener('mouseup', event => {
    if (event.button !== 2 || !rightDown) return
    const down = rightDown
    rightDown = null
    if (event.target !== canvas || handler.rightWasDragging || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 3) return
    const anchor = { x: event.clientX, y: event.clientY }
    const point = world(anchor)
    if (down.building ? perkBuildingAt(point, owner()) === down.building && openPerkBuilding(down.building, anchor)
      : (stanceUnitAt(point) || rescueUnitAt(point)) === down.unit && open(point)) {
      gameState.suppressRightClickDeselect = true
    }
  }, true)
  window.addEventListener('pointerdown', event => {
    if (draft.handle(event)) { swallowUntil = performance.now() + 600; return }
    pointers.add(event.pointerId)
    if (pointers.size > 1) { cancel(); close(); return }
    if (menu.isOpen()) {
      stop(event)
      swallowUntil = performance.now() + 600
      heldPointer = event.pointerId
      if (!menu.updatePointer(event.clientX, event.clientY)) close()
      return
    }
    if (event.target !== canvas || (event.pointerType !== 'touch' && event.button !== 0) || event.shiftKey || event.altKey || locked()) return
    if (!mapActionOptions(selection, owner()).length) {
      const point = world({ x: event.clientX, y: event.clientY })
      if (!perkBuildingAt(point, owner()) && !stanceUnitAt(point) && !rescueUnitAt(point)) return
    }
    heldPointer = event.pointerId
    pressCamera = { ...gameState.scrollOffset }
    canvas.dataset.mapActionTracking = 'true'
    canvas.dataset.mapActionGroundContext = String(groundSelection(selection, owner()).length > 0)
    controller.down({ x: event.clientX, y: event.clientY, touch: event.pointerType === 'touch' })
    cameraTimer = setInterval(() => {
      if (locked() || handler.wasDragging || gameState.isRightDragging || pressCamera.x !== gameState.scrollOffset.x || pressCamera.y !== gameState.scrollOffset.y) cancel()
    }, 50)
  }, true)
  window.addEventListener('pointermove', event => {
    if (draft.handle(event)) return
    if (menu.isOpen()) menu.updatePointer(event.clientX, event.clientY)
    controller.move({ x: event.clientX, y: event.clientY })
    if (!controller.isTracking()) { canvas.dataset.mapActionTracking = 'false'; clearInterval(cameraTimer) }
  }, true)
  const end = event => {
    if (draft.handle(event)) { swallowUntil = performance.now() + 600; return }
    pointers.delete(event.pointerId)
    const consumed = controller.up()
    if (event.type !== 'pointercancel' && heldPointer === event.pointerId && menu.isOpen()) {
      menu.activate(event.clientX, event.clientY)
    }
    heldPointer = null
    cancel()
    if (consumed || menu.isOpen()) {
      stop(event)
      swallowUntil = performance.now() + 600
      resetInput()
    }
  }
  window.addEventListener('pointerup', end, true)
  window.addEventListener('pointercancel', event => { end(event); close() }, true)
  for (const type of ['mousedown', 'mouseup', 'click', 'contextmenu']) {
    window.addEventListener(type, event => {
      if (type === 'mouseup' && event.button === 2 && !draft.active() && performance.now() >= swallowUntil) return
      if (draft.active() || menu.isOpen() || (event.target === canvas && performance.now() < swallowUntil)) stop(event)
    }, true)
  }
  window.addEventListener('wheel', () => {
    cancel(); close()
  }, true)
  window.addEventListener('blur', () => { draft.clear(); cancel(); close(); pointers.clear(); rightDown = null })
  window.addEventListener('keydown', event => {
    cancel()
    if (event.key === 'Escape') { draft.clear(); close() }
    if (event.key === 'Enter' && draft.active()) { event.preventDefault(); draft.finish() }
  }, true)
  const api = {
    openMapActionMenu: open,
    closeMapActionMenu: () => { draft.clear(); close() },
    finishMapPath: draft.finish,
    patrol: point => dispatch('patrol', point),
    forceAttackAt: point => dispatch('forceAttackAt', point),
    defendHoldAt: point => dispatch('defendHoldAt', point),
    quadWaitAttackAt: point => dispatch('quadWaitAttackAt', point),
    applyAutomationOnArrival: point => dispatch('applyAutomationOnArrival', point),
    listApplicableAutomations: () => applicableAutomations(selection, owner()).map(entry => ({ policyId: entry.policy.id, name: entry.policy.name })),
    setLongPressDuration: setMapActionLongPressMs,
    holdFire: () => dispatch('holdFire'), clearTarget: () => dispatch('clearTarget')
  }
  window.remoteControlApi = Object.assign(window.remoteControlApi || {}, api)
  const result = { ...api, close, isOpen: menu.isOpen }
  installedMenus.set(canvas, result)
  return result
}

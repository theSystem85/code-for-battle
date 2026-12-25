// FEAT-97500bf4401d44fb8d764d75689e66c7: separately consented own-game commands.

import { TILE_SIZE } from '../config.js'
import { gameState as s } from '../gameState.js'
import { productionQueue } from '../productionQueue.js'
import { getUnitProductionCount, getBuildingProductionCount } from '../ui/productionControllerQueue.js'
import { buildingData, canPlaceBuilding } from '../buildings.js'
import { isBuildingFootprintInBuildRange } from '../validation/buildingPlacement.js'
import { buildingRepairHandler } from '../buildingRepairHandler.js'
import { queueManualBuildingRepair } from '../game/manualBuildingRepair.js'
import { readBuildingRepairStatus } from '../game/buildingRepairStatus.js'
import { getSimulationTime } from '../game/time.js'
import { sellOwnedBuilding, isSellableBuilding } from '../buildingSellHandler.js'
import { sellUnitAtWorkshop } from '../game/sellUnitAtWorkshop.js'
import { getWorkshopUnitSalePrice } from '../game/workshopUnitSales.js'
import { broadcastGameCommand } from '../network/commandBroadcast.js'
import { COMMAND_TYPES } from '../network/commandTypes.js'
import { createReplayEntityReference, createReplayUnitReferences, recordReplayCommand } from '../replaySystem.js'
import { updateMoneyBar } from '../ui/moneyBar.js'
import { dispatchMapAction } from '../ui/mapActions/mapActionDispatch.js'
import { buildCompactTechTreeCsv } from '../ai-api/techTree.js'
import { PERKS } from '../perks/perkCatalog.js'
import { RESEARCH_PERKS } from '../perks/researchCatalog.js'
import { canPurchasePerk, getPerkLedger, requestPerkPurchase } from '../perks/perkState.js'
import { getPlayableViewportWidth, getPlayableViewportHeight } from '../utils/layoutMetrics.js'
import { runMcpProductionBatch, supportsMcpProductionCount } from './mcpProductionBatch.js'
import { getCascadingBlueprintCancellation } from '../planning/blueprintPlanning.js'
import { createOrdinaryBlueprintReservation, overlapsBlueprintFootprint, ownsOrdinaryBlueprintReservation, isLocalOrdinaryBlueprintReservationMode, retryOrdinaryBlueprintReservation } from '../planning/ordinaryBlueprintReservation.js'
import { getMcpPlacementOptions, isOrdinaryPlacementFootprintVisible, MCP_PLACEMENT_TYPES } from './mcpPlacementOptions.js'
import { OWN_PLANS_SCHEMA, OWN_PLACEMENT_OPTIONS_SCHEMA, matchesGameSchema, OWN_GAME_ACTION_SCHEMA, OWN_ENTITIES_SCHEMA, OWN_CATALOG_SCHEMA } from './mcpOwnerActionSchema.js'

const denied = error => ({ error })
const success = (status, extra) => ({ ok: true, status, ...extra })
const localRole = () => s.multiplayerSession?.localRole === 'client' && s.multiplayerSession?.isRemote === true && s.multiplayerSession?.status === 'connected' ? 'guest' : s.multiplayerSession?.localRole === 'host' ? 'host' : null

function grantIsCurrent(grant, read) {
  const party = s.partyStates?.find(item => item.partyId === s.humanPlayer)
  return Boolean(grant && read && grant.readGrant === read.contextGrant && grant.instance === read.instance && grant.party === read.party && grant.role === read.role &&
    s.gameInstanceId === grant.instance && s.humanPlayer === grant.party && localRole() === grant.role && /^player[1-4]$/.test(grant.party) &&
    document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden') && s.gameStarted && !s.replayMode && !s.isSpectator && !s.gameOver &&
    !s.localPlayerDefeated && !s.mapEditMode && party?.aiActive === false && party.localAutomationEnabled !== true && party.llmControlled !== true &&
    typeof party.owner === 'string' && party.owner.length > 0 && party.owner !== 'AI')
}

// Only installed in a dedicated supervised browser whose pre-navigation script
// installs separate trusted-click consent. No generic evaluator or remote URL.
export function installMcpOwnerGameBridge({ units, factories, mapGrid, selectedUnits, selectionManager, unitCommands, keyboardHandler, mouseHandler }) {
  if (!Object.getOwnPropertyDescriptor(window, '__CFB_SUPERVISED_WRITE_CONSENT__')?.get || Object.hasOwn(window, '__CFB_SUPERVISED_GAME_CALL__')) return
  let sessionGrant = null
  const provisionalBuildingIds = new Set()
  let handles = new Map(), reverse = new Map(), planHandles = new WeakMap(), planReverse = new Map(), seen = new Set(), recent = []
  const reset = () => { sessionGrant = null; handles = new Map(); reverse = new Map(); planHandles = new WeakMap(); planReverse = new Map(); seen = new Set(); recent = [] }
  const own = entity => entity?.owner === s.humanPlayer && entity.health > 0 && !entity.isBeingSold && typeof entity.id === 'string'
  const currentUnits = () => (s.units || units).filter(own)
  const currentBuildings = () => (s.buildings || []).filter(entity => own(entity) && !provisionalBuildingIds.has(entity.id))
  const actual = () => ({ units: s.units || units, buildings: s.buildings || [], mapGrid: s.mapGrid || mapGrid, occupancyMap: s.occupancyMap, commands: unitCommands })
  const handle = (entity, kind) => {
    const key = `${kind}:${entity.id}`
    if (!handles.has(key)) {
      if (handles.size >= 4096) return null
      const alias = 'e' + crypto.randomUUID().replaceAll('-', '').slice(0, 24)
      handles.set(key, alias); reverse.set(alias, { kind, id: entity.id })
    }
    return handles.get(key)
  }
  const resolve = alias => {
    const item = reverse.get(alias)
    if (!item) return null
    const matches = (item.kind === 'unit' ? currentUnits() : currentBuildings()).filter(candidate => candidate.id === item.id)
    return matches.length === 1 ? { kind: item.kind, entity: matches[0] } : null
  }
  const resolveUnits = (refs, commandable = true) => {
    if (new Set(refs).size !== refs.length) return null
    const result = refs.map(resolve)
    if (result.some(item => item?.kind !== 'unit' || (commandable && (!selectionManager.isCommandableUnit(item.entity) || item.entity.crew?.commander === false)))) return null
    return result.map(item => item.entity)
  }
  const inMap = (x, y) => x >= 0 && y >= 0 && x < s.mapTilesX && y < s.mapTilesY
  const canvas = () => document.getElementById('gameCanvas')
  const center = (x, y) => ({ x: (x + .5) * TILE_SIZE, y: (y + .5) * TILE_SIZE })
  const eventAt = (x, y) => ({ clientX: x - s.scrollOffset.x + canvas().getBoundingClientRect().left, clientY: y - s.scrollOffset.y + canvas().getBoundingClientRect().top })
  const camera = (x, y) => {
    const targetX = Math.max(0, Math.min(x, s.mapTilesX * TILE_SIZE - getPlayableViewportWidth(canvas())))
    const targetY = Math.max(0, Math.min(y, s.mapTilesY * TILE_SIZE - getPlayableViewportHeight(canvas())))
    s.scrollOffset.x = targetX; s.scrollOffset.y = targetY
    if (s.smoothScroll) s.smoothScroll.active = false
    if (s.dragVelocity) { s.dragVelocity.x = 0; s.dragVelocity.y = 0 }
    return success('camera_moved', { x: Math.round(targetX / TILE_SIZE), y: Math.round(targetY / TILE_SIZE) })
  }
  const buttonFor = (kind, itemType) => document.querySelector(`.production-button[data-${kind}-type="${itemType}"]`)
  const queueCount = (kind, button) => kind === 'unit' ? getUnitProductionCount(null, button) : getBuildingProductionCount(null, button)
  const localPlanning = () => isLocalOrdinaryBlueprintReservationMode(s) && localRole() === 'host'
  const ownPlans = () => (s.blueprints || []).filter(plan => ownsOrdinaryBlueprintReservation(plan, s.humanPlayer))
  const planHandle = plan => {
    if (!planHandles.has(plan)) {
      if (planReverse.size >= 4096) return null
      const alias = 'p' + crypto.randomUUID().replaceAll('-', '').slice(0, 24)
      planHandles.set(plan, alias); planReverse.set(alias, plan)
    }
    return planHandles.get(plan)
  }
  const isVisible = (x, y) => !s.shadowOfWarEnabled || s.visibilityMap?.[y]?.[x]?.visible === true
  const availableForPlan = (itemType, button) => button?.classList.contains('unlocked') && !button.disabled && !button.classList.contains('disabled') &&
    !s.repairMode && !s.sellMode && !s.buildingPlacementMode && !s.draggedBuildingType && !s.chainBuildMode &&
    !productionQueue.completedBuildings.some(item => item.type === itemType) && productionQueue.getConstructionYardMultiplier() > 0 && queueCount('building', button) < 20 && ownPlans().length < 32
  const placementOptions = ({ itemType, offset, limit, mode = 'ready' }) => {
    const button = buttonFor('building', itemType)
    const empty = status => ({ itemType, status, columns: ['x', 'y'], rows: [], nextOffset: null, truncated: false })
    if (mode === 'plan' && !localPlanning()) return empty('unsupported_session')
    if (s.gamePaused) return empty('paused')
    if (mode === 'plan' ? !availableForPlan(itemType, button) : !button || !productionQueue.completedBuildings.some(item => item.type === itemType && item.button === button) || s.repairMode || s.sellMode) return empty('not_ready')
    const { units, buildings, mapGrid } = actual()
    const allFactories = s.factories || factories
    const ownedFactories = allFactories.filter(factory => factory.owner === s.humanPlayer || factory.id === s.humanPlayer)
    const result = getMcpPlacementOptions({ type: itemType, offset, limit, anchors: [...currentBuildings(), ...ownedFactories], mapWidth: s.mapTilesX, mapHeight: s.mapTilesY,
      isVisible, isValid: (x, y) => (mode !== 'plan' || !overlapsBlueprintFootprint(itemType, x, y, s.blueprints)) && canPlaceBuilding(itemType, x, y, mapGrid, units, buildings, allFactories, s.humanPlayer) })
    return mode === 'plan' && !result.error ? { ...result, status: 'planning_available' } : result
  }
  const planRows = ({ offset = 0 }) => {
    const columns = ['ref', 'type', 'x', 'y', 'status', 'reason', 'ownServiceBlockers']
    if (!localPlanning()) return { status: 'unsupported_session', columns, rows: [], nextOffset: null }
    const plans = ownPlans().slice(0, 32)
    const rows = plans.slice(offset, offset + 16).map(plan => {
      const active = productionQueue.currentBuilding?.blueprint === plan
      const queued = productionQueue.buildingItems.some(item => item.blueprint === plan)
      const status = !queued ? 'orphaned' : plan.reservation.timedOut ? 'blocked_timeout' : plan.reservation.blockedSince !== null ? 'waiting' : active ? 'producing' : 'queued'
      const blocked = status === 'waiting' || status === 'blocked_timeout'
      const footprint = buildingData[plan.type]
      const blockers = blocked ? currentUnits().filter(unit => {
        if (!['harvester', 'tankerTruck', 'ambulance', 'fireEngine', 'rescueHelicopter', 'recoveryTank'].includes(unit.type)) return false
        const x = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE), y = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
        return x >= plan.x && x < plan.x + footprint.width && y >= plan.y && y < plan.y + footprint.height
      }).slice(0, 16).map(unit => handle(unit, 'unit')).filter(Boolean) : []
      return [planHandle(plan), plan.type, plan.x, plan.y, status, blocked ? 'blocked' : null, blockers]
    })
    return { status: 'local', columns, rows, nextOffset: offset + rows.length < plans.length ? offset + rows.length : null }
  }
  const catalog = section => {
    if (section === 'tech') return { version: 1, csv: buildCompactTechTreeCsv() }
    if (section === 'production') {
      const rows = [...document.querySelectorAll('.production-button[data-building-type],.production-button[data-unit-type]')].slice(0, 128).map(button => {
        const kind = button.dataset.unitType ? 'unit' : 'building', type = button.dataset.unitType || button.dataset.buildingType
        const cost = Number(button.dataset.productionCost)
        return [kind, type, button.classList.contains('unlocked'), button.disabled || button.classList.contains('disabled'), Number.isFinite(cost) ? cost : null,
          queueCount(kind, button), kind === 'building' ? productionQueue.completedBuildings.filter(item => item.type === type).length : 0]
      })
      return { columns: ['kind', 'type', 'unlocked', 'disabled', 'cost', 'queued', 'ready'], rows }
    }
    const ledger = getPerkLedger(s.humanPlayer)
    return { stars: ledger.earned - ledger.spent, columns: ['id', 'cost', 'owned', 'available', 'reason', 'requires'], rows: [...PERKS, ...RESEARCH_PERKS].map(perk => {
      const can = canPurchasePerk(s.humanPlayer, perk.id)
      return [perk.id, perk.cost, ledger.owned.includes(perk.id), can.ok, can.reason || null, perk.requires.all || perk.requires.any || []]
    }) }
  }
  const entityRows = ({ kind, offset = 0 }) => {
    const entries = [...(kind === 'building' ? [] : currentUnits().map(entity => ({ kind: 'unit', entity }))), ...(kind === 'unit' ? [] : currentBuildings().map(entity => ({ kind: 'building', entity })))]
    const rows = entries.slice(offset, offset + 64).map(({ kind, entity }) => [handle(entity, kind), kind, entity.type,
      kind === 'building' ? entity.x : entity.tileX, kind === 'building' ? entity.y : entity.tileY,
      Math.round(entity.health), Math.round(entity.maxHealth), selectedUnits.includes(entity),
      ...(kind === 'building' ? Object.values(readBuildingRepairStatus(s, entity)) : [null, null])])
    return { columns: ['ref', 'kind', 'type', 'x', 'y', 'health', 'maxHealth', 'selected', 'repairStatus', 'repairCooldownSeconds'], rows, nextOffset: offset + 64 < entries.length ? offset + 64 : null }
  }
  const selectEntities = entities => {
    for (const entity of [...selectedUnits, ...currentUnits(), ...currentBuildings(), ...(s.factories || factories)]) entity.selected = false
    selectedUnits.length = 0; selectionManager.clearAttackGroupTargets(); selectionManager.clearWreckSelection()
    for (const entity of entities) { entity.selected = true; selectedUnits.push(entity) }
    mouseHandler?.updateAGFCapability?.(selectedUnits)
  }
  async function action(a) {
    if (seen.has(a.requestId)) return denied('DUPLICATE_REQUEST')
    if (seen.size >= 2048) return denied('GRANT_LIMIT')
    const now = performance.now()
    recent = recent.filter(time => now - time < 1000)
    if (recent.length >= 8) return denied('RATE_LIMIT')
    seen.add(a.requestId); recent.push(now)
    if (s.gamePaused && !['select', 'jump', 'scroll', 'retry_plan', 'cancel_plan'].includes(a.action)) return denied('GAME_PAUSED')
    if (a.action === 'jump') {
      if (!inMap(a.x, a.y)) return denied('INVALID_POSITION')
      const p = center(a.x, a.y)
      return camera(p.x - getPlayableViewportWidth(canvas()) / 2, p.y - getPlayableViewportHeight(canvas()) / 2)
    }
    if (a.action === 'scroll') return camera(s.scrollOffset.x + a.dx * TILE_SIZE, s.scrollOffset.y + a.dy * TILE_SIZE)
    if (a.action === 'produce') {
      const requested = a.count ?? 1
      if (!supportsMcpProductionCount(a.kind, a.itemType, requested)) return denied('INVALID_ACTION')
      const button = buttonFor(a.kind, a.itemType)
      const result = runMcpProductionBatch(requested, index => {
        if (index > 0) {
          if (recent.length >= 8) return denied('RATE_LIMIT')
          recent.push(now)
        }
        if (!button?.classList.contains('unlocked') || button.disabled || button.classList.contains('disabled')) return denied('BUILD_NOT_AVAILABLE')
        if (a.kind === 'building' && productionQueue.completedBuildings.some(item => item.type === a.itemType)) return denied('PLACE_READY_FIRST')
        const before = queueCount(a.kind, button)
        if (before >= 20) return denied('QUEUE_LIMIT')
        const rect = button.getBoundingClientRect()
        button.dispatchEvent(new CustomEvent('production-button-activate', { detail: { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 4 } }))
        const after = queueCount(a.kind, button)
        return after > before ? { queued: after } : denied('NOT_ACCEPTED')
      })
      if (result.accepted === 0) return denied(result.reason)
      if (a.count === undefined) return success('queued', { queued: result.queued })
      return success(result.accepted === requested ? 'queued' : 'partially_queued', result)
    }
    if (a.action === 'plan_building') {
      if (!localPlanning()) return denied('UNSUPPORTED_SESSION')
      const button = buttonFor('building', a.itemType)
      if (!availableForPlan(a.itemType, button)) return denied('BUILD_NOT_AVAILABLE')
      const { units, buildings, mapGrid } = actual(), allFactories = s.factories || factories
      const ownedFactories = allFactories.filter(factory => factory.owner === s.humanPlayer || factory.id === s.humanPlayer)
      if (!inMap(a.x, a.y) || !isOrdinaryPlacementFootprintVisible(a.itemType, a.x, a.y, s.mapTilesX, s.mapTilesY, isVisible)) return denied('PLACEMENT_BLOCKED')
      if (!isBuildingFootprintInBuildRange(a.itemType, a.x, a.y, currentBuildings(), ownedFactories, s.humanPlayer)) return denied('OUTSIDE_BUILD_RANGE')
      const plan = createOrdinaryBlueprintReservation(a.itemType, a.x, a.y, s.blueprints || [], (x, y) => canPlaceBuilding(a.itemType, x, y, mapGrid, units, buildings, allFactories, s.humanPlayer), s.humanPlayer)
      if (!plan || planReverse.size >= 4096) return denied('PLACEMENT_BLOCKED')
      if (!Array.isArray(s.blueprints)) s.blueprints = []
      s.blueprints.push(plan)
      productionQueue.addItem(a.itemType, button, true, plan)
      if (!productionQueue.buildingItems.some(item => item.blueprint === plan)) {
        s.blueprints = s.blueprints.filter(item => item !== plan)
        return denied('NOT_ACCEPTED')
      }
      return success('reserved', { ref: planHandle(plan), itemType: a.itemType, x: a.x, y: a.y })
    }
    if (a.action === 'retry_plan' || a.action === 'cancel_plan') {
      if (!localPlanning()) return denied('UNSUPPORTED_SESSION')
      const plan = planReverse.get(a.ref)
      if (!plan || !ownPlans().includes(plan)) return denied('UNKNOWN_ENTITY')
      if (a.action === 'retry_plan') return retryOrdinaryBlueprintReservation(plan) ? success('retrying') : denied('NOT_ACCEPTED')
      if (getCascadingBlueprintCancellation(plan, s.blueprints || [], actual().buildings, s.factories || factories, s.humanPlayer).length > 1) return denied('DEPENDENT_PLANS')
      const cancelled = productionQueue.cancelBlueprintPlans([plan])
      return !s.blueprints.includes(plan) ? success('cancelled', { queueItems: cancelled }) : denied('NOT_ACCEPTED')
    }
    if (a.action === 'place') {
      if (!inMap(a.x, a.y)) return denied('INVALID_POSITION')
      const button = buttonFor('building', a.itemType)
      if (!button || !productionQueue.completedBuildings.some(item => item.type === a.itemType && item.button === button) || s.repairMode || s.sellMode) return denied('BUILD_NOT_AVAILABLE')
      // For ordinary civilian structures, categorize only the footprint and own range.
      // Do not distinguish terrain, enemy occupancy or hidden reservations.
      if (MCP_PLACEMENT_TYPES.includes(a.itemType)) {
        const footprint = buildingData[a.itemType], ownedFactories = (s.factories || factories).filter(factory => factory.owner === s.humanPlayer || factory.id === s.humanPlayer)
        if (!footprint || !inMap(a.x + footprint.width - 1, a.y + footprint.height - 1)) return denied('INVALID_POSITION')
        if (!isBuildingFootprintInBuildRange(a.itemType, a.x, a.y, currentBuildings(), ownedFactories, s.humanPlayer)) return denied('OUTSIDE_BUILD_RANGE')
        if (!canPlaceBuilding(a.itemType, a.x, a.y, actual().mapGrid, actual().units, actual().buildings, s.factories || factories, s.humanPlayer)) return denied('PLACEMENT_BLOCKED')
      }
      if (!productionQueue.enableBuildingPlacementMode(a.itemType, button)) return denied('NOT_ACCEPTED')
      const before = new Set(currentBuildings().map(b => b.id)), p = center(a.x, a.y)
      buildingRepairHandler(eventAt(p.x, p.y), s, canvas(), actual().mapGrid, actual().units, s.factories || factories, productionQueue)
      const placed = currentBuildings().find(b => !before.has(b.id) && b.type === a.itemType && b.x === a.x && b.y === a.y)
      if (!placed) { productionQueue.exitBuildingPlacementMode(); return denied('NOT_ACCEPTED') }
      if (localRole() === 'guest') {
        provisionalBuildingIds.add(placed.id)
        return success('submitted', { itemType: a.itemType, x: a.x, y: a.y })
      }
      return success('placed', { ref: handle(placed, 'building') })
    }
    if (a.action === 'select') {
      const resolved = a.refs.map(resolve)
      if (new Set(a.refs).size !== a.refs.length || resolved.some(item => !item)) return denied('UNKNOWN_ENTITY')
      selectEntities(resolved.map(item => item.entity))
      return success('selected', { count: selectedUnits.length })
    }
    if (a.action === 'stop') {
      const stopped = resolveUnits(a.refs)
      if (!stopped || !keyboardHandler) return denied('UNKNOWN_ENTITY')
      selectEntities(stopped)
      keyboardHandler.handleStopAttacking()
      return success('submitted', { count: stopped.length })
    }
    if (a.action === 'move' || a.action === 'path') {
      const movers = resolveUnits(a.refs)
      if (!movers) return denied('UNKNOWN_ENTITY')
      const points = a.action === 'path' ? a.points : [a]
      if (points.some(p => !inMap(p.x, p.y))) return denied('INVALID_POSITION')
      if (a.action === 'path') {
        const ok = dispatchMapAction({ action: 'planPath', entityIds: movers.map(u => u.id), ...center(points[0].x, points[0].y), points: points.map(p => center(p.x, p.y)) }, actual())
        return ok ? success('submitted', { count: movers.length }) : denied('NOT_ACCEPTED')
      }
      const p = center(a.x, a.y)
      unitCommands.handleMovementCommand(movers, p.x, p.y, actual().mapGrid)
      recordReplayCommand({ type: 'unit_command', owner: s.humanPlayer, unitIds: movers.map(u => u.id), unitRefs: createReplayUnitReferences(movers), command: 'move', targetPos: { space: 'world', ...p } }, { source: 'human' })
      return success('submitted', { count: movers.length })
    }
    if (a.action === 'repair' || a.action === 'sell') {
      const target = resolve(a.ref)
      if (!target) return denied('UNKNOWN_ENTITY')
      const entity = target.entity
      if (a.action === 'repair' && target.kind === 'building') {
        if (entity.health >= entity.maxHealth) return denied('REPAIR_FULL_HEALTH')
        if (entity.type === 'concreteWall' || !(buildingData[entity.type]?.cost > 0)) return denied('REPAIR_UNAVAILABLE')
        const before = readBuildingRepairStatus(s, entity)
        if (['queued', 'queued_cooldown', 'active', 'paused_funds', 'paused_policy'].includes(before.status)) {
          return success(before.status, { cooldownSeconds: before.cooldownSeconds, existing: true })
        }
        // Unlike a manual repair-mode click, an MCP request is idempotent and
        // cannot cancel existing work. The same authoritative queue helper used
        // by guest/replay requests owns the normal cooldown and actual billing.
        if (localRole() === 'guest') {
          broadcastGameCommand(COMMAND_TYPES.BUILDING_REPAIR_MANUAL, { buildingId: entity.id }, s.humanPlayer)
          return success('submitted', { cooldownSeconds: null })
        }
        if (!queueManualBuildingRepair(s, entity, s.humanPlayer, getSimulationTime(s))) return denied('REPAIR_UNAVAILABLE')
        recordReplayCommand({ type: COMMAND_TYPES.BUILDING_REPAIR_MANUAL, owner: s.humanPlayer, targetRef: createReplayEntityReference(entity) }, { source: 'human' })
        const after = readBuildingRepairStatus(s, entity)
        return success(after.status, { cooldownSeconds: after.cooldownSeconds, existing: false })
      }
      if (a.action === 'repair') {
        const workshop = currentBuildings().find(b => b.type === 'vehicleWorkshop')
        if (!workshop) return denied('NOT_ACCEPTED')
        const ok = dispatchMapAction({ action: 'repairAtBuilding', entityIds: [entity.id], targetId: workshop.id, x: (workshop.x + workshop.width / 2) * TILE_SIZE, y: (workshop.y + workshop.height / 2) * TILE_SIZE }, actual())
        return ok ? success('submitted') : denied('NOT_ACCEPTED')
      }
      if (target.kind === 'building') {
        if (!isSellableBuilding(entity, s.humanPlayer, s)) return denied('NOT_ACCEPTED')
        return sellOwnedBuilding(entity, s.humanPlayer, s) ? success(localRole() === 'guest' ? 'submitted' : 'sold') : denied('NOT_ACCEPTED')
      }
      if (!getWorkshopUnitSalePrice(entity, s.buildings, s.humanPlayer)) return denied('NOT_ACCEPTED')
      if (localRole() === 'guest') { broadcastGameCommand(COMMAND_TYPES.UNIT_SELL, { unitId: entity.id }, s.humanPlayer); return success('submitted') }
      const unitRef = createReplayEntityReference(entity)
      if (!sellUnitAtWorkshop(entity.id, s.humanPlayer, actual().units, s, s.factories || factories)) return denied('NOT_ACCEPTED')
      recordReplayCommand({ type: COMMAND_TYPES.UNIT_SELL, owner: s.humanPlayer, unitRef })
      productionQueue.tryResumeProduction?.(); updateMoneyBar(); return success('sold')
    }
    if (a.action === 'serviceGroup' || a.action === 'serviceGroupArea') {
      const providers = resolveUnits(a.refs)
      if (!providers) return denied('UNKNOWN_ENTITY')
      let targets
      if (a.action === 'serviceGroupArea') {
        if (!inMap(a.from.x, a.from.y) || !inMap(a.to.x, a.to.y)) return denied('INVALID_POSITION')
        const x1 = Math.min(a.from.x, a.to.x), x2 = Math.max(a.from.x, a.to.x)
        const y1 = Math.min(a.from.y, a.to.y), y2 = Math.max(a.from.y, a.to.y)
        targets = currentUnits().filter(unit => !providers.includes(unit) && unit.tileX >= x1 && unit.tileX <= x2 && unit.tileY >= y1 && unit.tileY <= y2)
        if (targets.length > 32) return denied('GROUP_LIMIT')
      } else targets = resolveUnits(a.targets, false)
      if (!targets || providers.some(p => targets.includes(p))) return denied('UNKNOWN_ENTITY')
      const types = { heal: ['ambulance', 'rescueHelicopter'], refuel: ['tankerTruck'], repair: ['recoveryTank'] }
      if (providers.some(p => !types[a.mode].includes(p.type))) return denied('NOT_ACCEPTED')
      const { assignments } = unitCommands.planUtilityAssignments(providers, targets, a.mode, actual().mapGrid)
      let count = 0
      for (const { unit, targets: recipients } of assignments) {
        const payload = unit.type === 'rescueHelicopter'
          ? { action: 'rescueCrewGroup', entityIds: [unit.id], targetIds: recipients.map(t => t.id) }
          : { action: 'utilityServiceQueue', entityIds: [unit.id], mode: a.mode, targets: recipients.map(t => ({ id: t.id, kind: 'unit' })) }
        if (dispatchMapAction(payload, actual())) count += recipients.length
      }
      return count ? success('submitted', { recipients: count }) : denied('NOT_ACCEPTED')
    }
    if (a.action === 'purchasePerk') {
      const can = canPurchasePerk(s.humanPlayer, a.perkId)
      if (!can.ok) return denied('NOT_ACCEPTED')
      const bought = await requestPerkPurchase(a.perkId)
      return bought.ok ? success(localRole() === 'guest' ? 'submitted' : 'purchased') : denied('NOT_ACCEPTED')
    }
    return denied('INVALID_ACTION')
  }
  Object.defineProperty(window, '__CFB_SUPERVISED_GAME_CALL__', { configurable: false, value: async(kind, args) => {
    const presentIds = new Set((s.buildings || []).map(building => building.id))
    for (const id of provisionalBuildingIds) if (!presentIds.has(id)) provisionalBuildingIds.delete(id)
    const grant = window.__CFB_SUPERVISED_WRITE_CONSENT__
    if (!grantIsCurrent(grant, window.__CFB_SUPERVISED_READ_CONSENT__)) { reset(); return denied(grant ? 'SESSION_NOT_CURRENT' : 'WRITE_CONSENT_REQUIRED') }
    if (sessionGrant !== grant.contextGrant) { reset(); sessionGrant = grant.contextGrant }
    if (kind === 'own_game_blueprints' && matchesGameSchema(OWN_PLANS_SCHEMA, args)) return planRows(args)
    if (kind === 'own_game_placement_options' && matchesGameSchema(OWN_PLACEMENT_OPTIONS_SCHEMA, args)) return placementOptions(args)
    if (kind === 'own_game_catalog' && matchesGameSchema(OWN_CATALOG_SCHEMA, args)) return catalog(args.section)
    if (kind === 'own_game_entities' && matchesGameSchema(OWN_ENTITIES_SCHEMA, args)) return entityRows(args)
    if (kind === 'own_game_action' && matchesGameSchema(OWN_GAME_ACTION_SCHEMA, args)) return action(args)
    return denied('INVALID_ACTION')
  } })
}

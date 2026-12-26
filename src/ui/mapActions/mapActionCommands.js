import { isQuadcopterType } from '../../production/aircraftProductionRules.js'
import { canParkQuadcopter, canResumeParkedQuadcopter, parkQuadcopter, resumeParkedQuadcopter } from '../../game/quadcopterBattery.js'
import { canOrderQuadcopterWaitAttack, orderQuadcopterWaitAttack } from '../../game/quadcopterWaitAttack.js'
import { orderRescueGroup, setRescueAuto, RESCUE_HELICOPTER } from '../../game/rescueSupport.js'
import { orderQuadcopterRecharge } from '../../game/quadcopterRecharge.js'
import { orderQuadcopterRecovery, orderQuadcopterRecoveryGroup } from '../../game/quadcopterRecovery.js'
import { canSetCombatStance, canUseCombatStances } from '../../game/combatStanceState.js'
import { setCombatStance } from '../../game/combatStances.js'
import { beginPatrol, patrolUnitAvailable } from '../../game/patrolRoutes.js'
import { applyFlameCarpet, FLARE_TANK_TYPE, FLARE_CARPET_MAX_CELLS } from '../../game/oilTrails.js'
import { isCommandPerkActive } from '../../perks/perkState.js'
import { getSimulationTime } from '../../game/time.js'
import { createReplayEntityReference, createReplayUnitReferences, recordReplayCommand } from '../../replaySystem.js'
import { isC5CargoAnimating } from '../../game/c5Cargo.js'
import { applyC5Order } from '../../game/c5GalaxySystem.js'
import { gameState } from '../../gameState.js'
import { applyUnitAction } from './unitActions.js'
import { withoutUnitCommandBroadcast } from '../../network/commandBroadcastScope.js'
import { TILE_SIZE } from '../../config.js'
import { canCommandPolicy, listPolicies } from '../../policies/policyStore.js'
import { isProgrammableUnit } from '../../policies/policyEngine.js'
import { isDefenceReady } from '../../policies/defenceCapabilities.js'
import { COMBAT_UNIT_TYPES } from '../../policies/policyWorld.js'
import { queueDefenseBuildingTarget } from '../../input/unitCommands/defenceCommands.js'
import { noteDefenceDirectOrder } from '../../policies/defenceCommandApi.js'
import { GROUND_ACTIONS, GROUND_COMMANDS, groundSelection, applyGroundAction } from './groundActions.js'
import { findCoverTargetAtWorld } from '../../game/coverObjects.js'
import { canUnitTakeCover, orderTakeCover } from '../../game/unitCover.js'

const MAP_COMBAT_TYPES = new Set([...COMBAT_UNIT_TYPES, 'destroyer'])

export function commandableSelection(selection, owner) {
  return selection.filter(entity => entity?.health > 0 && !entity.factoryExit && !isC5CargoAnimating(entity) &&
    canCommandPolicy(owner, entity.owner) && (!entity.isBuilding || isDefenceReady(entity)))
}

export function applicableAutomations(selection, owner, entries = listPolicies(owner)) {
  const units = commandableSelection(selection, owner).filter(unit => !unit.isBuilding && isProgrammableUnit(unit))
  return entries.filter(entry => canCommandPolicy(owner, entry.ownerId) && entry.policy.scope === 'perUnit' &&
    entry.policy.variant === 'unit' && units.length > 0)
}

export function mapActionOptions(selection, owner) {
  const entities = commandableSelection(selection, owner)
  const units = entities.some(entity => !entity.isBuilding)
  const defence = entities.some(entity => entity.isBuilding)
  const options = []
  if (entities.some(entity => entity.isBuilding || MAP_COMBAT_TYPES.has(entity.type))) options.push('forceAttackAt')
  if (units) options.push('defendHoldAt')
  if (entities.some(entity => entity.type === FLARE_TANK_TYPE && (entity.owner === owner || (owner === 'player1' && entity.owner === 'player')))) options.push('flameCarpet')
  if (entities.some(patrolUnitAvailable)) options.push('patrol')
  if (groundSelection(entities, owner).length) options.push(...GROUND_ACTIONS)
  if (entities.some(entity => entity.type === 'c5Galaxy' && !entity.c5Mission && entity.embarkedUnitIds?.length)) options.push('c5Airdrop')
  if (entities.some(entity => entity.type === 'c5Galaxy' && entity.flightState === 'grounded')) options.push('c5Unload')
  if (entities.some(entity => isQuadcopterType(entity.type) && canParkQuadcopter(entity, gameState.mapGrid))) options.push('quadPark')
  if (entities.some(entity => isQuadcopterType(entity.type) && canResumeParkedQuadcopter(entity))) options.push('quadResume')
  if (entities.some(entity => canOrderQuadcopterWaitAttack(entity))) options.push('quadWaitAttackAt')
  if (applicableAutomations(entities, owner).length) options.push('applyAutomationOnArrival')
  if (defence) options.push('holdFire', 'clearTarget')
  return options
}

// Called both locally and by the authoritative multiplayer command processor.
export function applyMapAction(payload, owner, context) {
  const { action, x, y, policyId, entityIds } = payload || {}
  if (action === 'utilityServiceQueue') {
    const commands = context.commands
    const modes = { ambulance: 'heal', tankerTruck: 'refuel', recoveryTank: 'repair', ammunitionTruck: 'ammoResupply' }
    if (!commands || !owner || !Array.isArray(entityIds) || entityIds.length !== 1 ||
      !Array.isArray(payload.targets) || !payload.targets.length || payload.targets.length > 256) return false
    const provider = context.units.find(unit => unit.id === entityIds[0] && unit.health > 0 && canCommandPolicy(owner, unit.owner))
    if (!provider || modes[provider.type] !== payload.mode) return false
    const eligible = provider.type === 'ambulance' ? commands.canAmbulanceProvideCrew(provider) :
      provider.type === 'tankerTruck' ? commands.canTankerProvideFuel(provider) :
        provider.type === 'recoveryTank' ? commands.canRecoveryTankRepair(provider) : commands.canAmmunitionTruckProvideAmmo(provider)
    if (!eligible) return false
    const byId = new Map(context.units.map(unit => [unit.id, unit]))
    const wrecks = new Map((gameState.unitWrecks || []).map(wreck => [wreck.id, wreck]))
    const targets = []
    const seen = new Set()
    for (const reference of payload.targets) {
      if (!reference || typeof reference.id !== 'string' || !['unit', 'wreck'].includes(reference.kind)) return false
      const key = reference.kind + ':' + reference.id
      if (seen.has(key)) continue
      seen.add(key)
      const wreck = reference.kind === 'wreck' ? wrecks.get(reference.id) : null
      const target = reference.kind === 'unit' ? byId.get(reference.id) : wreck && { ...wreck, isWreckTarget: true, queueAction: 'tow' }
      if (target && commands.isUtilityTargetValid(payload.mode, provider, target)) targets.push(target)
    }
    if (!targets.length) return false
    const result = commands.setUtilityQueue(provider, targets, payload.mode, context.mapGrid, { suppressNotifications: true, deferStart: true })
    if (!result.addedTargets.length && !result.started) return false
    recordReplayCommand({ type: 'unit_command', owner, command: 'utility_service_queue', mode: payload.mode,
      unitIds: [provider.id], unitRefs: createReplayUnitReferences([provider.id]), targetRefs: targets.map(createReplayEntityReference) }, { source: 'human' })
    return true
  }

  if (action === 'rescueCrewGroup' || action === 'rescueAutoOn' || action === 'rescueAutoOff') {
    if (!Array.isArray(entityIds) || entityIds.length > 256 || !owner) return false
    const ids = new Set(entityIds)
    const providers = context.units.filter(unit => ids.has(unit.id) && unit.type === RESCUE_HELICOPTER && canCommandPolicy(owner, unit.owner))
    if (action === 'rescueCrewGroup') {
      if (!Array.isArray(payload.targetIds) || payload.targetIds.length > 256 || !payload.targetIds.every(id => typeof id === 'string')) return false
      const byId = new Map(context.units.map(unit => [unit.id, unit]))
      const targets = payload.targetIds.map(id => byId.get(id)).filter(Boolean)
      const assignments = orderRescueGroup(providers, targets)
      for (const { provider, targets: assigned } of assignments) recordReplayCommand({ type: 'unit_command', owner,
        command: 'rescue_crew_group', unitIds: [provider.id], unitRefs: createReplayUnitReferences([provider.id]),
        targetRefs: assigned.map(createReplayEntityReference) }, { source: 'human' })
      return assignments.length > 0
    }
    const enabled = action === 'rescueAutoOn'
    const applied = providers.filter(unit => setRescueAuto(unit, enabled)).map(unit => unit.id)
    if (!applied.length) return false
    recordReplayCommand({ type: 'unit_command', owner, command: 'rescue_auto', enabled, unitIds: applied,
      unitRefs: createReplayUnitReferences(applied) }, { source: 'human' })
    return true
  }

  if (action === 'quadWaitAttackAt' && Array.isArray(entityIds) && Number.isFinite(x) && Number.isFinite(y)) {
    if (!owner || !entityIds.length || entityIds.length > 256 || !entityIds.every(id => typeof id === 'string')) return false
    const tileX = Math.floor(x / TILE_SIZE)
    const tileY = Math.floor(y / TILE_SIZE)
    const grid = context.mapGrid
    if (!grid?.[tileY]?.[tileX]) return false
    const ids = new Set(entityIds)
    const applied = context.units.filter(unit => ids.has(unit.id) && canCommandPolicy(owner, unit.owner) &&
      orderQuadcopterWaitAttack(unit, tileX, tileY, grid)).map(unit => unit.id)
    if (!applied.length) return false
    recordReplayCommand({ type: 'unit_command', owner, command: 'quad_wait_attack', tileX, tileY,
      unitIds: applied, unitRefs: createReplayUnitReferences(applied) }, { source: 'human' })
    return true
  }

  if (action === 'quadPark' || action === 'quadResume') {
    if (!owner || !Array.isArray(entityIds) || !entityIds.length || entityIds.length > 256 ||
      !entityIds.every(id => typeof id === 'string')) return false
    const ids = new Set(entityIds)
    const applied = context.units.filter(unit => ids.has(unit.id) && isQuadcopterType(unit.type) &&
      canCommandPolicy(owner, unit.owner) && (action === 'quadPark' ? parkQuadcopter(unit, context.mapGrid) : resumeParkedQuadcopter(unit))).map(unit => unit.id)
    if (!applied.length) return false
    recordReplayCommand({ type: 'unit_command', owner, command: 'quad_manual_wait', enabled: action === 'quadPark',
      unitIds: applied, unitRefs: createReplayUnitReferences(applied) }, { source: 'human' })
    return true
  }

  if (action === 'rechargeQuadcopterAt' && Array.isArray(entityIds)) {
    const site = context.buildings.find(building => building.id === payload.targetId)
    const ids = new Set(entityIds)
    const orderedIds = context.units.filter(unit => ids.has(unit.id) && canCommandPolicy(owner, unit.owner) &&
      orderQuadcopterRecharge(unit, site, context.mapGrid, context.occupancyMap)).map(unit => unit.id)
    if (!orderedIds.length) return false
    recordReplayCommand({ type: 'unit_command', owner, command: 'quad_recharge', unitIds: orderedIds,
      unitRefs: createReplayUnitReferences(orderedIds), targetRef: createReplayEntityReference(site) }, { source: 'human' })
    return true
  }
  if (action === 'recoverQuadcopterGroup') {
    const { targetIds } = payload
    if (!owner || !Array.isArray(entityIds) || !Array.isArray(targetIds) ||
        !entityIds.length || !targetIds.length || entityIds.length > 256 || targetIds.length > 256 ||
        ![...entityIds, ...targetIds].every(id => typeof id === 'string' && id.length > 0 && id.length <= 160)) return false
    const tankIds = new Set(entityIds)
    const droneIds = new Set(targetIds)
    const tanks = context.units.filter(unit => tankIds.has(unit.id) && unit.type === 'recoveryTank' &&
      (unit.owner === owner || (owner === 'player1' && unit.owner === 'player')))
    const targets = context.units.filter(unit => droneIds.has(unit.id))
    const assignments = orderQuadcopterRecoveryGroup(tanks, targets, context)
    if (!assignments.length) return false
    const ordered = assignments.map(({ tank }) => tank.id)
    recordReplayCommand({ type: 'unit_command', owner, command: 'quad_recovery_group',
      unitIds: ordered, unitRefs: createReplayUnitReferences(ordered),
      targetRefs: assignments.flatMap(({ targets }) => targets.map(createReplayEntityReference)) }, { source: 'human' })
    return true
  }
  if (action === 'recoverQuadcopter' || action === 'deliverQuadcopters') {
    if (!Array.isArray(entityIds) || typeof payload.targetId !== 'string' || !owner) return false
    const type = action === 'recoverQuadcopter' ? 'pickup' : 'deliver'
    const target = (type === 'pickup' ? context.units : context.buildings || []).find(entity => entity.id === payload.targetId)
    if (!target) return false
    const ids = new Set(entityIds)
    const tanks = context.units.filter(unit => ids.has(unit.id) && unit.type === 'recoveryTank' &&
      (unit.owner === owner || (owner === 'player1' && unit.owner === 'player')))
    const ordered = []
    for (const tank of tanks) {
      if (!orderQuadcopterRecovery(tank, target, type, context)) continue
      ordered.push(tank.id)
      if (type === 'pickup') break
    }
    if (!ordered.length) return false
    recordReplayCommand({ type: 'unit_command', owner, command: 'quad_recovery', recoveryType: type,
      unitIds: ordered, unitRefs: createReplayUnitReferences(ordered), targetRef: createReplayEntityReference(target) }, { source: 'human' })
    return true
  }
  if (action === 'stance') {
    if (!Array.isArray(entityIds) || !canUseCombatStances(owner)) return false
    const ids = new Set(entityIds)
    const now = getSimulationTime(gameState)
    const appliedIds = []
    for (const unit of context.units) {
      if (ids.has(unit.id) && canCommandPolicy(owner, unit.owner) && canSetCombatStance(unit) &&
          setCombatStance(unit, payload.stance, context.units, now)) appliedIds.push(unit.id)
    }
    if (!appliedIds.length) return false
    recordReplayCommand({ type: 'unit_command', owner, command: 'stance', stance: payload.stance,
      unitIds: appliedIds, unitRefs: createReplayUnitReferences(appliedIds) }, { source: 'human' })
    return true
  }
  if (action === 'flameCarpet') {
    // Owner-scoped, bounded virtual board marker. Never trusts a caller-supplied
    // target entity or coordinates beyond the game's ordinary map bounds.
    if (!owner || !Array.isArray(entityIds) || !entityIds.length || entityIds.length > 32 ||
        !Array.isArray(payload.points) || !payload.points.length || payload.points.length > FLARE_CARPET_MAX_CELLS ||
        !entityIds.every(id => typeof id === 'string')) return false
    const ids = new Set(entityIds)
    const marked = []
    for (const unit of context.units) {
      if (!ids.has(unit.id) || unit.type !== FLARE_TANK_TYPE || !(unit.owner === owner || owner === 'player1' && unit.owner === 'player')) continue
      if (applyFlameCarpet(unit, payload.points, gameState, context.mapGrid)) marked.push(unit.id)
    }
    if (!marked.length) return false
    recordReplayCommand({ type: 'unit_command', owner, command: 'flame_carpet', unitIds: marked,
      unitRefs: createReplayUnitReferences(marked), points: payload.points }, { source: 'human' })
    return true
  }
  if (action === 'takeCover') {
    if (!owner || !Array.isArray(entityIds) || !Number.isFinite(x) || !Number.isFinite(y)) return false
    const descriptor = findCoverTargetAtWorld(gameState, x, y, context.mapGrid)
    if (!descriptor) return false
    const ids = new Set(entityIds)
    const units = context.units.filter(unit => ids.has(unit.id) && canUnitTakeCover(unit) && canCommandPolicy(owner, unit.owner))
    return orderTakeCover(units, descriptor, { ...context, gameState }, owner).length > 0
  }
  if (action === 'patrol') {
    if (!Array.isArray(entityIds) || !isCommandPerkActive(owner, 'cc.unit.do.patrol')) return false
    const ids = new Set(entityIds)
    const selected = context.units.filter(unit => ids.has(unit.id) && canCommandPolicy(owner, unit.owner) && patrolUnitAvailable(unit))
    const accepted = withoutUnitCommandBroadcast(() => beginPatrol(selected, payload.points, { ...context, now: getSimulationTime(gameState) }))
    if (accepted) recordReplayCommand({ type: 'unit_command', owner, command: 'patrol', unitIds: selected.map(unit => unit.id),
      unitRefs: createReplayUnitReferences(selected.map(unit => unit.id)), points: payload.points }, { source: 'human' })
    return accepted
  }
  if (GROUND_COMMANDS.includes(action) && Array.isArray(entityIds) && Number.isFinite(x) && Number.isFinite(y)) {
    return withoutUnitCommandBroadcast(() => applyGroundAction(payload, owner, context))
  }
  if (typeof action === 'string' && action.endsWith('Unit') && Array.isArray(entityIds)) {
    return withoutUnitCommandBroadcast(() => applyUnitAction(payload, owner, context))
  }
  if (!['forceAttackAt', 'defendHoldAt', 'applyAutomationOnArrival', 'holdFire', 'clearTarget', 'c5Airdrop', 'c5Unload'].includes(action) ||
    !Number.isFinite(x) || !Number.isFinite(y) || !Array.isArray(entityIds)) return false
  const grid = context.mapGrid
  if (x < 0 || y < 0 || x >= (grid?.[0]?.length || 0) * TILE_SIZE || y >= (grid?.length || 0) * TILE_SIZE) return false
  const ids = new Set(entityIds)
  const entities = commandableSelection([...context.units, ...(context.buildings || [])].filter(entity => ids.has(entity.id)), owner)
  if (!entities.length) return false
  if (action === 'c5Airdrop' || action === 'c5Unload') {
    const target = { x: Math.floor(x / TILE_SIZE), y: Math.floor(y / TILE_SIZE) }
    const order = action === 'c5Airdrop' ? 'airdrop' : 'unload'
    let accepted = false
    for (const entity of entities) {
      if (entity.type === 'c5Galaxy' && applyC5Order(order, { galaxyId: entity.id, target }, owner, context.units, {
        ...gameState, mapGrid: grid, occupancyMap: context.occupancyMap ?? gameState.occupancyMap, buildings: context.buildings
      })) accepted = true
    }
    return accepted
  }
  if (action === 'applyAutomationOnArrival' && !applicableAutomations(entities, owner).some(entry => entry.policy.id === policyId)) return false
  const target = action === 'forceAttackAt' ? {
    id: `ground_${Math.floor(x / TILE_SIZE)}_${Math.floor(y / TILE_SIZE)}`, type: 'groundTarget',
    x, y, tileX: Math.floor(x / TILE_SIZE), tileY: Math.floor(y / TILE_SIZE), health: 1, maxHealth: 1, isGroundTarget: true
  } : null
  for (const entity of entities) {
    if (entity.isBuilding) {
      if (action === 'forceAttackAt') queueDefenseBuildingTarget(entity, target)
      if (action === 'holdFire' || action === 'clearTarget') {
        entity.forcedAttackTarget = null
        entity.forcedAttackQueue = []
        entity.forcedAttack = false
        entity.target = null
        entity.holdFire = action === 'holdFire'
        noteDefenceDirectOrder(entity, action === 'holdFire' ? 'holdFire' : 'stop')
      }
      continue
    }
    if (action === 'holdFire' || action === 'clearTarget') continue
    if (action === 'forceAttackAt') {
      if (!MAP_COMBAT_TYPES.has(entity.type)) continue
      withoutUnitCommandBroadcast(() => context.commands.handleAttackCommand([entity], target, grid, true))
      entity.forcedAttack = true
    } else {
      if (action === 'applyAutomationOnArrival' && !isProgrammableUnit(entity)) continue
      withoutUnitCommandBroadcast(() => context.commands.handleMovementCommand([entity], x, y, grid))
      entity.mapArrivalAction = { action, x, y, policyId, owner }
    }
  }
  return true
}


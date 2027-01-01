import { acceptsWallPedestal, isWallStructure } from './game/wallStructureVariant.js'
import { allocateGroundMoveTiles } from './game/groupParking.js'
import { cancelRescueSupport, RESCUE_HELICOPTER, setRescueMove } from './game/rescueSupport.js'
import { isCivilianOrbitalPayloadType } from './game/civilianOrbitalPayloads.js'
import { canOrderQuadcopter } from './game/quadcopterBattery.js'
import { tickQuadcopterRecovery, cancelQuadcopterRecovery } from './game/quadcopterRecovery.js'
import { orderQuadcopterStrike } from './game/scoutQuadcopter.js'
import { isQuadcopterType } from './production/aircraftProductionRules.js'
import { runAsPolicy } from './policies/policyIssuer.js'
import { withoutUnitCommandBroadcast } from './network/commandBroadcastScope.js'
import { updateCrewlessRetrofits } from './game/crewlessRetrofits.js'
import { repairableBridgeAt } from './game/bridgeRoads.js'
import { orderBridgeRepair } from './game/bridgeRepair.js'
import { resolveAiAllianceOffers } from './game/diplomacy.js'
import { updateCombatStances } from './game/combatStances.js'
import { isSellableBuilding, sellOwnedBuilding } from './buildingSellHandler.js'
import { applyRemoteBuildingPowerDisconnect, canToggleBuildingPowerDisconnect } from './game/buildingPowerDisconnect.js'
import { canCommandPolicy } from './policies/policyStore.js'
import { beginCommandCenterTick, endCommandCenterTick, isCommandPerkActive } from './perks/perkState.js'
import { updatePatrols } from './game/patrolRoutes.js'
import { COMMAND_TYPES as C5_COMMAND_TYPES } from './network/commandTypes.js'
import { AIRCRAFT_TYPES, getAircraftSpawnBlock, isAircraftProducer } from './production/aircraftProduction.js'
import { updateAircraftDeliveries } from './game/aircraftDelivery.js'
import { igniteTile, updateFireSystem } from './game/fireSystem.js'
import { observeOilLeak, updateOilBurningUnit, updateOilTrailEffects } from './game/oilTrails.js'
import { updateNavalFireStatuses, updateLocalNavalFireService } from './game/navalFireStatus.js'
import { findCityBuildingById } from './game/cityBuildings.js'
import { applyMapAction } from './ui/mapActions/mapActionCommands.js'
import { updateFactoryExits } from './game/factoryExit.js'
import { findPath as findFactoryExitPath } from './units.js'
import { broadcastGameCommand } from './network/commandBroadcast.js'
// Main Game Update Module - Coordinates all game systems
import {
  TILE_SIZE,
  SMOKE_EMIT_INTERVAL,
  BUILDING_SMOKE_EMIT_INTERVAL,
  BUILDING_SMOKE_PARTICLE_COUNT,
  UNIT_SMOKE_SOFT_CAP_RATIO,
  MAX_SMOKE_PARTICLES
} from './config.js'

import { emitSmokeParticles } from './utils/smokeUtils.js'
import { getProjectedBuildingSmokeSpots } from './rendering/buildingSmokeProjection.js'

import { logPerformance } from './performanceUtils.js'
import { FRAME_PHASE, framePhases } from './performance/framePhases.js'

import { updateAiaAssistant } from './aia/aiaController.js'
import { updateEnemyAI } from './enemy.js'
import { cleanupDestroyedSelectedUnits, getUnitCommandsHandler, selectedUnits } from './inputHandler.js'
import './game/stuckClusterNotification.js'
import { noteVisibleEnemies } from './audio/announcerCues.js'
import { notifyCrewlessCapacity } from './audio/crewlessCapacityCue.js'
import { closeRefuelPumpFrame, openRefuelPumpFrame } from './audio/serviceLoops.js'
import { syncFireAudio } from './audio/fireAudio.js'
import { queueManualBuildingRepair } from './game/manualBuildingRepair.js'
import { startAutomationBuildingRepair, updateBuildingsUnderRepair, updateBuildingsAwaitingRepair, buildingData, cacheBuildingSmokeScales, canPlaceBuilding } from './buildings.js'
import { handleSelfRepair } from './utils.js'
import { updateGuardBehavior } from './behaviours/guard.js'
import { updateAirGuard } from './game/airWingOrders.js'
import { units as mainUnits } from './main.js'

// Import spatial partitioning for optimized collision detection
import { rebuildSpatialQuadtree } from './game/spatialQuadtree.js'

// Import modular game systems
import { updateUnitMovement, updateSpawnExit } from './game/unitMovement.js'
import { updateUnitCombat, cleanupAttackGroupTargets } from './game/unitCombat.js'
import { updateHarvesterLogic } from './game/harvesterLogic.js'
import { updateWorkshopLogic } from './game/workshopLogic.js'
import { updateBullets } from './game/bulletSystem.js'
import { updateWreckPhysics } from './game/unitWreckManager.js'
import { updateUnitCoverAssociations } from './game/unitCover.js'
import { updateSupplyReturns } from './game/supplyReturn.js'
import { updateHospitalLogic } from './game/hospitalLogic.js'
import { ServiceUnitIndex } from './game/serviceUnitIndex.js'
import { updateAmbulanceLogic } from './game/ambulanceSystem.js'
import { updateGasStationLogic } from './game/gasStationLogic.js'
import { updateAmmunitionSystem } from './game/ammunitionSystem.js'
import { updateAmmoProduction } from './game/ammoProduction/simulation.js'
import { applyAmmoBatchCommand, updateAmmoTabButtons } from './ui/ammoProductionUi.js'
import { updateAiAmmoProduction } from './game/ammoProduction/ai.js'
import { updateShipyardServiceLogic } from './game/shipyardServiceLogic.js'
import { updateHelipadLogic } from './game/helipadLogic.js'
import { updateTankerTruckLogic } from './game/tankerTruckLogic.js'
import { updateAmmunitionTruckLogic } from './game/ammunitionTruckLogic.js'
import { updateRecoveryTankLogic } from './game/recoveryTankSystem.js'
import { updateMines } from './game/mineSystem.js'
import { updateC5GalaxySystem } from './game/c5GalaxySystem.js'
import { updateMineLayerBehavior } from './game/mineLayerBehavior.js'
import { updateMineSweeperBehavior } from './game/mineSweeperBehavior.js'
import { commandCarrierStrike, setBattleshipTarget, updateNavalFleet } from './game/navalFleetSystem.js'
import { cancelTransportOperations } from './game/transportOperationCancellation.js'
import { clearBattleshipFireControl } from './game/battleshipTurrets.js'
import { updateBuildings, updateTeslaCoilEffects } from './game/buildingSystem.js'
import { cleanupSoundCooldowns } from './game/soundCooldownManager.js'
import { processCommandQueues } from './game/commandQueue.js'
import { updateDefencePolicies } from './policies/defencePolicyEngine.js'
import { updateUnitPolicies } from './policies/policyEngine.js'
import { updateBasePolicies } from './policies/basePolicyEngine.js'
import { installBasePolicyGameBindings } from './policies/basePolicyGameBindings.js'
import { installPolicyGameBindings } from './policies/policyGameBindings.js'
import { executeUnitCommand } from './policies/unitCommandApi.js'
import { applyUnitBuildDelivery, registerUnitBuildDeliveryHandler } from './policies/unitBuildDelivery.js'
import {
  updateCameraFollow,
  updateOreSpread,
  updateExplosions,
  updateSmokeParticles,
  updateDustParticles,
  cleanupDestroyedUnits,
  updateUnitCollisions,
  updateGameTime,
  handleRightClickDeselect,
  cleanupDestroyedFactories,
  checkGameEndConditions
} from './game/gameStateManager.js'
import { sellUnitAtWorkshop } from './game/sellUnitAtWorkshop.js'
import { updateGlobalPathfinding } from './game/pathfinding.js'
import { logUnitStatus } from './utils/logger.js'
import { updateRemoteControlledUnits } from './game/remoteControl.js'
import { updateShadowOfWar } from './game/shadowOfWar.js'
import { processPendingRemoteCommands, applyC5Command, isHost, COMMAND_TYPES, updateUnitInterpolation } from './network/gameCommandSync.js'
import { createBuilding, placeBuilding, updatePowerSupply } from './buildings.js'
import { buildingCosts } from './main.js'
import { unitCosts } from './units.js'
import { updateDangerZoneMaps } from './game/dangerZoneMap.js'
import { spawnUnit } from './units.js'
import { getSimulationTime } from './game/time.js'
import { updateTrackMarks } from './game/trackMarks.js'
import {
  consumeReplaySimulationHaltFlag,
  createReplayEntityReference,
  createReplayUnitReference,
  createReplayUnitReferences,
  recordReplayCommand,
  flushDeferredReplayPlayback,
  updateReplayPlayback,
  finalizeReplayPlaybackIfPending
} from './replaySystem.js'

const c5CommandTypes = new Set([
  C5_COMMAND_TYPES.C5_LOAD, C5_COMMAND_TYPES.C5_UNLOAD, C5_COMMAND_TYPES.C5_AIRDROP, C5_COMMAND_TYPES.C5_MOVE
])

const factoryExitFindPath = (...args) => findFactoryExitPath(...args)
const factoryExitCompleted = (unit, state) => { if (state.delivery) applyUnitBuildDelivery(unit, state.delivery) }
const EMPTY_BUILDINGS = []
const policyContext = installPolicyGameBindings({ units: null, mapGrid: null, buildings: EMPTY_BUILDINGS, factories: EMPTY_BUILDINGS, commands: null, bullets: null, now: 0 })
policyContext.onPatrolTarget = (unit, target, wing) => {
  if (unit.type === 'battleship') setBattleshipTarget(unit, target)
  if (unit.type === 'aircraftCarrier' && wing.length) {
    // The wing index is prepared once per patrol pass. Include the target so the
    // existing strike helper resolves it locally without a world-wide lookup.
    wing.push(target)
    try { commandCarrierStrike(unit, target, wing, false, policyContext.now) } finally { wing.pop() }
  }
}

const basePolicyContext = installBasePolicyGameBindings({ owner: null, units: null, mapGrid: null, buildings: EMPTY_BUILDINGS, factories: EMPTY_BUILDINGS })
const unitBuildDeliveryContext = { game: null }

function nearestToUnit(unit, entities, buildings = false) {
  let nearest = null
  let nearestDistance = Infinity
  const unitX = unit.x + TILE_SIZE / 2
  const unitY = unit.y + TILE_SIZE / 2
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i]
    const x = buildings ? (entity.x + (entity.width || 1) / 2) * TILE_SIZE : entity.x + TILE_SIZE / 2
    const y = buildings ? (entity.y + (entity.height || 1) / 2) * TILE_SIZE : entity.y + TILE_SIZE / 2
    const distance = (x - unitX) ** 2 + (y - unitY) ** 2
    if (distance < nearestDistance) {
      nearest = entity
      nearestDistance = distance
    }
  }
  return nearest
}

registerUnitBuildDeliveryHandler((unit, delivery) => {
  const currentGame = unitBuildDeliveryContext.game
  if (!currentGame) return false
  const allBuildings = (currentGame.buildings || EMPTY_BUILDINGS).concat(currentGame.factories || EMPTY_BUILDINGS)
  const hostileUnits = mainUnits.filter(other => other && other.health > 0 && other.owner !== unit.owner)
  const hostileBuildings = allBuildings.filter(other => other && other.health > 0 && other.owner && other.owner !== unit.owner)
  const friendlyHarvesters = mainUnits.filter(other => other && other.health > 0 && other.owner === unit.owner && other.type === 'harvester' && other !== unit)
  const ownBase = allBuildings.find(other => other && other.health > 0 && other.owner === unit.owner && other.type === 'constructionYard')
  let command = 'attackAndChase'
  let target = null
  if (delivery === 'attackHarvester') target = nearestToUnit(unit, hostileUnits.filter(other => other.type === 'harvester'))
  else if (delivery === 'attackBase') {
    const enemyBases = hostileBuildings.filter(other => other.type === 'constructionYard')
    target = nearestToUnit(unit, enemyBases.length ? enemyBases : hostileBuildings, true)
  }
  else if (delivery === 'defendHarvester') {
    command = 'protect'
    target = nearestToUnit(unit, friendlyHarvesters)
  } else if (delivery === 'defendBase') {
    if (!ownBase) return false
    const commands = getUnitCommandsHandler()
    commands.handleMovementCommand([unit], (ownBase.x + (ownBase.width || 1) / 2) * TILE_SIZE,
      (ownBase.y + (ownBase.height || 1) / 2) * TILE_SIZE, currentGame.mapGrid)
    return true
  } else target = nearestToUnit(unit, hostileUnits) || nearestToUnit(unit, hostileBuildings, true)
  if (!target) return false
  const context = {
    ...policyContext,
    now: getSimulationTime(currentGame),
    units: mainUnits,
    buildings: currentGame.buildings || EMPTY_BUILDINGS,
    factories: currentGame.factories || EMPTY_BUILDINGS,
    mapGrid: currentGame.mapGrid,
    commands: getUnitCommandsHandler()
  }
  return executeUnitCommand(command, unit, { target }, context)
})
const serviceUnitIndex = new ServiceUnitIndex()
const DESTRUCTION_FREEZE_SMOKE_INTERVAL_MS = 180
const DESTRUCTION_FREEZE_SMOKE_COUNT = 3
const DESTRUCTION_FREEZE_SMOKE_SHADE = 0.9

export const updateGame = logPerformance(function updateGame(delta, mapGrid, factories, units, bullets, gameState) {
  unitBuildDeliveryContext.game = gameState
  framePhases.begin(FRAME_PHASE.sim)
  try {
    const now = getSimulationTime(gameState)
    const occupancyMap = gameState.occupancyMap

    updateReplayPlayback()

    if (consumeReplaySimulationHaltFlag()) {
      flushDeferredReplayPlayback()
      finalizeReplayPlaybackIfPending()
      return
    }

    // Check if we're a remote client (not the host)
    const isRemoteClient = !isHost() && gameState.multiplayerSession?.isRemote

    // Process pending remote commands from clients (host only)
    if (isHost()) {
      const remoteCommands = processPendingRemoteCommands()

      const chargePartyProductionCost = (partyId, cost) => {
        const normalizedCost = Number(cost) || 0
        if (normalizedCost <= 0) {
          return true
        }

        if (partyId === gameState.humanPlayer) {
          if ((Number(gameState.money) || 0) < normalizedCost) {
            return false
          }
          gameState.money -= normalizedCost
          return true
        }

        const ownerFactory = (factories || []).find((factory) => (factory.owner || factory.id) === partyId)
        if (!ownerFactory || !Number.isFinite(ownerFactory.budget)) {
          return false
        }

        if (ownerFactory.budget < normalizedCost) {
          return false
        }

        ownerFactory.budget -= normalizedCost
        return true
      }

      remoteCommands.forEach(cmd => {
        if (c5CommandTypes.has(cmd.commandType) && cmd.payload) {
          applyC5Command(cmd.commandType, cmd.payload, cmd.sourcePartyId, units, { ...gameState, mapGrid, occupancyMap })
        } else if (cmd.commandType === COMMAND_TYPES.MAP_ACTION && cmd.payload) {
          applyMapAction(cmd.payload, cmd.sourcePartyId, { units: mainUnits, buildings: gameState.buildings, mapGrid, occupancyMap, commands: getUnitCommandsHandler() })
        } else if (cmd.commandType === COMMAND_TYPES.BUILDING_PLACE && cmd.payload) {
          const { buildingType, x, y, automationCompletion } = cmd.payload
          const owner = cmd.sourcePartyId
          // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
          // civilian orbital payloads are abstract purchases; a placement command
          // for one is rejected defensively (the local UI never sends it).
          if (isCivilianOrbitalPayloadType(buildingType)) {
            if (automationCompletion) broadcastGameCommand(COMMAND_TYPES.AUTOMATION_COMPLETION_ACK, { ...automationCompletion, ownerId: owner, status: 'failed', reason: 'civilian orbital payloads are not placed on the map' })
            return
          }
          if ((buildingType === 'technologyResearchCenter' || buildingType === 'planeFactory' || buildingData[buildingType]?.researchPerk ||
            (acceptsWallPedestal(buildingType) && isWallStructure(mapGrid?.[y]?.[x]?.building))) && !canPlaceBuilding(buildingType, x, y, mapGrid, mainUnits, gameState.buildings, factories, owner)) {
            if (automationCompletion) broadcastGameCommand(COMMAND_TYPES.AUTOMATION_COMPLETION_ACK, { ...automationCompletion, ownerId: owner, status: 'failed', reason: 'the authoritative placement was rejected' })
            return
          }
          const buildCost = Number(buildingCosts?.[buildingType]) || 0

          if (!chargePartyProductionCost(owner, buildCost)) {
            window.logger.warn('[Host] Rejecting BUILDING_PLACE due to insufficient funds:', owner, buildingType, buildCost)
            if (automationCompletion) broadcastGameCommand(COMMAND_TYPES.AUTOMATION_COMPLETION_ACK, { ...automationCompletion, ownerId: owner, status: 'failed', reason: 'the authoritative placement was rejected' })
            return
          }

          const newBuilding = createBuilding(buildingType, x, y)
          newBuilding.owner = owner
          if (!gameState.buildings) gameState.buildings = []
          gameState.buildings.push(newBuilding)
          updateDangerZoneMaps(gameState)
          placeBuilding(newBuilding, mapGrid)
          updatePowerSupply(gameState.buildings, gameState)
          if (automationCompletion) {
            newBuilding.automationCompletion = { ...automationCompletion, ownerId: owner }
            broadcastGameCommand(COMMAND_TYPES.AUTOMATION_COMPLETION_ACK, { ...automationCompletion, ownerId: owner, status: 'completed' })
          }
          recordReplayCommand({
            type: 'build_place',
            owner,
            buildingType,
            buildingId: newBuilding.id,
            targetRef: createReplayEntityReference(newBuilding),
            tilePosition: {
              space: 'tile',
              x,
              y
            }
          }, { source: 'remote-human', playerId: owner })
        } else if (cmd.commandType === COMMAND_TYPES.BUILDING_REPAIR_MANUAL && cmd.payload) {
          const owner = cmd.sourcePartyId
          const building = gameState.buildings.find(item => item.id === cmd.payload.buildingId && item.owner === owner)
          if (queueManualBuildingRepair(gameState, building, owner, now)) {
            recordReplayCommand({ type: COMMAND_TYPES.BUILDING_REPAIR_MANUAL, owner, targetRef: createReplayEntityReference(building) }, { source: 'remote-human', playerId: owner })
          }
        } else if (cmd.commandType === COMMAND_TYPES.BUILDING_REPAIR && cmd.payload) {
          const owner = cmd.sourcePartyId
          const building = gameState.buildings.find(item => item.id === cmd.payload.buildingId && canCommandPolicy(owner, item.owner))
          if (isCommandPerkActive(owner, 'cc.base.do.economy') && startAutomationBuildingRepair(gameState, building, now)) {
            recordReplayCommand({ type: COMMAND_TYPES.BUILDING_REPAIR, owner, targetRef: createReplayEntityReference(building) }, { source: 'automation' })
          }
        } else if (cmd.commandType === COMMAND_TYPES.BUILDING_SELL && cmd.payload) {
          const owner = cmd.sourcePartyId
          const building = gameState.buildings.find(item => item.id === cmd.payload.buildingId)
          if (isSellableBuilding(building, owner, gameState) &&
              (cmd.payload.source !== 'automation' || isCommandPerkActive(owner, 'cc.base.do.economy'))) {
            sellOwnedBuilding(building, owner, gameState, { source: cmd.payload.source || 'remote-human' })
          }
        } else if (cmd.commandType === COMMAND_TYPES.BUILDING_POWER_DISCONNECT && cmd.payload) {
          const owner = cmd.sourcePartyId
          const building = gameState.buildings.find(item => item.id === cmd.payload.buildingId)
          if (building && canToggleBuildingPowerDisconnect(building, owner, gameState)) {
            applyRemoteBuildingPowerDisconnect(building, cmd.payload.disconnected, gameState)
            updatePowerSupply(gameState.buildings, gameState)
          }
        } else if (cmd.commandType === COMMAND_TYPES.UNIT_SELL && cmd.payload) {
          const owner = cmd.sourcePartyId
          const unit = mainUnits.find(unit => unit.id === cmd.payload.unitId)
          const unitRef = createReplayEntityReference(unit)
          if (unit && sellUnitAtWorkshop(unit.id, owner, mainUnits, gameState, factories)) {
            recordReplayCommand({ type: COMMAND_TYPES.UNIT_SELL, owner, unitRef }, { source: 'remote-human', playerId: owner })
          }
        } else if (cmd.commandType === COMMAND_TYPES.AMMO_BATCH_START && cmd.payload) {
          const owner = cmd.sourcePartyId
          if (cmd.payload.owner === owner && cmd.payload.ammoType) {
            applyAmmoBatchCommand(cmd.payload.ammoType, owner)
            recordReplayCommand({ type: COMMAND_TYPES.AMMO_BATCH_START, ammoType: cmd.payload.ammoType, owner }, { source: 'remote-human', playerId: owner })
          }
        } else if (cmd.commandType === COMMAND_TYPES.BRIDGE_REPAIR && cmd.payload) {
          const { unitId, x, y } = cmd.payload
          const tank = mainUnits.find(u => u.id === unitId && u.owner === cmd.sourcePartyId)
          if (tank && orderBridgeRepair([tank], gameState, repairableBridgeAt(mapGrid, x, y))) {
            recordReplayCommand({ type: 'unit_command', owner: tank.owner, command: 'bridge_repair',
              unitIds: [unitId], unitRefs: createReplayUnitReferences([unitId]), x, y },
            { source: 'remote-human', playerId: tank.owner })
          }
        } else if (cmd.commandType === COMMAND_TYPES.UNIT_MOVE && cmd.payload) {
          // Apply unit move command from client
          const { unitIds, targetX, targetY } = cmd.payload
          const partyId = cmd.sourcePartyId
          // Convert pixel coordinates to tile coordinates
          const tileX = Math.floor(targetX / TILE_SIZE)
          const tileY = Math.floor(targetY / TILE_SIZE)
          window.logger('[Host] Processing UNIT_MOVE from party:', partyId, 'unitIds:', unitIds, 'target pixels:', targetX, targetY, 'tiles:', tileX, tileY)
          const unitRefs = createReplayUnitReferences(unitIds)
          const groupMembers = unitIds.map(id => mainUnits.find(u => u.id === id && u.owner === partyId)).filter(Boolean)
          const groundSlots = allocateGroundMoveTiles(groupMembers, targetX, targetY, mapGrid, mainUnits)
          unitIds.forEach(unitId => {
            // Find unit by ID - owner check is implicit since client can only select their own units
            const unit = mainUnits.find(u => u.id === unitId)
            if (unit && !unit.factoryExit) {
              // Verify ownership before applying command
              if (unit.owner === partyId && !unit.transportOperation && !unit.transportTransfer) {
                if (isQuadcopterType(unit.type) && !canOrderQuadcopter(unit)) return
                // Set movement target in TILE coordinates - the movement system will handle pathfinding
                cancelQuadcopterRecovery(unit)
                if (unit.recoveryTask?.mode === 'bridge') unit.recoveryTask = null
                if (unit.type === RESCUE_HELICOPTER) setRescueMove(unit, { x: tileX, y: tileY })
                else if (groundSlots.has(unit.id)) {
                  const slot = groundSlots.get(unit.id)
                  if (!slot) {
                    unit.moveTarget = null
                    unit.path = []
                    return
                  }
                  unit.moveTarget = slot
                  unit.path = []
                } else unit.moveTarget = { x: tileX, y: tileY }
                if (isQuadcopterType(unit.type)) {
                  unit.scoutSupplyOrder = unit.quadcopterStrikeOrder = unit.quadcopterRechargeOrder = null
                  unit.quadcopterWaitAttack = null
                }
                unit.movePatienceResetRequested = true
                unit.attackTarget = null
                unit.guardPosition = null
                unit.mapArrivalAction = null
                if (unit.mapHoldPosition) { unit.mapHoldPosition = null; unit.alertMode = false }
                window.logger('[Host] Unit', unitId, 'moveTarget set to tile', tileX, tileY)
              } else {
                window.logger.warn('[Host] Unit', unitId, 'owner mismatch:', unit.owner, '!==', partyId)
              }
            } else {
              window.logger.warn('[Host] Unit not found:', unitId)
            }
          })
          if (unitRefs.length > 0) {
            recordReplayCommand({
              type: 'unit_command',
              owner: partyId,
              unitIds,
              unitRefs,
              command: 'move',
              targetPos: {
                space: 'world',
                x: targetX,
                y: targetY
              }
            }, { source: 'remote-human', playerId: partyId })
          }
        } else if (cmd.commandType === COMMAND_TYPES.UNIT_ATTACK && cmd.payload) {
          // Apply unit attack command from client
          const { unitIds, targetId, targetX, targetY, battleshipTurretSelections = {} } = cmd.payload
          const partyId = cmd.sourcePartyId
          window.logger('[Host] Processing UNIT_ATTACK from party:', partyId, 'unitIds:', unitIds, 'targetId:', targetId)
          const unitRefs = createReplayUnitReferences(unitIds)
          const replayTarget = mainUnits.find(u => u.id === targetId) ||
            gameState.buildings.find(b => b.id === targetId) ||
            factories.find(f => f.id === targetId) ||
            findCityBuildingById(gameState.mapGrid, targetId)
          unitIds.forEach(unitId => {
            const unit = mainUnits.find(u => u.id === unitId && u.owner === partyId)
            if (unit && !unit.factoryExit && !unit.embarkedOnId) {
              cancelQuadcopterRecovery(unit)
              // Find the target
              const target = mainUnits.find(u => u.id === targetId) ||
                             gameState.buildings.find(b => b.id === targetId) ||
                             factories.find(f => f.id === targetId) ||
                             findCityBuildingById(gameState.mapGrid, targetId)
              if (target && !target.factoryExit) {
                if (isQuadcopterType(unit.type)) {
                  orderQuadcopterStrike(unit, target, gameState)
                  return
                }
                // Combat system uses unit.target, not unit.attackTarget
                if (unit.type === 'battleship') {
                  unit.selectedTurret = battleshipTurretSelections[unit.id] || null
                  setBattleshipTarget(unit, target)
                } else {
                  unit.target = target
                }
                unit.moveTarget = null
                unit.guardPosition = null
                unit.mapArrivalAction = null
                if (unit.mapHoldPosition) { unit.mapHoldPosition = null; unit.alertMode = false }
                unit.path = null // Clear path so unit stops and attacks
                window.logger('[Host] Unit', unitId, 'target set to', target.id || target.type)
              } else if (targetX !== undefined && targetY !== undefined) {
                // Attack move to position - convert pixels to tiles
                const tileX = Math.floor(targetX / TILE_SIZE)
                const tileY = Math.floor(targetY / TILE_SIZE)
                unit.moveTarget = { x: tileX, y: tileY }
                unit.movePatienceResetRequested = true
                unit.target = null
              } else {
                window.logger.warn('[Host] Target not found:', targetId)
              }
            } else {
              window.logger.warn('[Host] Unit not found or owner mismatch:', unitId, partyId)
            }
          })
          if (unitRefs.length > 0) {
            recordReplayCommand({
              type: 'unit_command',
              owner: partyId,
              unitIds,
              unitRefs,
              command: 'attack',
              battleshipTurretSelections,
              ...(targetId ? { targetId } : {}),
              ...(replayTarget ? { targetRef: createReplayEntityReference(replayTarget) } : {}),
              ...(targetX !== undefined && targetY !== undefined
                ? {
                  targetPos: {
                    space: 'world',
                    x: targetX,
                    y: targetY
                  }
                }
                : {})
            }, { source: 'remote-human', playerId: partyId })
          }
        } else if (cmd.commandType === COMMAND_TYPES.UNIT_STOP && cmd.payload) {
          // Apply unit stop command from client
          const { unitIds } = cmd.payload
          const partyId = cmd.sourcePartyId
          const unitRefs = createReplayUnitReferences(unitIds)
          const stoppedUnits = unitIds
            .map(unitId => mainUnits.find(unit => unit.id === unitId && unit.owner === partyId))
            .filter(unit => unit && !unit.factoryExit)
          cancelTransportOperations(stoppedUnits, mainUnits, gameState.occupancyMap)
          unitIds.forEach(unitId => {
            const unit = mainUnits.find(u => u.id === unitId && u.owner === partyId)
            if (unit && !unit.factoryExit) {
              cancelQuadcopterRecovery(unit)
              cancelRescueSupport(unit)
              unit.path = null
              unit.moveTarget = null
              if (isQuadcopterType(unit.type)) {
                unit.scoutSupplyOrder = unit.quadcopterStrikeOrder = unit.quadcopterRechargeOrder = null
                unit.quadcopterWaitAttack = null
              }
              unit.attackTarget = null
              unit.guardPosition = null
              unit.mapArrivalAction = null
              if (unit.mapHoldPosition) { unit.mapHoldPosition = null; unit.alertMode = false }
              clearBattleshipFireControl(unit)
              unit.target = null  // Clear the combat target to stop firing
              unit.forcedAttack = false
              unit.attackQueue = []
              unit.attackGroupTargets = []
            }
          })
          if (unitRefs.length > 0) {
            recordReplayCommand({
              type: 'unit_command',
              owner: partyId,
              unitIds,
              unitRefs,
              command: 'stop_attack'
            }, { source: 'remote-human', playerId: partyId })
          }
        } else if (cmd.commandType === COMMAND_TYPES.UNIT_GUARD && cmd.payload) {
          // Apply unit guard command from client
          const { unitIds, guardX, guardY } = cmd.payload
          const partyId = cmd.sourcePartyId
          unitIds.forEach(unitId => {
            const unit = mainUnits.find(u => u.id === unitId && u.owner === partyId)
            if (unit && !unit.factoryExit) {
              unit.guardPosition = { x: guardX, y: guardY }
              unit.attackTarget = null
            }
          })
        } else if (cmd.commandType === COMMAND_TYPES.UNIT_SPAWN && cmd.payload) {
          // Client requests host to spawn a unit
          const { unitType, factoryId, rallyPoint, automationDelivery, automationCompletion } = cmd.payload
          const completionAck = (status, reason) => {
            if (automationCompletion?.receiptId && automationCompletion?.itemId) broadcastGameCommand(COMMAND_TYPES.AUTOMATION_COMPLETION_ACK, { ...automationCompletion, ownerId: cmd.sourcePartyId, status, reason })
          }
          const partyId = cmd.sourcePartyId
          const unitCost = Number(unitCosts?.[unitType]) || 0

          const aircraft = AIRCRAFT_TYPES.includes(unitType)
          const aircraftProducer = aircraft && gameState.buildings.find(building =>
            building.id === factoryId && isAircraftProducer(building, unitType, partyId))
          if (aircraft && (!aircraftProducer || getAircraftSpawnBlock(aircraftProducer, unitType, mapGrid, occupancyMap))) {
            completionAck('failed', 'an operational aircraft production building with room to spawn is required')
            return
          }
          if (!chargePartyProductionCost(partyId, unitCost)) {
            window.logger.warn('[Host] Rejecting UNIT_SPAWN due to insufficient funds:', partyId, unitType, unitCost)
            completionAck('failed', 'insufficient funds at the authoritative spawn')
            return
          }

          // Find the factory for spawning
          let spawnFactory = aircraftProducer || null
          if (!spawnFactory && factoryId) {
            spawnFactory = gameState.buildings.find(b => b.id === factoryId && b.owner === partyId)
          }

          // Fallback to finding appropriate factory by type
          if (!spawnFactory) {
            const vehicleUnitTypes = ['tank', 'tank-v2', 'rocketTank', 'tank_v1', 'tank-v3', 'lightTank', 'harvester', 'ambulance', 'fireEngine', 'tankerTruck', 'ammunitionTruck', 'recoveryTank', 'howitzer', 'mineLayer', 'mineSweeper']
            if (vehicleUnitTypes.includes(unitType)) {
              spawnFactory = gameState.buildings.find(b => b.type === 'vehicleFactory' && b.owner === partyId)
            }
          }

          if (spawnFactory) {
            const newUnit = spawnUnit(
              spawnFactory,
              unitType,
              mainUnits,
              mapGrid,
              rallyPoint,
              gameState.occupancyMap
            )
            if (newUnit) {
              newUnit.owner = partyId
              newUnit.productionCompletedAt = getSimulationTime(gameState)
              mainUnits.push(newUnit)
              applyUnitBuildDelivery(newUnit, automationDelivery)
              if (automationCompletion) newUnit.automationCompletion = { ...automationCompletion, ownerId: partyId }
              completionAck('completed')
              recordReplayCommand({
                type: 'unit_spawn',
                owner: partyId,
                unitType,
                factoryId: spawnFactory.id,
                factoryRef: createReplayEntityReference(spawnFactory),
                rallyPoint: rallyPoint
                  ? {
                    space: 'tile',
                    x: rallyPoint.x,
                    y: rallyPoint.y
                  }
                  : null,
                unitId: newUnit.id,
                unitRef: createReplayUnitReference(newUnit)
              }, { source: 'remote-human', playerId: partyId })
            } else completionAck('failed', 'the authoritative spawn was blocked')
          } else completionAck('failed', 'the production building was lost')
        }
        // Note: CLIENT_STATE_UPDATE is no longer processed - host is authoritative
      })
    }

    if (gameState.gamePaused) {
      return
    }

    // Update game time (both host and client need this for animations)
    updateGameTime(gameState, delta)

    if (!isRemoteClient) updateFactoryExits(units, gameState.buildings || EMPTY_BUILDINGS, mapGrid, occupancyMap, delta, false, factoryExitFindPath, factoryExitCompleted)

    // Update unit interpolation for smooth movement on remote clients
    // This must be called every frame to interpolate between host snapshots
    if (isRemoteClient) {
      updateUnitInterpolation() // Also handles bullet interpolation
    }

    // Update movement speeds for all units based on speed multiplier
    units.forEach(unit => {
      unit.effectiveSpeed = unit.speed
    })

    // Clean up unit selection - prevent null references
    cleanupDestroyedSelectedUnits()

    // Handle right-click deselection
    handleRightClickDeselect(gameState, units)

    // Keep camera focused on followed unit when enabled
    updateCameraFollow(gameState, units, mapGrid)

    // Base automation runs on every client, for that client's own player only.
    basePolicyContext.owner = gameState.humanPlayer
    basePolicyContext.units = units
    basePolicyContext.mapGrid = mapGrid
    basePolicyContext.buildings = gameState.buildings || EMPTY_BUILDINGS
    basePolicyContext.factories = factories || EMPTY_BUILDINGS
    updateBasePolicies(basePolicyContext, now)

    // Purely visual, client-local ground track marks (simulation time, pause-aware).
    updateTrackMarks(units, mapGrid, getSimulationTime(gameState))

    // === HOST-ONLY GAME LOGIC ===
    // Remote clients skip all game simulation - they receive state from host
    if (!isRemoteClient) {
      const unitCommands = getUnitCommandsHandler()
      updateCrewlessRetrofits(units, gameState.buildings || EMPTY_BUILDINGS, delta, mapGrid, unitCommands && ((unit, tile) => {
        withoutUnitCommandBroadcast(() => runAsPolicy(() => unitCommands.handleMovementCommand(
          [unit], (tile.x + 0.5) * TILE_SIZE, (tile.y + 0.5) * TILE_SIZE, mapGrid
        )))
        return Boolean(unit.path?.length)
      }), gameState.powerSupplyByOwner, owner => notifyCrewlessCapacity(gameState, owner))
      beginCommandCenterTick()
      // Rebuild spatial quadtree for efficient neighbor queries this frame
      rebuildSpatialQuadtree(units)

      // Process queued unit commands before running unit systems
      processCommandQueues(units, mapGrid, unitCommands, gameState.buildings)

      // Programmable unit policies (no-op for units without bindings)
      policyContext.units = units
      policyContext.mapGrid = mapGrid
      policyContext.buildings = gameState.buildings || EMPTY_BUILDINGS
      policyContext.factories = factories || EMPTY_BUILDINGS
      policyContext.commands = unitCommands
      policyContext.bullets = bullets
      updateUnitPolicies(units, policyContext, now)
      updatePatrols(units, policyContext, now)

      // Apply remote control inputs for selected tanks
      updateRemoteControlledUnits(units, bullets, mapGrid, occupancyMap)

      // Unit system updates
      units.forEach(unit => {
        updateGuardBehavior(unit, mapGrid, occupancyMap, now)
        updateAirGuard(unit, units, now)
      })
      updateCombatStances(units, gameState, mapGrid, unitCommands, now)
      updateNavalFleet(units, bullets, mapGrid, gameState, now, delta)
      updateAircraftDeliveries(units, gameState, mapGrid, occupancyMap, getSimulationTime(gameState), delta)
      updateC5GalaxySystem(units, mapGrid, gameState, gameState.frameCount || 0)
      framePhases.begin(FRAME_PHASE.movement)
      updateUnitMovement(units, mapGrid, occupancyMap, gameState, now, factories, bullets, delta)
      updateSpawnExit(units, factories, mapGrid, occupancyMap)
      framePhases.end(FRAME_PHASE.movement)
      framePhases.begin(FRAME_PHASE.combat)
      resolveAiAllianceOffers(gameState, gameState.buildings)
      updateUnitCombat(units, bullets, mapGrid, gameState, now)
      framePhases.end(FRAME_PHASE.combat)
      updateHarvesterLogic(units, mapGrid, occupancyMap, gameState, factories, now)
      updateWorkshopLogic(units, gameState.buildings, mapGrid, delta)

      serviceUnitIndex.rebuild(units)
      let quadRecoveryContext
      for (const tank of serviceUnitIndex.recoveryTanks) {
        if (!tank.quadRecoveryOrder && !tank.quadRecoveryCargo?.length) continue
        quadRecoveryContext ||= { units, state: gameState, mapGrid, occupancyMap, selectedUnits }
        tickQuadcopterRecovery(tank, quadRecoveryContext, serviceUnitIndex.byId)
      }
      updateRecoveryTankLogic(units, gameState, delta, serviceUnitIndex)

      updateSupplyReturns(units, gameState, mapGrid, occupancyMap)
      openRefuelPumpFrame()
      updateHospitalLogic(units, gameState.buildings, gameState, delta)
      updateAmbulanceLogic(units, gameState, delta, serviceUnitIndex)
      updateGasStationLogic(units, gameState.buildings, gameState, delta)
      updateAmmunitionSystem(units, gameState.buildings, gameState, delta)
      updateAmmoProduction(units, gameState.buildings, mapGrid, delta)
      updateAmmoTabButtons()
      updateNavalFireStatuses(units, gameState, delta)
      updateShipyardServiceLogic(units, gameState.buildings, mapGrid, delta)
      updateLocalNavalFireService(units, gameState, delta)
      updateHelipadLogic(units, gameState.buildings, gameState, delta)
      updateFireSystem(units, gameState, mapGrid, delta, factoryExitFindPath)
      updateOilTrailEffects(gameState, mapGrid, units, delta)
      updateTankerTruckLogic(units, gameState, delta, serviceUnitIndex)
      closeRefuelPumpFrame()
      updateAmmunitionTruckLogic(units, gameState, delta)
      // Update mine system (arming, etc.)
      updateMines(now)
      // Update mine layer behavior (deployment, auto-refill)
      updateMineLayerBehavior(units, now)
      // Update mine sweeper behavior (sweeping mode, speed, dust)
      updateMineSweeperBehavior(units, gameState, now)
      // Handle self-repair for level 3 units
      units.forEach(unit => {
        observeOilLeak(unit, gameState, mapGrid, undefined, delta)
        if (unit.oilBurningUntil) updateOilBurningUnit(unit, gameState, delta, mapGrid, igniteTile)
        handleSelfRepair(unit, now)
      })

      framePhases.begin(FRAME_PHASE.pathfinding)
      updateGlobalPathfinding(units, mapGrid, occupancyMap, gameState)
      framePhases.end(FRAME_PHASE.pathfinding)

      // Bullet system updates
      updateBullets(bullets, units, factories, gameState, mapGrid)

      // Update wreck inertia and drift after impacts
      updateWreckPhysics(gameState, units, delta)
      updateUnitCoverAssociations(units, gameState, mapGrid)

      // Building system updates
      updateDefencePolicies(gameState.buildings || EMPTY_BUILDINGS, policyContext, now)
      updateBuildings(gameState, units, bullets, factories, mapGrid, delta)

      // Tesla Coil effects
      updateTeslaCoilEffects(units)

      // Unit collision resolution
      updateUnitCollisions(units, mapGrid)

      // Ore spreading mechanism
      updateOreSpread(gameState, mapGrid, factories)

      // Cleanup destroyed units
      cleanupDestroyedUnits(units, gameState)

      // Cleanup destroyed factories
      cleanupDestroyedFactories(factories, mapGrid, gameState)

      // Cleanup sound cooldowns for destroyed units
      cleanupSoundCooldowns(units)

      // Check for game end conditions after factory/building destruction
      checkGameEndConditions(factories, gameState)

      framePhases.begin(FRAME_PHASE.ai)
      updateEnemyAI(units, factories, bullets, mapGrid, gameState)
      const aiOwners = [...new Set((gameState.buildings || []).map(building => building.owner).filter(owner => owner && owner !== gameState.humanPlayer))]
      aiOwners.forEach(owner => updateAiAmmoProduction(owner, gameState.buildings, units, now))
      framePhases.end(FRAME_PHASE.ai)

      // FEAT-13b637dcecd34cd18c1e5dcdd363d411 — own assistant only, default off.
      updateAiaAssistant(gameState, now, { units })

      // Update buildings under repair
      if (gameState.buildingsUnderRepair && gameState.buildingsUnderRepair.length > 0) {
        updateBuildingsUnderRepair(gameState, now)
      }

      // Update buildings awaiting repair (countdown for buildings under attack)
      updateBuildingsAwaitingRepair(gameState, now)

      // Self-repair for level 3 units
      handleSelfRepair(units, now)
    }
    // === END HOST-ONLY GAME LOGIC ===

    // === VISUAL UPDATES (both host and client) ===
    // Ensure smoke particle array exists before checking length
    if (!Array.isArray(gameState.smokeParticles)) {
      gameState.smokeParticles = []
    }

    // Emit smoke for heavily damaged ground vehicles
    const unitSmokeLimit = MAX_SMOKE_PARTICLES * UNIT_SMOKE_SOFT_CAP_RATIO

    units.forEach(unit => {
      // Ensure maxHealth is valid (fix for loaded games with missing maxHealth)
      const maxHealth = unit.maxHealth || unit.health || 100
      const healthRatio = unit.health / maxHealth
      const isInDestructionFreeze =
        unit.health <= 0 &&
        Number.isFinite(unit.destructionQueuedAt) &&
        unit.destructionExplosionSpawned !== true

      // Check if unit type should emit smoke when heavily damaged
      // Uses string.includes('tank') to match tank_v1, tank-v2, tank-v3, rocketTank
      const unitType = typeof unit.type === 'string' ? unit.type : ''
      const isSmokeEmittingType =
        unitType.includes('tank') ||
        unitType === 'harvester' ||
        unitType === 'howitzer' ||
        unitType === 'recoveryTank'

      const shouldEmitSmoke = (healthRatio < 0.25 || isInDestructionFreeze) && isSmokeEmittingType

      if (shouldEmitSmoke) {
        if (gameState.smokeParticles.length >= unitSmokeLimit) {
          return
        }

        const smokeInterval = isInDestructionFreeze
          ? DESTRUCTION_FREEZE_SMOKE_INTERVAL_MS
          : SMOKE_EMIT_INTERVAL
        if (!unit.lastSmokeTime || now - unit.lastSmokeTime > smokeInterval) {
          // Emit smoke from the BACK of the unit (opposite to direction of travel)
          // direction = 0 means facing right (east), so back is to the left (west)
          const direction = unit.direction || 0
          const offsetX = -Math.cos(direction) * TILE_SIZE * 0.35
          const offsetY = -Math.sin(direction) * TILE_SIZE * 0.35

          const particleCount = isInDestructionFreeze ? DESTRUCTION_FREEZE_SMOKE_COUNT : 1
          const smokeShade = isInDestructionFreeze ? DESTRUCTION_FREEZE_SMOKE_SHADE : 0
          emitSmokeParticles(
            gameState,
            unit.x + TILE_SIZE / 2 + offsetX,
            unit.y + TILE_SIZE / 2 + offsetY,
            now,
            { count: particleCount, smokeShade }
          )
          unit.lastSmokeTime = now
        }
      }
    })

    // Emit smoke for buildings with smoke spots
    // Performance optimization: Use cached scale factors instead of computing per-frame
    if (gameState.buildings && gameState.buildings.length > 0) {
      gameState.buildings.forEach(building => {
        const buildingConfig = buildingData[building.type]
        if (
          !buildingConfig?.smokeSpots?.length
        ) {
          return // Skip buildings without smoke spots
        }

        if (!building.constructionFinished) {
          return // Do not emit smoke before construction animation completes
        }

        // Initialize smoke emission tracking for each spot if not exists (legacy building support)
        if (!building.smokeEmissionTrackers) {
          building.smokeEmissionTrackers = buildingConfig.smokeSpots.map(() => ({
            lastEmissionTime: 0,
            emissionStage: 0
          }))
        }

        // Check if smoke scales are cached; if not, attempt to cache them
        if (!building.smokeScalesCached) {
          cacheBuildingSmokeScales(building, buildingConfig)
          // If still not cached after attempt, skip this frame
          if (!building.smokeScalesCached) {
            return
          }
        }

        // Keep the existing readiness and emission timing; align cosmetic
        // source spots with perspective art without changing the saved cache.
        const cachedSpots = getProjectedBuildingSmokeSpots(building, buildingConfig) || building.cachedSmokeSpots
        const buildingOriginX = building.x * TILE_SIZE
        const buildingOriginY = building.y * TILE_SIZE

        // Emit smoke from each smoke spot using cached coordinates
        cachedSpots.forEach((cachedSpot, spotIndex) => {
          const tracker = building.smokeEmissionTrackers[spotIndex]
          const timeSinceLastEmission = now - tracker.lastEmissionTime

          if (timeSinceLastEmission > BUILDING_SMOKE_EMIT_INTERVAL) {
            // Use pre-calculated scaled coordinates
            const smokeX = buildingOriginX + cachedSpot.scaledX
            const smokeY = buildingOriginY + cachedSpot.scaledY

            // Emit more particles per puff for visible building smoke
            emitSmokeParticles(gameState, smokeX, smokeY, now, BUILDING_SMOKE_PARTICLE_COUNT)

            tracker.lastEmissionTime = now
            tracker.emissionStage = (tracker.emissionStage + 1) % 4
          }
        })
      })
    }

    // Cleanup destroyed attack group targets (visual cleanup, safe for client)
    cleanupAttackGroupTargets(gameState)

    // Explosion effects (visual, both need this)
    updateExplosions(gameState)
    updateSmokeParticles(gameState)
    updateDustParticles(gameState)

    framePhases.begin(FRAME_PHASE.fog)
    updateShadowOfWar(gameState, units, mapGrid, factories)
    noteVisibleEnemies(units, gameState.buildings)
    framePhases.end(FRAME_PHASE.fog)

    // Log status changes for units with logging enabled
    units.forEach(unit => {
      if (unit.loggingEnabled) {
        logUnitStatus(unit)
      }
    })

    syncFireAudio(units, gameState, mapGrid)
    flushDeferredReplayPlayback()
    finalizeReplayPlaybackIfPending()

  } catch (error) {
    console.error('Critical error in updateGame:', error)
    console.trace() // Add stack trace to see exactly where the error occurs
    // Don't allow the game to completely crash
  } finally {
    endCommandCenterTick()
    framePhases.end(FRAME_PHASE.sim)
  }
}, false)

// Re-export Tesla Coil effects for backward compatibility
export { updateTeslaCoilEffects }

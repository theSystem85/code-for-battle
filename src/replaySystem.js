import { sulfurSessionSeedSuffix } from './game/ammoProduction/sulfur.js'
import { setGamePauseIcon } from './ui/pauseButtonIcon.js'
import { isOrdinaryBlueprintReservation } from './planning/ordinaryBlueprintPolicy.js'
import { applyFlameCarpet } from './game/oilTrails.js'
import { parkQuadcopter, resumeParkedQuadcopter } from './game/quadcopterBattery.js'
import { orderQuadcopterWaitAttack } from './game/quadcopterWaitAttack.js'
import { cancelRescueSupport, orderRescueGroup, setRescueAuto } from './game/rescueSupport.js'
import { orderQuadcopterRecharge } from './game/quadcopterRecharge.js'
import { cancelQuadcopterRecovery, orderQuadcopterRecovery, orderQuadcopterRecoveryGroup } from './game/quadcopterRecovery.js'
import { isQuadcopterType } from './production/aircraftProductionRules.js'
import { orderScoutSupply } from './game/scoutQuadcopter.js'
import { beginCrewlessRetrofit } from './game/crewlessRetrofits.js'
import { repairableBridgeAt } from './game/bridgeRoads.js'
import { orderBridgeRepair } from './game/bridgeRepair.js'
import { applyDiplomacyCommand } from './game/diplomacy.js'
import { setCombatStance } from './game/combatStances.js'
import { getSimulationTime } from './game/time.js'
import { startAutomationBuildingRepair } from './buildings.js'
import { queueManualBuildingRepair } from './game/manualBuildingRepair.js'
import { sellOwnedBuilding } from './buildingSellHandler.js'
import { applyRemoteBuildingPowerDisconnect } from './game/buildingPowerDisconnect.js'
import { appendMoveWaypoint } from './game/moveWaypoints.js'
import { beginPatrol } from './game/patrolRoutes.js'
import { sellUnitAtWorkshop } from './game/sellUnitAtWorkshop.js'
import { applyPerkPurchase } from './perks/perkState.js'
import { applyRecordedOrbitalOrder, applyRecordedOrbitalLanePromotion, hasLegacyOrbitalOrders, hasPristineNpcOnlyHumanAccount, restoreOrbitalPurchaseRuntime } from './game/orbitalPurchaseRuntime.js'
import { COMMAND_TYPES } from './network/commandTypes.js'
import { findCityBuildingById } from './game/cityBuildings.js'
import { restoreBaseAutomationRuntime } from './policies/basePolicyEngine.js'
import { restoreCompletionReceipt } from './policies/completionReceipts.js'
import { applyRecordedAutomationUnitCommand, applyRecordedAutomationRuntime, applyRecordedAutomationDefenceIntent } from './policies/automationReplay.js'
import { applyAutomationMutation } from './policies/policyStore.js'
import { gameState } from './gameState.js'
import { TILE_SIZE } from './config.js'
import { saveGame, loadGameFromState, updateSaveGamesList } from './saveGame.js'
import { decodeSaveObject } from './saveFormat.js'
import { showNotification } from './ui/notifications.js'
import { runWithLoadingScreen } from './ui/loadingScreen.js'
import { applyGameTickOutput } from './ai-api/applier.js'
import { productionQueue } from './productionQueue.js'
import { CheatSystem } from './input/cheatSystem.js'
import { UnitCommandsHandler } from './input/unitCommands.js'
import { createBuilding, canPlaceBuilding, placeBuilding, updatePowerSupply } from './buildings.js'
import { canPlaceBuilding as validateBuildingPlacement } from './validation/buildingPlacement.js'
import { spawnUnit } from './units.js'
import { getBuildingIdentifier } from './utils.js'
import { getWreckById } from './game/unitWreckManager.js'
import { initiateRetreat } from './behaviours/retreat.js'
import { updateDangerZoneMaps } from './game/dangerZoneMap.js'
import { spawnEnemyUnit } from './ai/enemySpawner.js'
import { initializeSessionRNG } from './network/deterministicRandom.js'
import { terminateAllSounds } from './sound.js'
import { clearBattleshipFireControl } from './game/battleshipTurrets.js'
import { cancelTransportOperations } from './game/transportOperationCancellation.js'
import { getStoredEntries, getStoredItem, isGameStorageAvailable, removeStoredItem, setStoredItem } from './storage/indexedDbStorage.js'
import {
  createReplayUnitReference,
  recordReplayCommand
} from './replayCommandPrimitives.js'

export {
  createReplayEntityReference,
  createReplayUnitReference,
  recordReplayCommand
} from './replayCommandPrimitives.js'

const REPLAY_STORAGE_PREFIX = 'rts_replay_'
const TEMP_BASELINE_LABEL_PREFIX = '__replay_baseline__'
const replayUnitCommandsHandler = new UnitCommandsHandler()

function sanitizeFileSegment(value, fallback) {
  const cleaned = String(value || '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
  return cleaned || fallback
}

function buildReplayExportFilename(label, time) {
  const safeLabel = sanitizeFileSegment(label, 'replay')
  const safeDate = Number.isFinite(time)
    ? new Date(time).toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', 'Z')
    : 'unknown-date'
  return `${safeDate}_${safeLabel}.json`
}

function getNowMs() {
  return Number.isFinite(gameState.simulationTime) ? gameState.simulationTime : Date.now()
}

function deriveReplaySessionSeed(state = gameState) {
  return [
    state.mapSeed || '1',
    state.mapTilesX || 0,
    state.mapTilesY || 0,
    state.playerCount || 2,
    Number.isFinite(state.mapOreFieldCount) ? state.mapOreFieldCount : 8,
    Number.isFinite(state.mapOreTotalValue) ? state.mapOreTotalValue : 64000
  ].join(':') + sulfurSessionSeedSuffix(state)
}

function ensureReplayDeterminism(state = gameState) {
  initializeSessionRNG(deriveReplaySessionSeed(state), true)
}

function buildReplayActionId(command, replay) {
  return [
    'replay',
    replay.playbackCursor,
    Number.isFinite(command?.at) ? command.at : 0,
    command?.type || 'unknown',
    command?.owner || 'neutral'
  ].join('_')
}

function ensureReplayState() {
  if (!gameState.replay) {
    gameState.replay = {
      recordingActive: false,
      recordingStartedAt: 0,
      recordingLabel: '',
      recordingStartedWallClock: 0,
      commands: [],
      baselineState: null,
      playbackActive: false,
      playbackFinished: false,
      playbackStartedAt: 0,
      playbackCursor: 0,
      playbackCommands: [],
      unitIdAliases: {},
      deferredPlaybackEntries: [],
      pendingPlaybackCompletion: false,
      haltSimulationTick: false
    }
  }
  if (!gameState.replay.unitIdAliases || typeof gameState.replay.unitIdAliases !== 'object') {
    gameState.replay.unitIdAliases = {}
  }
  return gameState.replay
}

function buildReplayStorageKey(label) {
  return `${REPLAY_STORAGE_PREFIX}${label}`
}

function serializeReplay({ label, startedAt, baselineState, commands }) {
  const durationMs = commands.length > 0 ? (commands[commands.length - 1].at || 0) : 0
  return {
    label,
    time: Date.now(),
    startedAt,
    startedAtWallClock: ensureReplayState().recordingStartedWallClock || Date.now(),
    durationMs,
    baselineState,
    commands
  }
}

function formatDuration(durationMs = 0) {
  const totalSeconds = Math.max(0, Math.floor((durationMs || 0) / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function formatReplayTimestamp(timestamp) {
  const date = new Date(timestamp)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const seconds = String(date.getSeconds()).padStart(2, '0')
  return `${year}/${month}/${day}, ${hours}:${minutes}:${seconds}`
}

function formatReplayListLabel(timestamp, durationMs = 0) {
  return `${formatReplayTimestamp(timestamp)}, ${formatDuration(durationMs)}`
}

function syncPauseButtonIcon() {
  setGamePauseIcon(gameState.gamePaused)
}

function captureBaselineState() {
  const replay = ensureReplayState()
  const baselineLabel = `${TEMP_BASELINE_LABEL_PREFIX}${Date.now()}`
  const baselineKey = `rts_save_${baselineLabel}`
  saveGame(baselineLabel)
  try {
    const raw = getStoredItem(baselineKey)
    if (!raw) return null
    const parsed = decodeSaveObject(raw)
    replay.baselineState = parsed.state || null
    return replay.baselineState
  } finally {
    removeStoredItem(baselineKey)
    updateSaveGamesList()
  }
}

function getReplayUnitCommandsHandler() {
  return typeof window !== 'undefined' ? window.unitCommandsHandler || null : null
}

function getReplayKeyboardHandler() {
  return typeof window !== 'undefined' ? window.keyboardHandler || null : null
}

function getReplaySelectedUnitsRef() {
  return typeof window !== 'undefined' ? window.selectedUnitsRef || null : null
}

function getReplayRemoteControlApi() {
  return typeof window !== 'undefined' ? window.remoteControlApi || null : null
}

function getReplayUnitsByIds(unitIds = []) {
  const units = Array.isArray(gameState.units) ? gameState.units : []
  const idSet = new Set(Array.isArray(unitIds) ? unitIds : [])
  return units.filter(unit => unit && idSet.has(unit.id))
}

function getReplayUnitAliasMap() {
  return ensureReplayState().unitIdAliases
}

function getReplayReservedLiveUnitIds(excludedRecordedIds = []) {
  const excluded = new Set(Array.isArray(excludedRecordedIds) ? excludedRecordedIds : [])
  return new Set(
    Object.entries(getReplayUnitAliasMap())
      .filter(([recordedId, liveId]) => liveId && !excluded.has(recordedId))
      .map(([, liveId]) => liveId)
  )
}

function resolveReplayUnitByReference(reference, command, reservedLiveIds, usedLiveIds) {
  let candidates = (gameState.units || []).filter(unit => {
    if (!unit || unit.isBuilding) return false
    if (usedLiveIds.has(unit.id)) return false
    if (reservedLiveIds.has(unit.id)) return false
    return true
  })

  const owner = reference?.owner || command?.owner || null
  if (owner) {
    candidates = candidates.filter(unit => unit.owner === owner)
  }

  if (reference?.type) {
    candidates = candidates.filter(unit => unit.type === reference.type)
  }

  if (Number.isFinite(reference?.replaySpawnOrdinal)) {
    const ordinalMatch = candidates.find(unit => unit.replaySpawnOrdinal === reference.replaySpawnOrdinal)
    if (ordinalMatch) {
      return ordinalMatch
    }
  }

  const referenceBuildDuration = Number.isFinite(reference?.buildDuration) ? reference.buildDuration : null
  candidates.sort((left, right) => {
    const leftOrdinal = Number.isFinite(left.replaySpawnOrdinal) ? left.replaySpawnOrdinal : Number.MAX_SAFE_INTEGER
    const rightOrdinal = Number.isFinite(right.replaySpawnOrdinal) ? right.replaySpawnOrdinal : Number.MAX_SAFE_INTEGER
    if (leftOrdinal !== rightOrdinal) {
      return leftOrdinal - rightOrdinal
    }

    if (referenceBuildDuration !== null) {
      const leftDurationDelta = Math.abs((left.buildDuration || 0) - referenceBuildDuration)
      const rightDurationDelta = Math.abs((right.buildDuration || 0) - referenceBuildDuration)
      if (leftDurationDelta !== rightDurationDelta) {
        return leftDurationDelta - rightDurationDelta
      }
    }

    return String(left.id || '').localeCompare(String(right.id || ''))
  })

  return candidates[0] || null
}

function resolveReplayCommandUnits(command = {}) {
  const recordedIds = Array.isArray(command.unitIds) ? command.unitIds.filter(Boolean) : []
  const unitRefs = Array.isArray(command.unitRefs) ? command.unitRefs : []
  const aliasMap = getReplayUnitAliasMap()
  const reservedLiveIds = getReplayReservedLiveUnitIds(recordedIds)
  const usedLiveIds = new Set()
  const count = Math.max(recordedIds.length, unitRefs.length)
  const resolved = []

  for (let index = 0; index < count; index++) {
    const recordedId = recordedIds[index] || unitRefs[index]?.id || null
    let unit = null

    if (recordedId) {
      unit = (gameState.units || []).find(candidate => candidate && candidate.id === recordedId) || null
      if (!unit && aliasMap[recordedId]) {
        unit = (gameState.units || []).find(candidate => candidate && candidate.id === aliasMap[recordedId]) || null
      }
    }

    if (!unit) {
      unit = resolveReplayUnitByReference(unitRefs[index], command, reservedLiveIds, usedLiveIds)
      if (unit && recordedId) {
        aliasMap[recordedId] = unit.id
      }
    }

    if (!unit || unit.factoryExit || usedLiveIds.has(unit.id)) {
      continue
    }

    usedLiveIds.add(unit.id)
    resolved.push(unit)
  }

  return resolved
}

function findReplayTargetById(id) {
  if (!id) {
    return null
  }

  return (gameState.units || []).find(unit => unit && unit.id === id) ||
    (gameState.buildings || []).find(building => building && getBuildingIdentifier(building) === id) ||
    (gameState.buildings || []).find(building => building && building.id === id) ||
    getWreckById(gameState, id) ||
    null
}

function resolveReplayEntityReference(reference) {
  if (!reference || typeof reference !== 'object') {
    return null
  }

  if (reference.kind === 'unit') {
    const units = Array.isArray(gameState.units) ? gameState.units : []
    let unit = null

    if (reference.id) {
      unit = units.find(candidate => candidate && candidate.id === reference.id) || null
      if (!unit) {
        const aliasId = getReplayUnitAliasMap()?.[reference.id]
        if (aliasId) {
          unit = units.find(candidate => candidate && candidate.id === aliasId) || null
        }
      }
    }

    if (!unit) {
      unit = resolveReplayUnitByReference(reference, { owner: reference.owner || null }, new Set(), new Set())
    }

    return unit || null
  }

  if (reference.kind === 'building') {
    return (gameState.buildings || []).find(building => {
      if (!building) return false
      if (reference.id && getBuildingIdentifier(building) === reference.id) return true
      return building.type === reference.type && building.x === reference.x && building.y === reference.y
    }) || null
  }

  if (reference.kind === 'city') {
    return findCityBuildingById(gameState.mapGrid, reference.id)
  }

  if (reference.kind === 'wreck') {
    return getWreckById(gameState, reference.id) || null
  }

  if (reference.kind === 'ore') {
    return { x: reference.x, y: reference.y }
  }

  if (reference.kind === 'ground') {
    return {
      id: reference.id || `ground_${reference.tileX}_${reference.tileY}`,
      type: 'groundTarget',
      x: reference.x,
      y: reference.y,
      tileX: reference.tileX,
      tileY: reference.tileY,
      health: 1,
      maxHealth: 1,
      isGroundTarget: true
    }
  }

  return null
}

function resolveReplayCommandTarget(command) {
  return resolveReplayEntityReference(command?.targetRef) || findReplayTargetById(command?.targetId)
}

function normalizeReplayRallyPoint(rallyPoint) {
  if (!rallyPoint || typeof rallyPoint !== 'object') {
    return null
  }

  if (rallyPoint.space === 'world') {
    return {
      x: Math.floor(rallyPoint.x / TILE_SIZE),
      y: Math.floor(rallyPoint.y / TILE_SIZE)
    }
  }

  if (Number.isFinite(rallyPoint.x) && Number.isFinite(rallyPoint.y)) {
    return {
      x: rallyPoint.x,
      y: rallyPoint.y
    }
  }

  return null
}

function normalizeReplayTilePosition(position) {
  if (!position || typeof position !== 'object') {
    return null
  }

  if (position.space === 'world') {
    return {
      x: Math.floor(position.x / TILE_SIZE),
      y: Math.floor(position.y / TILE_SIZE)
    }
  }

  if (Number.isFinite(position.x) && Number.isFinite(position.y)) {
    return {
      x: position.x,
      y: position.y
    }
  }

  return null
}

function normalizeReplayWorldPosition(position) {
  if (!position || typeof position !== 'object') {
    return null
  }

  if (position.space === 'tile') {
    return {
      x: (position.x + 0.5) * TILE_SIZE,
      y: (position.y + 0.5) * TILE_SIZE
    }
  }

  if (Number.isFinite(position.x) && Number.isFinite(position.y)) {
    return {
      x: position.x,
      y: position.y
    }
  }

  return null
}

function placeReplayBuilding(command, recordedClassicAiPlacement = false) {
  const tilePosition = normalizeReplayTilePosition(command.tilePosition)
  if (!tilePosition) {
    return false
  }

  const existingBuilding = resolveReplayEntityReference(command.targetRef) || findReplayTargetById(command.buildingId)
  if (existingBuilding) {
    return true
  }

  const units = Array.isArray(gameState.units) ? gameState.units : []
  const buildings = Array.isArray(gameState.buildings) ? gameState.buildings : []
  const factories = Array.isArray(gameState.factories) ? gameState.factories : []
  const mapGrid = gameState.mapGrid || []

  // BUG-5980d8e2b4574fe2ab0b9a4a160c5053: AI fallback can use out-of-range or reserved tiles.
  // Playback restores the committed choice while still checking physical validity.
  const allowed = recordedClassicAiPlacement
    ? validateBuildingPlacement(command.buildingType, tilePosition.x, tilePosition.y, mapGrid, units, buildings, factories, command.owner, { recordedClassicAiPlacement })
    : canPlaceBuilding(command.buildingType, tilePosition.x, tilePosition.y, mapGrid, units, buildings, factories, command.owner)
  if (!allowed) {
    return false
  }

  const building = createBuilding(command.buildingType, tilePosition.x, tilePosition.y)
  building.owner = command.owner || building.owner
  if (command.buildingId) {
    building.id = command.buildingId
  }
  if (command.targetRef?.id) {
    building.id = command.targetRef.id
  }
  if (command.rallyPoint) {
    building.rallyPoint = normalizeReplayRallyPoint(command.rallyPoint)
  }

  gameState.buildings.push(building)
  updateDangerZoneMaps(gameState)
  placeBuilding(building, mapGrid)
  updatePowerSupply(gameState.buildings, gameState)
  return true
}

function replaySpawnUnit(command, metadata = {}) {
  const spawnBuilding = resolveReplayEntityReference(command.factoryRef) || findReplayTargetById(command.factoryId)
  if (!spawnBuilding) {
    return false
  }

  const targetId = command.unitRef?.id || command.unitId || null
  if (targetId && (gameState.units || []).some(unit => unit && unit.id === targetId)) {
    return true
  }

  const unitOptions = {
    id: command.unitRef?.id || null,
    replaySpawnOrdinal: command.unitRef?.replaySpawnOrdinal ?? null,
    buildDuration: command.unitRef?.buildDuration ?? null
  }

  const newUnit = metadata?.source === 'remote-human'
    ? spawnUnit(
      spawnBuilding,
      command.unitType,
      gameState.units || [],
      gameState.mapGrid || [],
      normalizeReplayRallyPoint(command.rallyPoint),
      gameState.occupancyMap,
      unitOptions
    )
    : spawnEnemyUnit(
      spawnBuilding,
      command.unitType,
      gameState.units || [],
      gameState.mapGrid || [],
      gameState,
      getNowMs(),
      command.owner,
      unitOptions
    )

  if (!newUnit) {
    return false
  }

  if (metadata?.source === 'remote-human') {
    newUnit.owner = command.owner || newUnit.owner
  }

  if (!(gameState.units || []).includes(newUnit)) {
    gameState.units.push(newUnit)
  }
  return true
}

export function createReplayUnitReferences(unitsOrIds = []) {
  const sourceItems = Array.isArray(unitsOrIds) ? unitsOrIds : []
  const liveUnits = Array.isArray(gameState.units) ? gameState.units : []

  return sourceItems
    .map(item => {
      if (item && typeof item === 'object') {
        return createReplayUnitReference(item)
      }
      return createReplayUnitReference(liveUnits.find(unit => unit && unit.id === item))
    })
    .filter(Boolean)
}

function stopReplayUnitsAttacking(selectedUnits) {
  cancelTransportOperations(selectedUnits, gameState.units || [], gameState.occupancyMap)
  selectedUnits.forEach(unit => {
    if (unit.isBuilding) {
      unit.forcedAttackTarget = null
      unit.forcedAttackQueue = []
      unit.forcedAttack = false
      unit.holdFire = true
      return
    }

    cancelQuadcopterRecovery(unit)
    cancelRescueSupport(unit)
    clearBattleshipFireControl(unit)
    if (isQuadcopterType(unit.type)) {
      unit.scoutSupplyOrder = unit.quadcopterStrikeOrder = unit.quadcopterRechargeOrder = null
      unit.quadcopterWaitAttack = null
    }
    unit.target = null
    if (unit.isDodging) {
      unit.isDodging = false
      unit.dodgeEndTime = null
      unit.originalPath = null
      unit.originalTarget = null
    }

    if (Array.isArray(unit.path)) {
      unit.path = []
    }
    unit.moveTarget = null
    unit.attackQueue = []
    unit.attackGroupTargets = []
  })
}

function restoreReplaySelectedUnits(unitIds = [], command = null) {
  const selectedUnits = getReplaySelectedUnitsRef()
  if (!selectedUnits || !Array.isArray(selectedUnits)) {
    return false
  }

  const nextUnits = command ? resolveReplayCommandUnits(command) : getReplayUnitsByIds(unitIds)
  if (!nextUnits.length) {
    return false
  }

  selectedUnits.forEach(unit => {
    if (unit) {
      unit.selected = false
    }
  })
  selectedUnits.length = 0

  nextUnits.forEach(unit => {
    unit.selected = true
    selectedUnits.push(unit)
  })

  return true
}

function queueReplayAttack(selectedUnits, target) {
  selectedUnits.forEach(unit => {
    if (!unit.commandQueue) unit.commandQueue = []
    unit.commandQueue.push({ type: 'attack', target })
  })
}

function executeReplayUnitCommand(command) {
  restoreReplaySelectedUnits(command.unitIds, command)

  const handler = getReplayUnitCommandsHandler() || replayUnitCommandsHandler
  const selectedUnits = resolveReplayCommandUnits(command)
  const mapGrid = gameState.mapGrid || []

  if (!selectedUnits.length) {
    return false
  }

  switch (command.command) {
    case 'stance': {
      let applied = false
      for (const unit of selectedUnits) if (setCombatStance(unit, command.stance, gameState.units, getNowMs())) applied = true
      return applied
    }
    case 'flame_carpet': {
      let applied = false
      for (const unit of selectedUnits) if (applyFlameCarpet(unit, command.points, gameState, mapGrid)) applied = true
      return applied
    }
    case 'patrol':
      return beginPatrol(selectedUnits, command.points, { commands: handler, mapGrid, now: getNowMs() })
    case 'move':
      if (command.queueAppend) {
        if (!command.targetPos) return false
        const queuedTarget = normalizeReplayWorldPosition(command.targetPos)
        if (!queuedTarget) return false
        appendMoveWaypoint(selectedUnits, queuedTarget.x, queuedTarget.y)
        return true
      }
      if (command.targetPos) {
        const worldTarget = normalizeReplayWorldPosition(command.targetPos)
        if (!worldTarget) return false
        handler.handleMovementCommand(selectedUnits, worldTarget.x, worldTarget.y, mapGrid)
        if (command.plannedRouteStart) for (const unit of selectedUnits) {
          unit.currentCommand = { type: 'move', x: worldTarget.x, y: worldTarget.y }
        }
        return true
      }
      return false
    case 'attack': {
      const target = resolveReplayCommandTarget(command)
      if (!target) return false
      if (command.queueAppend) {
        queueReplayAttack(selectedUnits, target)
        return true
      }
      if (target) {
        selectedUnits.forEach(unit => {
          if (unit.type === 'battleship') {
            unit.selectedTurret = command.battleshipTurretSelections?.[unit.id] || null
          }
        })
        handler.handleAttackCommand(selectedUnits, target, mapGrid, Boolean(command.forceAttack))
        return true
      }
      return false
    }
    case 'guard': {
      const resolvedGuardTargets = Array.isArray(command.guardTargetRefs)
        ? command.guardTargetRefs
          .map(reference => resolveReplayEntityReference(reference))
          .filter(Boolean)
        : []
      const uniqueGuardTargets = []
      const seenTargetIds = new Set()
      resolvedGuardTargets.forEach(target => {
        const key = target?.id || `${target?.x}_${target?.y}`
        if (!key || seenTargetIds.has(key)) return
        seenTargetIds.add(key)
        uniqueGuardTargets.push(target)
      })
      const target = uniqueGuardTargets[0] || resolveReplayEntityReference(command.targetRef)
      if (!target) return false
      selectedUnits.forEach(unit => {
        unit.guardTargets = uniqueGuardTargets.length > 0 ? uniqueGuardTargets.slice() : [target]
        unit.guardTarget = target
        unit.guardMode = true
        unit.guardOrderMode = command.guardOrderMode || null
        if (unit.guardOrderMode) {
          unit.path = []
          unit.lastGuardPathCalcTime = 0
        }
        unit.target = null
        unit.moveTarget = null
      })
      return true
    }
    case 'retreat':
      if (command.targetPos) {
        const retreatTarget = normalizeReplayWorldPosition(command.targetPos)
        if (!retreatTarget) return false
        initiateRetreat(selectedUnits, retreatTarget.x, retreatTarget.y, mapGrid, command.retreatOptions)
        if (command.retreatPath) for (const unit of selectedUnits) {
          unit.path = command.retreatPath.map(point => ({ ...point }))
          unit.retreatUsesPath = true
          unit.retreatFireRange = command.retreatFireRange
        }
        return true
      }
      return false
    case 'stop_attack':
      stopReplayUnitsAttacking(selectedUnits)
      return true
    case 'dodge': {
      const keyboardHandler = getReplayKeyboardHandler()
      if (!keyboardHandler) return false
      keyboardHandler.handleDodgeCommand(selectedUnits, gameState.units || [], mapGrid)
      return true
    }
    case 'workshop_hotkey':
      handler.handleWorkshopRepairHotkey(selectedUnits, mapGrid, Boolean(command.queue), false)
      return true
    case 'apache_helipad':
      return Boolean(handler.handleApacheHelipadCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid))
    case 'land_at_spot': { // Reconstruct the transient overlay target from its stable structure reference.
      const structure = resolveReplayEntityReference(command.targetRef)
      if (!structure || !Number.isInteger(command.landingSpotIndex)) return false
      const kind = structure.type === 'aircraftCarrier' ? 'carrier' : structure.type
      return Boolean(handler.handleLandingSpotCommand(selectedUnits, {
        kind,
        structure,
        structureId: structure.id,
        index: command.landingSpotIndex
      }, gameState.units || []))
    }
    case 'refinery_unload':
      handler.handleRefineryUnloadCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid)
      return true
    case 'harvest_ore':
      handler.handleHarvesterCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid)
      return true
    case 'repair_workshop':
      handler.handleRepairWorkshopCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid)
      return true
    case 'ambulance_heal':
      handler.handleAmbulanceHealCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid, { append: Boolean(command.append) })
      return true
    case 'tanker_refuel':
      handler.handleTankerRefuelCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid, { append: Boolean(command.append) })
      return true
    case 'ammo_resupply':
      handler.handleAmmunitionTruckResupplyCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid, { append: Boolean(command.append), suppressNotifications: true })
      return true
    case 'ammo_transfer': {
      const target = resolveReplayEntityReference(command.targetRef)
      if (!target || target.type !== 'ammunitionTruck') return false
      let assigned = false
      for (const truck of selectedUnits) {
        if (truck?.type === 'ammunitionTruck' && truck.id !== target.id) {
          truck.ammoTransferTargetId = target.id
          assigned = true
        }
      }
      return assigned
    }
    case 'ammo_reload':
      handler.handleAmmunitionTruckReloadCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid, { append: Boolean(command.append) })
      return true
    case 'ambulance_refill':
      handler.handleAmbulanceRefillCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid)
      return true
    case 'gas_refill':
      handler.handleGasStationRefillCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid)
      return true
    case 'bridge_repair':
      return Boolean(orderBridgeRepair(selectedUnits, gameState, repairableBridgeAt(mapGrid, command.x, command.y)))
    case 'recovery_tow':
      handler.handleRecoveryTowCommand(selectedUnits, resolveReplayEntityReference(command.targetRef))
      return true
    case 'recovery_tank_repair':
      handler.handleRecoveryTankRepairCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid, { append: Boolean(command.append) })
      return true
    case 'recovery_wreck_tow':
      handler.handleRecoveryWreckTowCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid, { append: Boolean(command.append) })
      return true
    case 'recovery_wreck_recycle':
      handler.handleRecoveryWreckRecycleCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid, { append: Boolean(command.append) })
      return true
    case 'damaged_to_recovery':
      handler.handleDamagedUnitToRecoveryTankCommand(selectedUnits, resolveReplayEntityReference(command.targetRef), mapGrid)
      return true
    case 'quad_manual_wait':
      return selectedUnits.filter(unit => isQuadcopterType(unit.type)).map(unit =>
        command.enabled === true ? parkQuadcopter(unit, mapGrid) : resumeParkedQuadcopter(unit)).some(Boolean)
    case 'quad_wait_attack':
      return selectedUnits.filter(unit => unit.type === 'strikeQuadcopter').map(unit =>
        orderQuadcopterWaitAttack(unit, command.tileX, command.tileY, mapGrid)).some(Boolean)
    case 'quad_recharge': {
      const site = resolveReplayEntityReference(command.targetRef)
      let applied = false
      for (const unit of selectedUnits) if (orderQuadcopterRecharge(unit, site, mapGrid, gameState.occupancyMap)) applied = true
      return applied
    }
    case 'utility_service_queue': {
      const targets = (command.targetRefs || []).map(reference => {
        const target = resolveReplayEntityReference(reference)
        return target && reference.kind === 'wreck' ? { ...target, isWreckTarget: true, queueAction: 'tow' } : target
      }).filter(Boolean)
      let applied = false
      for (const unit of selectedUnits) {
        const result = handler.setUtilityQueue(unit, targets, command.mode, mapGrid, { suppressNotifications: true, deferStart: true })
        if (result.addedTargets.length || result.started) applied = true
      }
      return applied
    }
    case 'rescue_crew_group': {
      const targets = (command.targetRefs || []).map(resolveReplayEntityReference).filter(Boolean)
      return orderRescueGroup(selectedUnits, targets).length > 0
    }
    case 'rescue_auto':
      return selectedUnits.map(unit => setRescueAuto(unit, command.enabled === true)).some(Boolean)
    case 'quad_recovery_group': {
      const targets = (Array.isArray(command.targetRefs) ? command.targetRefs : [])
        .map(resolveReplayEntityReference).filter(Boolean)
      return orderQuadcopterRecoveryGroup(selectedUnits, targets, { mapGrid, occupancyMap: gameState.occupancyMap }).length > 0
    }
    case 'quad_recovery': {
      const target = resolveReplayEntityReference(command.targetRef)
      const mode = command.recoveryType
      if (!target || !['pickup', 'deliver'].includes(mode)) return false
      let issued = false
      for (const unit of selectedUnits) {
        if (orderQuadcopterRecovery(unit, target, mode, { mapGrid, occupancyMap: gameState.occupancyMap })) issued = true
      }
      return issued
    }
    case 'scout_supply': {
      const recipient = resolveReplayEntityReference(command.targetRef)
      let applied = false
      for (const unit of selectedUnits) if (orderScoutSupply(unit, recipient, command.service, gameState)) applied = true
      return applied
    }
    case 'service_provider_request': {
      const provider = resolveReplayEntityReference(command.providerRef)
      const requesters = (command.requesterRefs || []).map(resolveReplayEntityReference).filter(Boolean)
      if (!provider || requesters.length === 0) return false
      if (provider.type === 'ammunitionTruck') {
        requesters.forEach(requester => {
          handler.handleAmmunitionTruckResupplyCommand([provider], requester, mapGrid, { suppressNotifications: true })
        })
        return true
      }
      return Boolean(handler.handleServiceProviderRequest(provider, requesters, mapGrid))
    }
    default:
      return false
  }
}

export function listReplays() {
  const replays = []
  if (!isGameStorageAvailable()) return replays
  for (const [key, rawReplay] of getStoredEntries(REPLAY_STORAGE_PREFIX)) {
    try {
      const replay = JSON.parse(rawReplay)
      replays.push({ key, label: replay?.label || '(no label)', time: replay?.time || 0 })
    } catch (err) {
      window.logger.warn('Failed to parse replay entry:', err)
    }
  }
  replays.sort((a, b) => (b.time || 0) - (a.time || 0))
  return replays
}

export function isReplayInteractionLocked() {
  return Boolean(gameState.replayMode && !gameState.replay?.isApplyingReplayCommand)
}

export function isReplayModeActive() {
  return Boolean(gameState.replayMode)
}

export function isReplayFinishedPaused() {
  return Boolean(gameState.replayMode && gameState.replay?.playbackFinished)
}

export function completeFinishedReplaySession() {
  const replay = ensureReplayState()
  if (!replay.playbackFinished) {
    return false
  }

  replay.playbackFinished = false
  replay.playbackActive = false
  replay.playbackCursor = replay.playbackCommands.length
  replay.playbackCommands = []
  replay.unitIdAliases = {}
  replay.deferredPlaybackEntries = []
  replay.pendingPlaybackCompletion = false
  replay.haltSimulationTick = false
  gameState.replayMode = false
  gameState.gamePaused = false
  syncPauseButtonIcon()
  showNotification('Replay finished. Normal play resumed.')
  return true
}

export function startReplayRecording() {
  const replay = ensureReplayState()
  if (replay.recordingActive) return
  if ((gameState.blueprints || []).some(isOrdinaryBlueprintReservation)) {
    showNotification('Replay recording is unavailable while a local reserved blueprint is active.')
    return
  }
  ensureReplayDeterminism()
  const baselineState = captureBaselineState()
  if (!baselineState) {
    showNotification('Replay recording failed: baseline save could not be captured.')
    return
  }

  replay.recordingActive = true
  replay.recordingStartedAt = getNowMs()
  replay.recordingStartedWallClock = Date.now()
  replay.commands = []
  replay.recordingLabel = formatReplayTimestamp(replay.recordingStartedWallClock)
  replay.baselineState = baselineState
  showNotification('Replay recording started')
}

export function stopReplayRecording() {
  const replay = ensureReplayState()
  if (!replay.recordingActive) return

  replay.commands.push({
    at: Math.max(0, getNowMs() - replay.recordingStartedAt),
    command: { type: 'replay_marker' },
    metadata: { source: 'system' }
  })

  replay.recordingActive = false
  const payload = serializeReplay({
    label: replay.recordingLabel,
    startedAt: replay.recordingStartedAt,
    baselineState: replay.baselineState,
    commands: replay.commands
  })
  const key = buildReplayStorageKey(`${payload.time}_${payload.label}`)
  setStoredItem(key, JSON.stringify(payload))
  updateReplayList()
  showNotification(`Replay saved (${replay.commands.length} commands)`)
}

export function toggleReplayRecording() {
  const replay = ensureReplayState()
  if (replay.recordingActive) {
    stopReplayRecording()
  } else {
    startReplayRecording()
  }
  updateRecordButtonState()
}

function executeReplayCommand(entry) {
  if (!entry?.command) return
  const { command, metadata } = entry

  if (command.type === 'replay_marker') {
    return
  }

  const replay = ensureReplayState()
  const replayActionId = buildReplayActionId(command, replay)
  replay.isApplyingReplayCommand = true
  try {
    if (command.type === 'automation-defence-intent') {
      applyRecordedAutomationDefenceIntent(command, resolveReplayEntityReference)
      return
    }
    if (command.type === 'automation-base-runtime') {
      restoreBaseAutomationRuntime(command.snapshot, { merge: true })
      return
    }
    if (command.type === 'automation-completion') {
      restoreCompletionReceipt(command.receipt, { replay: true })
      return
    }
    if (command.type === 'automation-runtime') {
      applyRecordedAutomationRuntime(command, resolveReplayEntityReference)
      return
    }
    if (command.type === 'automation-unit-command') {
      applyRecordedAutomationUnitCommand(command, resolveReplayEntityReference, replayUnitCommandsHandler)
      return
    }
    if (command.type === COMMAND_TYPES.CREWLESS_RETROFIT) {
      const factory = resolveReplayEntityReference(command.targetRef)
      const units = gameState.units || []
      const buildings = gameState.buildings || []
      if (!factory || factory.type !== 'droneFactory' || factory.owner !== command.owner) return
      if (!Array.isArray(command.unitIds) || !Array.isArray(command.unitRefs) ||
          command.unitIds.length > 256 || command.unitIds.length !== command.unitRefs.length) return
      for (const unit of resolveReplayCommandUnits(command)) {
        if (unit.owner === command.owner) beginCrewlessRetrofit(unit, factory, units, buildings)
      }
      return
    }
    if (command.type === 'orbital-purchase-lane-init') {
      const runtime = restoreOrbitalPurchaseRuntime(command.runtime)
      if (!gameState.orbitalPurchaseRuntime && runtime?.accounts?.[gameState.humanPlayer] &&
          hasPristineNpcOnlyHumanAccount(runtime, gameState.humanPlayer) && (runtime.npcOnly || !hasLegacyOrbitalOrders(productionQueue))) gameState.orbitalPurchaseRuntime = runtime
      return
    }
    if (command.type === 'orbital-purchase-lane-promote') {
      applyRecordedOrbitalLanePromotion(gameState, productionQueue, command.runtime)
      return
    }
    if (command.type === COMMAND_TYPES.ORBITAL_PURCHASE && command.payload) {
      applyRecordedOrbitalOrder(gameState, gameState.factories, command.payload)
      return
    }
    if (command.type === COMMAND_TYPES.PERK_PURCHASE && command.payload) {
      const { actorId, perkId, expectedCost } = command.payload
      applyPerkPurchase(actorId, perkId, expectedCost)
      return
    }
    if (command.type === COMMAND_TYPES.DIPLOMACY) {
      applyDiplomacyCommand(gameState, command.actor, command.payload)
      return
    }
    if (command.type === 'automation-edit') {
      applyAutomationMutation(command.payload, [...(gameState.units || []), ...(gameState.buildings || [])])
      return
    }
    if (command.type === COMMAND_TYPES.BUILDING_REPAIR_MANUAL) {
      queueManualBuildingRepair(gameState, resolveReplayEntityReference(command.targetRef), command.owner, getSimulationTime(gameState), { replay: true })
      return
    }
    if (command.type === COMMAND_TYPES.BUILDING_REPAIR || command.type === COMMAND_TYPES.BUILDING_SELL) {
      const building = resolveReplayEntityReference(command.targetRef)
      if (command.type === COMMAND_TYPES.BUILDING_REPAIR) startAutomationBuildingRepair(gameState, building, getSimulationTime(gameState))
      else sellOwnedBuilding(building, command.owner, gameState, { replay: true })
      return
    }
    if (command.type === COMMAND_TYPES.BUILDING_POWER_DISCONNECT) {
      const building = resolveReplayEntityReference(command.targetRef)
      if (building && applyRemoteBuildingPowerDisconnect(building, command.disconnected, gameState)) {
        updatePowerSupply(gameState.buildings, gameState)
      }
      return
    }
    if (command.type === COMMAND_TYPES.UNIT_SELL) {
      const unit = resolveReplayEntityReference(command.unitRef)
      if (unit) sellUnitAtWorkshop(unit.id, command.owner, gameState.units || [], gameState)
      return
    }
    if (command.type === 'unit_command') {
      if (!executeReplayUnitCommand(command)) {
        applyGameTickOutput(gameState, {
          protocolVersion: '1.0',
          tick: gameState.frameCount || 0,
          intent: 'replay',
          confidence: 1,
          notes: 'Replay command execution fallback',
          commentary: null,
          actions: [{ actionId: replayActionId, ...command }]
        }, {
          playerId: command.owner || gameState.humanPlayer
        })
      }
      return
    }

    if (command.type === 'build_place' && (metadata?.source === 'classic-ai' || metadata?.source === 'remote-human')) {
      placeReplayBuilding(command, metadata?.source === 'classic-ai')
      return
    }

    if (command.type === 'build_place' || command.type === 'build_queue') {
      applyGameTickOutput(gameState, {
        protocolVersion: '1.0',
        tick: gameState.frameCount || 0,
        intent: 'replay',
        confidence: 1,
        notes: 'Replay command execution',
        commentary: null,
        actions: [{ actionId: replayActionId, ...command }]
      }, {
        playerId: command.owner || gameState.humanPlayer
      })
      return
    }

    if (command.type === 'set_rally') {
      const building = resolveReplayEntityReference(command.targetRef) || findReplayTargetById(command.buildingId)
      const rallyPoint = normalizeReplayRallyPoint(command.rallyPoint)
      if (building && rallyPoint) {
        building.rallyPoint = rallyPoint
      }
      return
    }

    if (command.type === 'unit_spawn') {
      replaySpawnUnit(command, metadata)
      return
    }

    if (command.type === COMMAND_TYPES.AMMO_BATCH_START) {
      import('./ui/ammoProductionUi.js').then(({ applyAmmoBatchCommand }) => {
        applyAmmoBatchCommand(command.ammoType, command.owner || gameState.humanPlayer)
      })
      return
    }

    if (command.type === 'production_add') {
      const isBuilding = Boolean(command.isBuilding)
      const selector = isBuilding
        ? `.production-button[data-building-type="${command.itemType}"]`
        : `.production-button[data-unit-type="${command.itemType}"]`
      const button = document.querySelector(selector)
      if (button) {
        productionQueue.addItem(
          command.itemType,
          button,
          isBuilding,
          command.blueprint || null,
          command.rallyPoint || null,
          { allowReplay: true, record: false, factoryId: command.factoryId || null, completionReceiptId: command.completionReceiptId || null }
        )
      }
      return
    }

    if (command.type === 'production_stack_pause') {
      const isBuilding = command.queueType === 'building'
      const button = document.querySelector(`.production-button[data-${isBuilding ? 'building' : 'unit'}-type="${command.itemType}"]`)
      const lane = isBuilding ? productionQueue : productionQueue.getUnitLane(command.itemType)
      if (button) lane.setStackPaused(button, isBuilding, command.paused, { record: false })
      return
    }

    if (command.type === 'production_pause') {
      if (command.queueType === 'unit') {
        productionQueue.setUnitPaused(command.paused, { record: false })
      } else if (command.queueType === 'building') {
        productionQueue.setBuildingPaused(command.paused, { record: false })
      }
      return
    }

    if (command.type === 'production_cancel') {
      if (command.queueType === 'unit') {
        const selector = `.production-button[data-unit-type="${command.itemType}"]`
        const button = document.querySelector(selector)
        if (button) {
          if (command.scope === 'queued') {
            productionQueue.getUnitLane(command.itemType).removeQueuedUnitByButton(button, { record: false })
          } else {
            productionQueue.getUnitLane(command.itemType).cancelUnitProduction({ record: false })
          }
        }
      } else if (command.queueType === 'building') {
        const selector = `.production-button[data-building-type="${command.itemType}"]`
        const button = document.querySelector(selector)
        if (button) {
          if (command.scope === 'queued') {
            productionQueue.removeQueuedBuildingByButton(button, { record: false })
          } else {
            productionQueue.cancelBuildingProduction({ record: false })
          }
        }
      }
      return
    }

    if (command.type === 'remote_control_action') {
      const action = command.action
      const remoteControlApi = getReplayRemoteControlApi()
      if (action && remoteControlApi?.setRemoteControlAction) {
        restoreReplaySelectedUnits(command.selectedUnitIds, {
          unitIds: command.selectedUnitIds,
          unitRefs: command.selectedUnitRefs,
          owner: command.owner
        })
        remoteControlApi.setRemoteControlAction(
          action,
          command.source || 'replay',
          Boolean(command.active),
          Math.max(0, Math.min(1, command.intensity || 1))
        )
      }
      return
    }

    if (command.type === 'remote_control_absolute') {
      const remoteControlApi = getReplayRemoteControlApi()
      if (!remoteControlApi?.setRemoteControlAbsolute) {
        return
      }
      restoreReplaySelectedUnits(command.selectedUnitIds, {
        unitIds: command.selectedUnitIds,
        unitRefs: command.selectedUnitRefs,
        owner: command.owner
      })
      remoteControlApi.setRemoteControlAbsolute(command.source || 'replay', {
        wagonDirection: command.wagonDirection ?? null,
        wagonSpeed: Number.isFinite(command.wagonSpeed) ? command.wagonSpeed : 0,
        turretDirection: command.turretDirection ?? null,
        turretTurnFactor: Number.isFinite(command.turretTurnFactor) ? command.turretTurnFactor : 0
      })
      return
    }

    if (command.type === 'remote_control_coop') {
      const remoteControlApi = getReplayRemoteControlApi()
      if (remoteControlApi?.applyCoopRemoteSnapshot) {
        remoteControlApi.applyCoopRemoteSnapshot({
          owner: command.owner,
          unitId: command.unitId || null,
          actions: command.actions || {},
          wagonDirection: command.wagonDirection ?? null,
          wagonSpeed: command.wagonSpeed,
          turretDirection: command.turretDirection ?? null,
          turretTurnFactor: command.turretTurnFactor
        })
      }
      return
    }

    if (command.type === 'cheat_code') {
      const code = command.code || ''
      let targetUnits
      if (/^stars(?:\s|$)/i.test(code.trim())) {
        if (!Array.isArray(command.starTargetRefs)) return
        targetUnits = command.starTargetRefs.map(resolveReplayEntityReference).filter(Boolean)
        if (command.starTargetRefs.length && !targetUnits.length) return
      }
      if (!executeReplayCommand.cheatSystemInstance) {
        executeReplayCommand.cheatSystemInstance = new CheatSystem()
      }
      const replayCursor = command?.cursor
      const hasReplayCursor = Number.isFinite(replayCursor?.x) && Number.isFinite(replayCursor?.y)
      const previousCursorX = gameState.cursorX
      const previousCursorY = gameState.cursorY
      if (hasReplayCursor) {
        gameState.cursorX = replayCursor.x
        gameState.cursorY = replayCursor.y
      }
      executeReplayCommand.cheatSystemInstance.processCheatCode(code, { targetUnits })
      if (hasReplayCursor) {
        gameState.cursorX = previousCursorX
        gameState.cursorY = previousCursorY
      }
    }
  } finally {
    replay.isApplyingReplayCommand = false
  }
}

function shouldDeferReplayEntry(entry) {
  const source = entry?.metadata?.source
  return source === 'classic-ai' || source === 'llm'
}

export function updateReplayPlayback() {
  const replay = ensureReplayState()
  if (!replay.playbackActive || gameState.gamePaused) return

  replay.haltSimulationTick = false

  const elapsed = Math.max(0, getNowMs() - replay.playbackStartedAt)
  while (replay.playbackCursor < replay.playbackCommands.length && replay.playbackCommands[replay.playbackCursor].at <= elapsed) {
    const entry = replay.playbackCommands[replay.playbackCursor]
    if (entry?.command?.type === 'replay_marker') {
      replay.playbackCursor = replay.playbackCommands.length
      replay.pendingPlaybackCompletion = true
      replay.playbackActive = false
      replay.haltSimulationTick = true
      break
    }

    if (shouldDeferReplayEntry(entry)) {
      replay.deferredPlaybackEntries.push(entry)
    } else {
      executeReplayCommand(entry)
    }
    replay.playbackCursor += 1
  }

  if (replay.playbackCursor >= replay.playbackCommands.length) {
    replay.pendingPlaybackCompletion = true
    replay.playbackActive = false
  }
}

export function consumeReplaySimulationHaltFlag() {
  const replay = ensureReplayState()
  const shouldHalt = Boolean(replay.haltSimulationTick)
  replay.haltSimulationTick = false
  return shouldHalt
}

export function flushDeferredReplayPlayback() {
  const replay = ensureReplayState()
  if (!Array.isArray(replay.deferredPlaybackEntries) || replay.deferredPlaybackEntries.length === 0) {
    return
  }

  const deferredEntries = replay.deferredPlaybackEntries.splice(0)
  deferredEntries.forEach(entry => {
    executeReplayCommand(entry)
  })
}

export function finalizeReplayPlaybackIfPending() {
  const replay = ensureReplayState()
  if (!replay.pendingPlaybackCompletion || replay.playbackFinished) {
    return
  }

  if (Array.isArray(replay.deferredPlaybackEntries) && replay.deferredPlaybackEntries.length > 0) {
    return
  }

  replay.pendingPlaybackCompletion = false
  replay.playbackFinished = true
  gameState.gamePaused = true
  syncPauseButtonIcon()
  showNotification('Replay finished. Game paused. Press Start to continue normal play.')
}

export function loadReplay(key) {
  if (!isGameStorageAvailable()) return
  const raw = getStoredItem(key)
  if (!raw) return

  const parsed = JSON.parse(raw)
  if (!parsed?.baselineState) {
    showNotification('Replay is missing baseline state')
    return
  }

  terminateAllSounds()
  const preparation = loadGameFromState(parsed.baselineState, `${TEMP_BASELINE_LABEL_PREFIX}load_${Date.now()}`)

  const replay = ensureReplayState()
  replay.playbackActive = true
  replay.playbackFinished = false
  replay.playbackStartedAt = getNowMs()
  replay.playbackCursor = 0
  replay.playbackCommands = Array.isArray(parsed.commands) ? parsed.commands : []
  replay.unitIdAliases = {}
  replay.deferredPlaybackEntries = []
  replay.pendingPlaybackCompletion = false
  replay.haltSimulationTick = false
  gameState.gamePaused = false
  gameState.replayMode = true
  syncPauseButtonIcon()
  showNotification(`Loaded replay: ${parsed.label || 'Unnamed replay'}`)
  return preparation
}

function isReplayImportPayload(replayObj) {
  return Boolean(replayObj)
    && typeof replayObj === 'object'
    && typeof replayObj.baselineState !== 'undefined'
    && Array.isArray(replayObj.commands)
}

export function importReplayFromObject(replayObj) {
  if (!isGameStorageAvailable()) return null

  if (!isReplayImportPayload(replayObj)) {
    showNotification('Import failed: unsupported replay file format')
    return null
  }

  const importedLabel = typeof replayObj.label === 'string' && replayObj.label.trim()
    ? replayObj.label.trim()
    : `Imported Replay ${new Date().toLocaleString()}`
  const normalizedReplay = {
    ...replayObj,
    label: importedLabel,
    time: Number.isFinite(replayObj.time) ? replayObj.time : Date.now(),
    baselineState: typeof replayObj.baselineState === 'string'
      ? replayObj.baselineState
      : JSON.stringify(replayObj.baselineState),
    commands: Array.isArray(replayObj.commands) ? replayObj.commands : []
  }
  const replayKey = buildReplayStorageKey(`${normalizedReplay.time}_${normalizedReplay.label}`)

  try {
    setStoredItem(replayKey, JSON.stringify(normalizedReplay))
  } catch (err) {
    window.logger.warn('Failed to store imported replay:', err)
    showNotification('Import failed: could not store replay')
    return null
  }

  return {
    key: replayKey,
    label: normalizedReplay.label
  }
}

export function updateRecordButtonState() {
  const replay = ensureReplayState()
  const recordBtn = document.getElementById('recordBtn')
  if (!recordBtn) return
  recordBtn.classList.toggle('recording-active', replay.recordingActive)
  recordBtn.setAttribute('aria-pressed', replay.recordingActive ? 'true' : 'false')
}

export function exportReplay(key) {
  if (!isGameStorageAvailable()) return

  const rawReplay = getStoredItem(key)
  if (!rawReplay) {
    window.logger.warn('No replay found to export for key:', key)
    return
  }

  let replayObj = null
  try {
    replayObj = JSON.parse(rawReplay)
  } catch (err) {
    window.logger.warn('Failed to parse replay data for export:', err)
    return
  }

  const payload = JSON.stringify(replayObj, null, 2)
  const blob = new Blob([payload], { type: 'application/json' })
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = buildReplayExportFilename(replayObj?.label, replayObj?.time)
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(objectUrl)
}

export function deleteReplay(key) {
  if (!isGameStorageAvailable()) return
  removeStoredItem(key)
}

function createReplayRowActionButton({ title, ariaLabel, html, onClick }) {
  const button = document.createElement('button')
  button.type = 'button'
  button.title = title
  button.setAttribute('aria-label', ariaLabel)
  button.classList.add('action-button', 'icon-button')
  button.style.marginLeft = '6px'
  button.innerHTML = html
  button.onclick = (event) => {
    event.stopPropagation()
    onClick()
  }
  return button
}

export function updateReplayList() {
  const list = document.getElementById('replayList')
  if (!list) return
  list.innerHTML = ''

  listReplays().forEach(replay => {
    const rawReplay = JSON.parse(getStoredItem(replay.key) || '{}')
    const startTs = Number.isFinite(rawReplay.startedAtWallClock) ? rawReplay.startedAtWallClock : replay.time
    const durationMs = Number.isFinite(rawReplay.durationMs) ? rawReplay.durationMs : (
      Array.isArray(rawReplay.commands) && rawReplay.commands.length > 0 ? rawReplay.commands[rawReplay.commands.length - 1].at : 0
    )
    const li = document.createElement('li')
    li.style.display = 'flex'
    li.style.alignItems = 'center'
    li.style.justifyContent = 'space-between'
    li.style.padding = '2px 0'

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'save-game-label-button'
    btn.style.flex = '1'
    const replayLabel = formatReplayListLabel(startTs, durationMs)
    btn.title = `Load ${replayLabel}`
    btn.textContent = replayLabel
    btn.onclick = () => {
      const name = String(replay.label || replayLabel || 'replay').replace(/\s+/g, ' ').trim()
      const detailSource = `Loading ${name}`
      void runWithLoadingScreen(() => loadReplay(replay.key), {
        phase: 'replay',
        kicker: 'REPLAY',
        detail: detailSource.length > 64 ? `${detailSource.slice(0, 61)}...` : detailSource,
        progress: null
      })
    }
    li.appendChild(btn)

    li.appendChild(createReplayRowActionButton({
      title: 'Export replay as JSON',
      ariaLabel: 'Export replay',
      html: '<img src="/icons/export.svg" alt="Export" class="button-icon white-icon">',
      onClick: () => exportReplay(replay.key)
    }))

    li.appendChild(createReplayRowActionButton({
      title: 'Delete replay',
      ariaLabel: 'Delete replay',
      html: '✗',
      onClick: () => {
        deleteReplay(replay.key)
        updateReplayList()
      }
    }))

    list.appendChild(li)
  })
}

export function initReplaySystem() {
  ensureReplayState()
  if (typeof window !== 'undefined') {
    window.recordReplayCommand = recordReplayCommand
  }

  const recordBtn = document.getElementById('recordBtn')
  if (recordBtn && recordBtn.dataset.boundReplay !== 'true') {
    recordBtn.dataset.boundReplay = 'true'
    recordBtn.addEventListener('click', () => toggleReplayRecording())
  }

  const saveTab = document.getElementById('saveListTab')
  const replayTab = document.getElementById('replayListTab')
  const savePane = document.getElementById('saveGamesPane')
  const replayPane = document.getElementById('replaysPane')

  const activateTab = (tab) => {
    const showReplays = tab === 'replays'
    saveTab?.classList.toggle('active', !showReplays)
    replayTab?.classList.toggle('active', showReplays)
    savePane?.classList.toggle('hidden', showReplays)
    replayPane?.classList.toggle('hidden', !showReplays)
  }

  saveTab?.addEventListener('click', () => activateTab('saves'))
  replayTab?.addEventListener('click', () => activateTab('replays'))

  updateRecordButtonState()
  updateReplayList()
}

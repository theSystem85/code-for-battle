import { restoredBuildingGridPower } from '../game/buildingGridFields.js'
import { hasWallPedestal } from '../game/wallStructureVariant.js'
import { flattening, landLevelBound } from '../game/landRelief.js'
import { applyOwnerRepairSnapshot } from '../game/buildingRepairStatus.js'
import { recordOwnTerminalNotification } from '../ui/notificationHistory.js'
import { readContactPenaltyUntil, restoreContactPenaltyUntil } from '../game/passiveContactPenalty.js'
import { getResumableHostProof } from './resumableContext.js'
import { snapshotServiceQueue } from '../game/serviceTaskAllocation.js'
import { readRescueSupportState, RESCUE_HELICOPTER } from '../game/rescueSupport.js'
import { isQuadcopterType } from '../production/aircraftProductionRules.js'
import { notifyCrewlessCapacity } from '../audio/crewlessCapacityCue.js'
import { readCrewlessRetrofitState } from '../game/crewlessRetrofitState.js'
import { getBuildingConstructionElapsed } from '../game/buildingConstruction.js'
import { bridges } from '../game/bridgeRoads.js'
import { applyBridgeSnapshot } from '../game/bridgeDamage.js'
import { showAircraftDeliveryBlock } from '../game/aircraftDelivery.js'
import { playC5TransitionSound } from '../game/c5GalaxySystem.js'
import { OIL_TRAIL_LIFETIME, setOilTrailLifetime, FIRE_SPREAD_PROBABILITY, FIRE_DAMAGE_PER_SECOND, setFireSpreadProbability, setFireDamagePerSecond, WIND_DIRECTION, setWindDirectionX, setWindDirectionY } from '../config.js'
import { burnOut, restoreFires } from '../game/fireSystem.js'
import { readOilLeakState, readFlareCarpetState, restoreOilTrails } from '../game/oilTrails.js'
import { notifyBuildingFire } from '../ui/fireNotifications.js'
import { normalizeDecorationSettings } from '../game/decorationSettings.js'
import { getCityBuildings, applyCitySnapshot } from '../game/cityBuildings.js'
import { applyProductionCompletionAck, getCompletionReceipt } from '../policies/completionReceipts.js'
import { exportAutomationSession, restoreAutomationSession, getPolicyStoreVersion } from '../policies/policyStore.js'
import { exportPerkState, restorePerkState } from '../perks/perkState.js'
import { applyOwnerOrbitalSnapshot } from '../game/orbitalPurchaseRuntime.js'
import { applyOwnerReceiverDisplaySnapshot } from '../game/civilianReceiver.js'
/**
 * Game State Synchronization Module
 * Handles state snapshots, interpolation, and synchronization between host and clients
 * Extracted from gameCommandSync.js for better modularity
 */

import { gameState } from '../gameState.js'
import { placeBuilding } from '../buildings.js'
import { units as mainUnits, bullets as mainBullets, factories as mainFactories, regenerateMapForClient } from '../main.js'
import { setMapDimensions, ORE_SPREAD_ENABLED, ORE_SPREAD_INTERVAL, setOreSpreadEnabled, setOreSpreadInterval } from '../config.js'
import { broadcastGameCommand } from './commandBroadcast.js'
import { getFixedSimulationStepMs, getSimulationTime } from '../game/time.js'
import { rebuildWaterMineLookup } from '../game/waterMineSystem.js'
import { isDefaultDestructionAsset, rehydrateSyncedExplosion } from '../game/spriteSheetEffects.js'
import {
  beginMapMutationTransaction,
  commitMapMutationTransaction,
  notifyDecalTileMutation
} from '../rendering/prepared/mapMutationNotifier.js'
import { bindRenderingDensityPreparation } from '../rendering/prepared/renderingPipeline.js'
import { withPreparedRendering } from '../rendering/prepared/runtimeGraphicsPreparation.js'

// Re-export COMMAND_TYPES for convenience (will need to import from gameCommandSync or define here)
// For now, we'll assume it's imported where needed

// Interval for game state snapshots (ms) - 100ms for smoother movement sync
const GAME_STATE_SYNC_INTERVAL_MS = 100
const previouslyBurningBuildingIds = new Set()

// Handle for periodic state sync
let stateSyncHandle = null
let lastAutomationSourceVersion = -1

// Track if client has been initialized (first snapshot received)
let clientInitialized = false

// Store the client's partyId (for remote clients)
let clientPartyId = null

// Track if tech tree needs to be synced (after first buildings sync)
let needsTechTreeSync = true

// Track if map has been synced from host (for client map regeneration)
let mapSynced = false
let clientMapPreparation = null
export function waitForClientMapPreparation() { return clientMapPreparation || Promise.resolve() }

// Reference to production controller for tech tree sync
let productionControllerRef = null

// ============ INTERPOLATION STATE ============
// Track unit positions for smooth interpolation between snapshots
const unitInterpolationState = new Map() // unitId -> { prevX, prevY, targetX, targetY, prevDir, targetDir, startTime }
// Track bullet positions for smooth interpolation between snapshots
const bulletInterpolationState = new Map() // bulletId -> { prevX, prevY, targetX, targetY }
let lastSnapshotTime = 0
const INTERPOLATION_DURATION_MS = GAME_STATE_SYNC_INTERVAL_MS // Match the sync interval
const MAX_BULLET_EXTRAPOLATION_MS = 250
let nextExplosionSyncId = 1

/**
 * Set reference to production controller for tech tree sync
 * @param {Object} controller - Production controller instance
 */
export function setProductionControllerRef(controller) {
  productionControllerRef = controller
}

/**
 * Request tech tree sync after buildings are synced from host
 */
function requestTechTreeSync() {
  if (productionControllerRef && typeof productionControllerRef.syncTechTreeWithBuildings === 'function') {
    // Delay slightly to ensure all buildings are fully initialized
    setTimeout(() => {
      productionControllerRef.syncTechTreeWithBuildings()
      window.logger('[GameCommandSync] Tech tree synced with existing buildings')
    }, 100)
  }
}

/**
 * Update unit and bullet interpolation for smooth movement between snapshots (client only)
 * Call this every frame from the game loop
 */
export function updateUnitInterpolation() {
  if (isHost()) {
    return // Host doesn't need interpolation - it has the authoritative state
  }

  const now = performance.now()
  const elapsed = now - lastSnapshotTime
  const t = Math.min(1, elapsed / INTERPOLATION_DURATION_MS) // Clamp to 0-1

  // Interpolate each unit's position
  mainUnits.forEach(unit => {
    const state = unitInterpolationState.get(unit.id)
    if (!state) {
      return // No interpolation state for this unit
    }

    // Linear interpolation for position
    unit.x = state.prevX + (state.targetX - state.prevX) * t
    unit.y = state.prevY + (state.targetY - state.prevY) * t

    // Update tile position based on interpolated position
    unit.tileX = Math.floor((unit.x + 16) / 32) // Center-based occupancy; TILE_SIZE = 32
    unit.tileY = Math.floor((unit.y + 16) / 32)

    // Interpolate direction (handle wraparound for angles)
    if (state.targetDir !== undefined && state.prevDir !== undefined) {
      let diff = state.targetDir - state.prevDir
      // Handle wraparound (angles go from 0 to 2*PI)
      if (diff > Math.PI) diff -= Math.PI * 2
      if (diff < -Math.PI) diff += Math.PI * 2
      unit.direction = state.prevDir + diff * t
    }

    // Interpolate turret direction if present
    if (state.targetTurretDir !== undefined && state.prevTurretDir !== undefined) {
      let diff = state.targetTurretDir - state.prevTurretDir
      if (diff > Math.PI) diff -= Math.PI * 2
      if (diff < -Math.PI) diff += Math.PI * 2
      unit.turretDirection = state.prevTurretDir + diff * t
    }
  })

  // Project bullets from the host snapshot. Called once per frame per live bullet:
  // parabolic/ballistic replay is a few arithmetic ops and does not allocate.
  const simNow = getSimulationTime(gameState)
  const stepMs = getFixedSimulationStepMs(gameState)
  mainBullets.forEach(bullet => {
    projectSyncedBullet(bullet, simNow, stepMs, t)
  })
}

/**
 * Replay host projectile motion on the client.
 * Parabolic and ballistic shots follow the same formulas the host simulates.
 * Linear shots dead-reckon from the snapshot using per-tick velocity, capped
 * so a stalled snapshot cannot fling them across the map.
 */
function projectSyncedBullet(bullet, simNow, stepMs, lerpT) {
  if (!bullet) return

  if (
    bullet.parabolic &&
    bullet.flightDuration > 0 &&
    Number.isFinite(bullet.startTime) &&
    Number.isFinite(bullet.startX) &&
    Number.isFinite(bullet.startY)
  ) {
    const age = simNow - bullet.startTime
    const t = age <= 0 ? 0 : Math.min(1, age / bullet.flightDuration)
    const arc = bullet.arcHeight || 0
    bullet.x = bullet.startX + (bullet.dx || 0) * t
    bullet.y = bullet.startY + (bullet.dy || 0) * t - arc * Math.sin(Math.PI * t)
    return
  }

  if (
    bullet.ballistic &&
    bullet.ballisticDuration > 0 &&
    Number.isFinite(bullet.startTime) &&
    Number.isFinite(bullet.startX) &&
    Number.isFinite(bullet.startY)
  ) {
    const age = simNow - bullet.startTime
    const progress = age <= 0 ? 0 : age / bullet.ballisticDuration
    const arc = bullet.arcHeight || 0
    if (progress < 1) {
      bullet.x = bullet.startX
      bullet.y = bullet.startY - arc * Math.sin((progress * Math.PI) / 2)
      return
    }
    bullet.x = bullet.startX
    bullet.y = bullet.startY - arc
    return
  }

  if (Number.isFinite(bullet._syncSimTime) && Number.isFinite(bullet._syncX) && Number.isFinite(bullet._syncY)) {
    const elapsed = Math.min(MAX_BULLET_EXTRAPOLATION_MS, Math.max(0, simNow - bullet._syncSimTime))
    const ticks = stepMs > 0 ? elapsed / stepMs : 0
    bullet.x = bullet._syncX + (bullet.vx || 0) * ticks
    bullet.y = bullet._syncY + (bullet.vy || 0) * ticks
    return
  }

  const state = bulletInterpolationState.get(bullet.id)
  if (!state) return
  bullet.x = state.prevX + (state.targetX - state.prevX) * lerpT
  bullet.y = state.prevY + (state.targetY - state.prevY) * lerpT
}

function simulationElapsed(simNow, startTime) {
  return typeof startTime === 'number' ? Math.max(0, simNow - startTime) : null
}

function restoreBuildingBarrelTimes(building, snapshot, simNow) {
  const elapsed = snapshot.barrelShotElapsed
  if (!Array.isArray(elapsed)) return
  const count = Math.min(3, elapsed.length)
  if (!building.barrelShotTimes || building.barrelShotTimes.length !== count) {
    building.barrelShotTimes = new Array(count).fill(null)
  }
  for (let index = 0; index < count; index++) {
    building.barrelShotTimes[index] = Number.isFinite(elapsed[index]) ? simNow - elapsed[index] : null
  }
}

function ensureExplosionSyncId(exp) {
  if (!exp) return null
  if (!exp.id) {
    exp.id = `exp-${nextExplosionSyncId++}`
  }
  return exp.id
}

function serializeExplosion(exp, explosionTime) {
  const payload = {
    id: ensureExplosionSyncId(exp),
    x: exp.x,
    y: exp.y,
    startElapsed: typeof exp.startTime === 'number' ? Math.max(0, explosionTime - exp.startTime) : 0,
    duration: exp.duration,
    maxRadius: exp.maxRadius,
    type: exp.type,
    assetPath: exp.assetPath,
    tileWidth: exp.tileWidth,
    tileHeight: exp.tileHeight,
    columns: exp.columns,
    rows: exp.rows,
    frameCount: exp.frameCount,
    loop: exp.loop,
    scale: exp.scale,
    blendMode: exp.blendMode
  }
  const defaultSheet = exp.type === 'spriteSheet' && isDefaultDestructionAsset(exp.assetPath)
  if (!defaultSheet && Array.isArray(exp.frameRects) && exp.frameRects.length > 0) {
    payload.frameRects = exp.frameRects
  }
  if (Array.isArray(exp.frameSequence) && exp.frameSequence.length > 0) {
    payload.frameSequence = exp.frameSequence
  }
  return payload
}

function serializeMapDecals(mapGrid, burnedFuel) {
  if (!Array.isArray(mapGrid)) return []
  const decals = []
  for (let y = 0; y < mapGrid.length; y++) {
    const row = mapGrid[y]
    if (!Array.isArray(row)) continue
    for (let x = 0; x < row.length; x++) {
      if (row[x]?.burnedFuel) burnedFuel.push({ x, y })
      const decal = row[x]?.decal
      if (!decal || typeof decal !== 'object' || !decal.tag) continue
      decals.push({
        x,
        y,
        tag: decal.tag,
        variantSeed: decal.variantSeed,
        groupWidth: decal.groupWidth,
        groupHeight: decal.groupHeight,
        groupOriginX: decal.groupOriginX,
        groupOriginY: decal.groupOriginY
      })
    }
  }
  return decals
}

function decalFieldsMatch(current, next) {
  return Boolean(
    current &&
    current.tag === next.tag &&
    current.variantSeed === next.variantSeed &&
    current.groupWidth === next.groupWidth &&
    current.groupHeight === next.groupHeight &&
    current.groupOriginX === next.groupOriginX &&
    current.groupOriginY === next.groupOriginY
  )
}

function applyMapDecals(mapGrid, decals) {
  if (!Array.isArray(mapGrid) || !Array.isArray(decals)) return
  const transaction = beginMapMutationTransaction(mapGrid)
  try {
    const wanted = new Map()
    for (let i = 0; i < decals.length; i++) {
      const decal = decals[i]
      if (!decal || !Number.isFinite(decal.x) || !Number.isFinite(decal.y) || !decal.tag) continue
      wanted.set(`${Math.floor(decal.x)},${Math.floor(decal.y)}`, decal)
    }

    for (let y = 0; y < mapGrid.length; y++) {
      const row = mapGrid[y]
      if (!Array.isArray(row)) continue
      for (let x = 0; x < row.length; x++) {
        const tile = row[x]
        if (!tile) continue
        const next = wanted.get(`${x},${y}`)
        if (!next) {
          if (tile.decal) {
            tile.decal = null
            notifyDecalTileMutation(mapGrid, x, y)
          }
          continue
        }
        if (decalFieldsMatch(tile.decal, next)) continue
        tile.decal = {
          tag: next.tag,
          variantSeed: next.variantSeed,
          groupWidth: next.groupWidth,
          groupHeight: next.groupHeight,
          groupOriginX: next.groupOriginX,
          groupOriginY: next.groupOriginY
        }
        notifyDecalTileMutation(mapGrid, x, y)
      }
    }
  } finally {
    commitMapMutationTransaction(transaction)
  }
}

function rebaseBulletTiming(bullet, snapshotBullet, hostSim, clientSim) {
  bullet._syncX = snapshotBullet.x
  bullet._syncY = snapshotBullet.y
  bullet._syncSimTime = clientSim
  if (Number.isFinite(hostSim) && Number.isFinite(snapshotBullet.startTime)) {
    const age = Math.max(0, hostSim - snapshotBullet.startTime)
    bullet._syncAgeAtSnapshot = age
    bullet.startTime = clientSim - age
  }
}

function applySyncedExplosions(snapshotExplosions, simNow) {
  const existing = Array.isArray(gameState.explosions) ? gameState.explosions : []
  const byId = new Map()
  for (let i = 0; i < existing.length; i++) {
    const exp = existing[i]
    if (exp?.id) byId.set(exp.id, exp)
  }

  const next = []
  for (let i = 0; i < snapshotExplosions.length; i++) {
    const exp = snapshotExplosions[i]
    if (!exp) continue
    const startElapsed = Number.isFinite(exp.startElapsed) ? exp.startElapsed : 0
    const id = exp.id || `${exp.x}_${exp.y}_${exp.type || 'blast'}_${startElapsed}`
    let local = byId.get(id)
    if (!local) {
      local = {
        ...exp,
        id,
        startTime: simNow - startElapsed,
        duration: exp.duration ?? 500
      }
      delete local.startElapsed
      rehydrateSyncedExplosion(local)
    } else {
      local.x = exp.x
      local.y = exp.y
      if (exp.duration != null) local.duration = exp.duration
      if (exp.maxRadius != null) local.maxRadius = exp.maxRadius
      if (exp.scale != null) local.scale = exp.scale
      if (exp.type) local.type = exp.type
      if (exp.assetPath) local.assetPath = exp.assetPath
      if (exp.loop != null) local.loop = exp.loop
      if (exp.blendMode) local.blendMode = exp.blendMode
      rehydrateSyncedExplosion(local)
    }
    next.push(local)
  }
  gameState.explosions = next
}

/**
 * Set the client's party ID (called when remote client connects)
 * @param {string} partyId - The partyId this client controls
 */
export function setClientPartyId(partyId) {
  clientPartyId = partyId
  clientInitialized = false // Reset initialization flag for new connection
  needsTechTreeSync = true // Reset tech tree sync flag for new connection
}

/**
 * Get the client's party ID
 * @returns {string|null}
 */
export function getClientPartyId() {
  return clientPartyId
}

/**
 * Reset client state (called on disconnect)
 */
export function resetClientState() {
  clientPartyId = null
  clientInitialized = false
  needsTechTreeSync = true
  mapSynced = false
  clientMapPreparation = null
}

/**
 * Check if the current session is the host
 * @returns {boolean}
 */
function isHost() {
  return gameState.multiplayerSession?.localRole === 'host' || !gameState.multiplayerSession?.isRemote
}

/**
 * Check if a remote session is connected
 * @returns {boolean}
 */
function hasActiveRemoteSession() {
  const isRemote = Boolean(gameState.multiplayerSession?.isRemote)

  if (isHost()) {
    // Check if any party has connected peers
    if (!Array.isArray(gameState.partyStates)) {
      return false
    }
    for (const party of gameState.partyStates) {
      if (party.partyId === gameState.humanPlayer) {
        continue // Skip self
      }
      const monitor = getActiveHostMonitor(party.partyId)
      // Check if monitor has an active session (connected client)
      if (monitor && monitor.activeSession) {
        return true
      }
    }
    return false
  }

  return isRemote
}

function getPartyAuthoritativeMoney(partyId) {
  if (!partyId) {
    return 0
  }

  if (partyId === gameState.humanPlayer) {
    return Number.isFinite(gameState.money) ? gameState.money : 0
  }

  const ownerFactory = (mainFactories || []).find(factory => (factory.owner || factory.id) === partyId)
  if (!ownerFactory || !Number.isFinite(ownerFactory.budget)) {
    return 0
  }

  return ownerFactory.budget
}

function createPartyMoneySnapshot() {
  const partyMoney = {}

  const partyIds = Array.isArray(gameState.partyStates) && gameState.partyStates.length > 0
    ? gameState.partyStates.map(party => party.partyId)
    : []

  if (gameState.humanPlayer && !partyIds.includes(gameState.humanPlayer)) {
    partyIds.push(gameState.humanPlayer)
  }

  ;(mainFactories || []).forEach(factory => {
    const partyId = factory.owner || factory.id
    if (partyId && !partyIds.includes(partyId)) {
      partyIds.push(partyId)
    }
  })

  partyIds.forEach(partyId => {
    partyMoney[partyId] = getPartyAuthoritativeMoney(partyId)
  })

  return partyMoney
}

/**
 * Create a game state snapshot for synchronization
 * @returns {Object} Game state snapshot
 */
export function createGameStateSnapshot({ fullAutomation = false } = {}) {
  const simNow = getSimulationTime(gameState)
  const resumeWorldProof = getResumableHostProof()

  // Serialize units with essential properties - use mainUnits from main.js as that's the authoritative array
  const units = (mainUnits || []).map(unit => ({
    id: unit.id,
    automationCompletion: unit.automationCompletion || null,
    type: unit.type,
    owner: unit.owner,
    productionCompletedAt: unit.productionCompletedAt ?? null,
    unitCreatedAt: unit.unitCreatedAt ?? null,
    x: unit.x,
    y: unit.y,
    tileX: unit.tileX,
    tileY: unit.tileY,
    health: unit.health,
    maxHealth: unit.maxHealth,
    contactPenaltyUntil: readContactPenaltyUntil(unit),
    direction: unit.direction,
    turretDirection: unit.turretDirection,
    target: unit.target ? { id: unit.target.id, x: unit.target.x, y: unit.target.y } : null,
    moveTarget: unit.moveTarget,
    water: unit.water, maxWater: unit.maxWater, fireHomeId: unit.fireHomeId, fireRepathAt: unit.fireRepathAt, extinguishing: unit.extinguishing,
    gas: unit.gas,
    maxGas: unit.maxGas,
    ...readOilLeakState(unit),
    ...readFlareCarpetState(unit),
    ammunition: unit.ammunition,
    maxAmmunition: unit.maxAmmunition,
    typedAmmo: unit.typedAmmo ? { ...unit.typedAmmo } : undefined,
    ammoCargo: unit.ammoCargo,
    ammoCargoByType: unit.ammoCargoByType ? { ...unit.ammoCargoByType } : undefined,
    sulfurCarriedTnt: unit.sulfurCarriedTnt,
    oreCarried: unit.oreCarried,
    crew: unit.crew,
    ...readCrewlessRetrofitState(unit),
    // Animation/firing state uses the simulation clock on both peers
    muzzleFlashElapsed: simulationElapsed(simNow, unit.muzzleFlashStartTime),
    recoilElapsed: simulationElapsed(simNow, unit.recoilStartTime),
    lastShotTime: unit.lastShotTime,
    // Movement state
    path: unit.path,
    pathIndex: unit.pathIndex,
    vx: unit.vx,
    vy: unit.vy,
    speed: unit.speed,
    // Combat state
    attackTarget: unit.attackTarget ? { id: unit.attackTarget.id } : null,
    guardPosition: unit.guardPosition,
    guardOrderMode: unit.guardOrderMode,
    combatStance: unit.combatStance || null,
    patrol: unit.patrol || null,
    formationActive: unit.formationActive,
    formationOffset: unit.formationOffset,
    mapHoldPosition: unit.mapHoldPosition,
    mapArrivalAction: unit.mapArrivalAction,
    // Leveling/experience state
    level: unit.level,
    bountyCounter: unit.bountyCounter,
    baseCost: unit.baseCost,
    // Status effects
    isMoving: unit.isMoving,
    isAttacking: unit.isAttacking,
    remainingMines: unit.remainingMines,
    supplyCrew: unit.supplyCrew,
    utilityQueue: snapshotServiceQueue(unit),
    medics: unit.medics, maxMedics: unit.maxMedics,
    ...(unit.type === RESCUE_HELICOPTER ? { rescueSupport: readRescueSupportState(unit), groundedOccupancyApplied: unit.groundedOccupancyApplied, alertMode: unit.rescueSupport?.auto === true } : {}),
    ...(isQuadcopterType(unit.type) ? { scoutSupplyOrder: unit.scoutSupplyOrder, quadcopterStrikeOrder: unit.quadcopterStrikeOrder,
      quadcopterBattery: unit.quadcopterBattery, quadcopterLandingMs: unit.quadcopterLandingMs,
      quadcopterManualWait: unit.quadcopterManualWait === true,
      quadcopterWaitAttack: unit.quadcopterWaitAttack ? { ...unit.quadcopterWaitAttack } : null,
      quadcopterRechargeOrder: unit.quadcopterRechargeOrder, quadcopterCharging: unit.quadcopterCharging,
      quadcopterLastGround: unit.quadcopterLastGround, quadcopterDiversion: unit.quadcopterDiversion, quadcopterShoreSearchDone: unit.quadcopterShoreSearchDone, groundedOccupancyApplied: unit.groundedOccupancyApplied,
      maxSupplyFuel: unit.maxSupplyFuel, maxSupplyAmmo: unit.maxSupplyAmmo } : {}),
    supplyFuel: unit.supplyFuel,
    supplyAmmo: unit.supplyAmmo,
    supplyRepairTools: unit.supplyRepairTools,
    sweeping: unit.sweeping,
    isNaval: unit.isNaval,
    isAirUnit: unit.isAirUnit,
    aircraftDelivery: unit.aircraftDelivery ? { blocked: unit.aircraftDelivery.blocked } : null,
    factoryExit: unit.factoryExit ? { ...unit.factoryExit } : null,
    quadRecoveryCarrierId: unit.quadRecoveryCarrierId ?? null,
    quadRecoveryCargo: unit.quadRecoveryCargo,
    quadRecoveryOrder: unit.quadRecoveryOrder ?? null,
    coverAssociation: unit.coverAssociation ?? null,
    coverOrder: unit.coverOrder ?? null,
    coverCompromised: unit.coverCompromised === true,
    embarkedOnId: unit.embarkedOnId,
    embarkedUnitIds: unit.embarkedUnitIds,
    embarkedUnitTypes: unit.embarkedUnitTypes,
    pendingLoadUnitId: unit.pendingLoadUnitId,
    pendingLoadUnitIds: unit.pendingLoadUnitIds,
    pendingUnloadTile: unit.pendingUnloadTile,
    transportOperation: unit.transportOperation,
    transportTransfer: unit.transportTransfer,
    transportCapacity: unit.transportCapacity,
    weight: unit.weight,
    cargoWeight: unit.cargoWeight,
    c5Mission: unit.c5Mission ?? null,
    c5GroundOccupancy: unit.c5GroundOccupancy,
    c5Drop: unit.c5Drop ?? null,
    c5Boarding: unit.c5Boarding ?? null,
    dropQueueState: unit.dropQueueState ?? null,
    flightState: unit.flightState,
    altitude: unit.altitude,
    carrierId: unit.carrierId,
    homeCarrierId: unit.homeCarrierId || null,
    homeAirstripId: unit.homeAirstripId || null,
    carrierStrikeActive: Boolean(unit.carrierStrikeActive),
    carrierStrikeTargetIds: unit.carrierStrikeTargetIds || null,
    pendingCarrierStrikeTargetId: unit.pendingCarrierStrikeTargetId || null,
    carrierResumeAttack: Boolean(unit.carrierResumeAttack),
    carrierResumeAttackTargetId: unit.carrierResumeAttackTargetId || null,
    carrierDeckSlotIndex: unit.carrierDeckSlotIndex,
    carrierOperation: unit.carrierOperation,
    carrierAircraftIds: unit.carrierAircraftIds,
    carrierFuel: unit.carrierFuel,
    maxCarrierFuel: unit.maxCarrierFuel,
    carrierAmmo: unit.carrierAmmo,
    maxCarrierAmmo: unit.maxCarrierAmmo,
    remainingWaterMines: unit.remainingWaterMines,
    waterMineSweepMode: unit.waterMineSweepMode,
    pendingWaterMineTile: unit.pendingWaterMineTile,
    selectedTurret: unit.selectedTurret,
    turretDamageOrder: unit.turretDamageOrder,
    batteries: unit.batteries,
    lastHullTargetId: unit.lastHullTargetId,
    broadsideStartedAt: unit.broadsideStartedAt,
    broadsideReloadUntil: unit.broadsideReloadUntil,
    depthState: unit.depthState,
    depthTransitionStartedAt: unit.depthTransitionStartedAt,
    depthTransitionProgress: unit.depthTransitionProgress,
    detectedByOwners: unit.detectedByOwners,
    lastTorpedoTime: unit.lastTorpedoTime,
    lastDepthChargeTime: unit.lastDepthChargeTime
  }))

  // Serialize buildings with essential properties
  const buildings = (gameState.buildings || []).map(building => {
    const constructionElapsed = getBuildingConstructionElapsed(building, simNow)
    const sellElapsed = typeof building.sellStartTime === 'number'
      ? Math.max(0, simNow - building.sellStartTime)
      : null
    return {
      id: building.id,
      automationCompletion: building.automationCompletion || null,
      type: building.type,
      power: restoredBuildingGridPower(building),
      powerDisconnected: building.powerDisconnected,
      owner: building.owner,
      ...(building.type === 'droneFactory' && { rallyPoint: building.rallyPoint ?? null }),
      x: building.x,
      y: building.y,
      width: building.width,
      height: building.height,
      health: building.health,
      maxHealth: building.maxHealth,
      wallPedestal: hasWallPedestal(building) || undefined,
      gateLowered: building.gateLowered,
      gateLastUpdate: building.gateLastUpdate,
      constructionProgress: building.constructionProgress,
      constructionStartTime: building.constructionStartTime,
      constructionElapsed,
      simulationConstructionStartedAt: building.simulationConstructionStartedAt,
      constructionFinished: building.constructionFinished,
      isBeingBuilt: building.isBeingBuilt,
      isBeingSold: building.isBeingSold,
      sellStartTime: building.sellStartTime,
      sellElapsed,
      f22OccupiedSlotUnitIds: building.f22OccupiedSlotUnitIds,
      f22ReservedSlotUnitIds: building.f22ReservedSlotUnitIds,
      ammo: building.ammo,
      maxAmmo: building.maxAmmo,
      sulfurTnt: building.sulfurTnt,
      siloCapacityTnt: building.siloCapacityTnt,
      ammoStore: building.ammoStore ? { ...building.ammoStore } : undefined,
      typedAmmo: building.typedAmmo ? { ...building.typedAmmo } : undefined,
      turretDirection: building.turretDirection,
      muzzleFlashIndex: building.muzzleFlashIndex,
      barrelShotElapsed: building.barrelShotTimes?.map(time => simulationElapsed(simNow, time)),
      // Animation state uses the simulation clock on both peers
      muzzleFlashElapsed: simulationElapsed(simNow, building.muzzleFlashStartTime),
      recoilElapsed: simulationElapsed(simNow, building.recoilStartTime)
    }
  })

  // Serialize bullets/projectiles with full properties - use mainBullets from main.js as that's the authoritative array
  const bullets = (mainBullets || []).map(bullet => ({
    id: bullet.id,
    x: bullet.x,
    y: bullet.y,
    startX: bullet.startX,
    startY: bullet.startY,
    targetX: bullet.targetX,
    targetY: bullet.targetY,
    vx: bullet.vx,
    vy: bullet.vy,
    owner: bullet.owner,
    damage: bullet.damage,
    type: bullet.type,
    projectileType: bullet.projectileType,
    originType: bullet.originType,
    speed: bullet.speed,
    startTime: bullet.startTime,
    ballistic: bullet.ballistic,
    homing: bullet.homing,
    dx: bullet.dx,
    dy: bullet.dy,
    distance: bullet.distance,
    flightDuration: bullet.flightDuration,
    ballisticDuration: bullet.ballisticDuration,
    arcHeight: bullet.arcHeight,
    parabolic: bullet.parabolic
  }))

  // Serialize factories (construction yards) with essential properties
  const factories = (mainFactories || []).map(factory => ({
    id: factory.id,
    type: factory.type,
    owner: factory.owner,
    x: factory.x,
    y: factory.y,
    width: factory.width,
    height: factory.height,
    health: factory.health,
    maxHealth: factory.maxHealth,
    budget: factory.budget,
    rallyPoint: factory.rallyPoint,
    productionCountdown: factory.productionCountdown,
    powerDisconnected: factory.powerDisconnected
  }))

  // Serialize explosions in world pixels. Default destruction frame rects are
  // rehydrated on the client so the snapshot does not carry the full sheet.
  const explosions = (gameState.explosions || []).map(exp => serializeExplosion(exp, simNow))

  // Serialize unit wrecks
  const unitWrecks = (gameState.unitWrecks || []).map(wreck => ({
    id: wreck.id,
    sourceUnitId: wreck.sourceUnitId,
    unitType: wreck.unitType,
    x: wreck.x,
    y: wreck.y,
    tileX: wreck.tileX,
    tileY: wreck.tileY,
    direction: wreck.direction,
    turretDirection: wreck.turretDirection,
    createdAt: wreck.createdAt,
    owner: wreck.owner,
    health: wreck.health,
    maxHealth: wreck.maxHealth,
    contactPenaltyUntil: readContactPenaltyUntil(wreck),
    spriteCacheKey: wreck.spriteCacheKey
  }))

  const automationSession = exportAutomationSession([...mainUnits, ...(gameState.buildings || []), ...mainFactories])
  const automationVersion = getPolicyStoreVersion()
  if (!fullAutomation && lastAutomationSourceVersion === automationVersion) delete automationSession.records
  lastAutomationSourceVersion = automationVersion
  const burnedFuel = []
  return {
    perks: exportPerkState(),
    automationSession,
    units,
    buildings,
    bullets,
    factories,
    explosions,
    unitWrecks,
    waterMines: (gameState.waterMines || []).map(mine => ({ ...mine })),
    depthCharges: (gameState.depthCharges || []).map(charge => ({ ...charge })),
    money: gameState.money,
    partyMoney: createPartyMoneySnapshot(),
    gamePaused: gameState.gamePaused,
    gameStarted: gameState.gameStarted,
    partyStates: resumeWorldProof ? gameState.partyStates?.map(({ partyId, color, owner, aiActive, localAutomationEnabled, llmControlled, lastConnectedAt, unresponsiveSince }) => ({ partyId, color, owner, aiActive, localAutomationEnabled, llmControlled, lastConnectedAt, unresponsiveSince })) : gameState.partyStates,
    ...(resumeWorldProof ? { resumeWorldProof } : {}),
    diplomacy: gameState.diplomacy,
    // Include map seed, dimensions, and player count so client can generate matching map
    mapSeed: gameState.mapSeed,
    mapTopologyFingerprint: gameState.mapTopologyFingerprint,
    mapTopologySheets: fullAutomation || !gameState.gameStarted ? gameState.mapTopologySheets : undefined,
    mapTilesX: gameState.mapTilesX,
    mapTilesY: gameState.mapTilesY,
    playerCount: gameState.playerCount,
    ...normalizeDecorationSettings(gameState),
    useIntegratedSpriteSheetMode: Boolean(gameState.useIntegratedSpriteSheetMode),
    activeSpriteSheetSelections: gameState.activeSpriteSheetSelections,
    cityBuildings: getCityBuildings(gameState.mapGrid).map(building => ({ ...building })),
    mapOreFieldCount: gameState.mapOreFieldCount,
    mapOreTotalValue: gameState.mapOreTotalValue,
    mapSulfurSeedCount: gameState.mapSulfurSeedCount ?? null,
    mapSulfurDepositQuantity: gameState.mapSulfurDepositQuantity ?? null,
    ammoEconomy: gameState.ammoEconomy ? JSON.parse(JSON.stringify(gameState.ammoEconomy)) : undefined,
    mapLandFlattening: flattening(gameState.mapLandFlattening),
    mapLandMaxLevel: landLevelBound(gameState.mapLandMaxLevel),
    mapLandDeepLevel: landLevelBound(gameState.mapLandDeepLevel),
    mapWaterPercent: gameState.mapWaterPercent,
    mapRockPercent: gameState.mapRockPercent,
    mapShoreNorth: gameState.mapShoreNorth,
    mapShoreWest: gameState.mapShoreWest,
    mapShoreEast: gameState.mapShoreEast,
    mapShoreSouth: gameState.mapShoreSouth,
    mapCenterLake: gameState.mapCenterLake,
    mapRiver: gameState.mapRiver,
    activeSpriteSheetBiomeTag: gameState.activeSpriteSheetBiomeTag,
    mapBiomeRegionCount: gameState.mapBiomeRegionCount,
    mapBiomeDistribution: gameState.mapBiomeDistribution,
    mapBiomeWeights: { ...gameState.mapBiomeWeights },
    mapShorelineWidth: gameState.mapShorelineWidth,
    mapBiomeTransitionPixels: gameState.mapBiomeTransitionPixels,
    mapSnowOnPlateaus: gameState.mapSnowOnPlateaus,
    // Game settings that clients must inherit from host
    oreSpreadEnabled: ORE_SPREAD_ENABLED,
    oreSpreadInterval: ORE_SPREAD_INTERVAL,
    fireSettings: { oilLifetimeMs: OIL_TRAIL_LIFETIME, spread: FIRE_SPREAD_PROBABILITY, damage: FIRE_DAMAGE_PER_SECOND, windX: WIND_DIRECTION.x, windY: WIND_DIRECTION.y },
    fires: gameState.fires || [],
    oilTrails: gameState.oilTrails || [],
    riverBridges: bridges(gameState.mapGrid).map(span => ({ ...span })),
    mapDecals: serializeMapDecals(gameState.mapGrid, burnedFuel),
    burnedFuel,
    simulationTime: simNow,
    shadowOfWarEnabled: gameState.shadowOfWarEnabled,
    showEnemyResources: gameState.showEnemyResources,
    // Sync defeated players so clients can detect their own defeat
    defeatedPlayers: gameState.defeatedPlayers instanceof Set
      ? Array.from(gameState.defeatedPlayers)
      : (Array.isArray(gameState.defeatedPlayers) ? gameState.defeatedPlayers : []),
    timestamp: Date.now()
  }
}

/**
 * Sync the map from host (seed, dimensions, playerCount) and regenerate if needed
 * @param {string} seed - Map seed from host
 * @param {number} width - Map width in tiles
 * @param {number} height - Map height in tiles
 * @param {number} playerCount - Number of players from host
 * @param {number} mapOreFieldCount - Number of ore fields from host
 * @param {number} mapOreTotalValue - Total ore value budget from host
 * @param {Object|null} terrainSettings - Additional terrain controls from host
 */
function syncClientMap(seed, width, height, playerCount, mapOreFieldCount, mapOreTotalValue, terrainSettings = null) {
  if (!seed || !width || !height) {
    return false
  }

  // Only regenerate map once per connection
  if (mapSynced && (gameState.gameStarted || terrainSettings?.mapTopologyFingerprint === gameState.mapTopologyFingerprint)) {
    return true
  }

  const mapRestoreTransaction = beginMapMutationTransaction(
    { width, height },
    { replace: true }
  )
  try {
    window.logger('[GameCommandSync] Syncing map from host - seed:', seed, 'dimensions:', width, 'x', height, 'playerCount:', playerCount, 'mapOreFieldCount:', mapOreFieldCount, 'mapOreTotalValue:', mapOreTotalValue, 'terrainSettings:', terrainSettings)

    // Update map dimensions in config module
    setMapDimensions(width, height)

    // Store the host's map seed and player count BEFORE map generation
    // Player count affects road generation in gameSetup.js
    gameState.mapSeed = seed
    gameState.mapTilesX = width
    gameState.mapTilesY = height
    if (playerCount) {
      gameState.playerCount = playerCount
    }
    if (Number.isFinite(mapOreFieldCount)) {
      gameState.mapOreFieldCount = mapOreFieldCount
    }
    if (Number.isFinite(mapOreTotalValue)) {
      gameState.mapOreTotalValue = mapOreTotalValue
    }
    if (terrainSettings && typeof terrainSettings === 'object') {
      gameState.mapTopologyFingerprint = terrainSettings.mapTopologyFingerprint || 'default'
      Object.assign(gameState, normalizeDecorationSettings(terrainSettings))
      if (typeof terrainSettings.useIntegratedSpriteSheetMode === 'boolean') {
        gameState.useIntegratedSpriteSheetMode = terrainSettings.useIntegratedSpriteSheetMode
        gameState.activeSpriteSheetSelections = terrainSettings.activeSpriteSheetSelections
      }
      gameState.mapLandFlattening = flattening(terrainSettings.mapLandFlattening)
      gameState.mapLandMaxLevel = landLevelBound(terrainSettings.mapLandMaxLevel)
      gameState.mapLandDeepLevel = landLevelBound(terrainSettings.mapLandDeepLevel)
      gameState.mapWaterPercent = terrainSettings.mapWaterPercent
      gameState.mapRockPercent = terrainSettings.mapRockPercent
      gameState.mapShoreNorth = !!terrainSettings.mapShoreNorth
      gameState.mapShoreWest = !!terrainSettings.mapShoreWest
      gameState.mapShoreEast = !!terrainSettings.mapShoreEast
      gameState.mapShoreSouth = !!terrainSettings.mapShoreSouth
      gameState.mapCenterLake = !!terrainSettings.mapCenterLake
      gameState.mapRiver = !!terrainSettings.mapRiver
      gameState.activeSpriteSheetBiomeTag = ['soil', 'sand', 'grass', 'snow', 'mixed'].includes(terrainSettings.activeSpriteSheetBiomeTag) ? terrainSettings.activeSpriteSheetBiomeTag : 'grass'
      gameState.mapBiomeRegionCount = terrainSettings.mapBiomeRegionCount
      gameState.mapBiomeDistribution = terrainSettings.mapBiomeDistribution
      gameState.mapBiomeWeights = terrainSettings.mapBiomeWeights
      gameState.mapShorelineWidth = terrainSettings.mapShorelineWidth
      gameState.mapSnowOnPlateaus = terrainSettings.mapSnowOnPlateaus !== false
    }

    // Call main.js function to regenerate map with host's seed and generation settings
    if (typeof regenerateMapForClient === 'function') {
      regenerateMapForClient(seed, width, height, playerCount, mapOreFieldCount, mapOreTotalValue, terrainSettings)
      window.logger('[GameCommandSync] Client map regenerated with host seed:', seed, 'playerCount:', playerCount, 'mapOreFieldCount:', mapOreFieldCount, 'mapOreTotalValue:', mapOreTotalValue, 'terrainSettings:', terrainSettings)
    } else {
    // Fallback: Initialize empty map grid if regenerateMapForClient is not available
      window.logger.warn('[GameCommandSync] regenerateMapForClient not available, creating empty map grid')
      gameState.mapGrid = []
      for (let y = 0; y < height; y++) {
        gameState.mapGrid[y] = []
        for (let x = 0; x < width; x++) {
          gameState.mapGrid[y][x] = { type: 'land', ore: false, oreDensity: 0, seedCrystal: false, seedCrystalDensity: 0, noBuild: 0 }
        }
      }
    }

    // Initialize occupancyMap
    if (!gameState.occupancyMap || gameState.occupancyMap.length !== height ||
      (gameState.occupancyMap[0] && gameState.occupancyMap[0].length !== width)) {
      window.logger('[GameCommandSync] Initializing client occupancyMap:', width, 'x', height)
      gameState.occupancyMap = []
      for (let y = 0; y < height; y++) {
        gameState.occupancyMap[y] = []
        for (let x = 0; x < width; x++) {
          gameState.occupancyMap[y][x] = 0
        }
      }
    }

    mapSynced = true
    return true
  } finally {
    commitMapMutationTransaction(mapRestoreTransaction)
    const restoredGrid = gameState.mapGrid
    if (Array.isArray(restoredGrid) && restoredGrid.length) {
      bindRenderingDensityPreparation()
      const firstRow = restoredGrid[0]
      const isCurrentMap = () => restoredGrid === gameState.mapGrid && restoredGrid[0] === firstRow
      clientMapPreparation = withPreparedRendering(async() => {
        if (!isCurrentMap()) return
        if (typeof terrainSettings?.useIntegratedSpriteSheetMode === 'boolean') {
          const { applyIntegratedSpriteSheetRuntime } = await import('../ui/mapEditorControls.js')
          if (!isCurrentMap()) return
          await applyIntegratedSpriteSheetRuntime(null, { preserveTopology: true, authoritative: true, sheetsOverride: terrainSettings.mapTopologySheets })
        } else {
          const { publishPreparedRuntimeMap } = await import('../rendering.js')
          if (!isCurrentMap()) return
          await publishPreparedRuntimeMap(restoredGrid)
        }
        if (!isCurrentMap()) return
        const { prepareSatelliteMinimap } = await import('../rendering.js')
        if (isCurrentMap()) prepareSatelliteMinimap(restoredGrid)
      })
      clientMapPreparation.catch(error => {
        window.logger?.warn?.('Prepared map generation failed after network restore', error)
      })
    }
  }
}

/**
 * Apply a game state snapshot received from the host
 * @param {Object} snapshot - The game state snapshot
 */
export function applyGameStateSnapshot(snapshot) {
  if (!snapshot || isHost()) {
    return
  }

  // On first snapshot, initialize client with their partyId
  if (!clientInitialized && clientPartyId) {
    gameState.humanPlayer = clientPartyId
    window.logger('[GameCommandSync] Client initialized as party:', clientPartyId)

    // Mark as initialized so we only do this once
    clientInitialized = true
  }

  // Wall clock for construction timers. Selling, muzzle, recoil, explosions, and
  // bullets use the simulation clock so clients do not freeze or offset them.
  const now = performance.now()
  const simNow = getSimulationTime(gameState)

  // Remote clients are host-authoritative for economy and must adopt host party money.
  const localPartyId = clientPartyId || gameState.humanPlayer
  if (localPartyId && snapshot.partyMoney && typeof snapshot.partyMoney === 'object') {
    const syncedMoney = snapshot.partyMoney[localPartyId]
    if (Number.isFinite(syncedMoney)) {
      gameState.money = syncedMoney
    }
  }

  // Sync game pause state
  if (typeof snapshot.gamePaused === 'boolean') {
    gameState.gamePaused = snapshot.gamePaused
  }

  // Sync game started state
  if (typeof snapshot.gameStarted === 'boolean') {
    gameState.gameStarted = snapshot.gameStarted
  }

  const previousCoalitionWinners = gameState.diplomacy?.winners
  gameState.diplomacy = snapshot.diplomacy ?? null
  const coalitionWinners = gameState.diplomacy?.winners
  if (coalitionWinners?.length && !gameState.gameOver) {
    const localVictory = !gameState.isSpectator && coalitionWinners.includes(localPartyId)
    if (localVictory) recordOwnTerminalNotification(gameState, 'victory')
    gameState.gameOver = true
    gameState.gameResult = localVictory ? 'victory' : 'spectator_end'
    gameState.gameOverMessage = localVictory ? 'VICTORY - Your alliance won!' : 'GAME OVER - Alliance victory!'
    if (localVictory) gameState.wins++
  } else if (previousCoalitionWinners?.length && !coalitionWinners?.length) {
    gameState.gameOver = false
    gameState.gameResult = null
    gameState.gameOverMessage = null
  }

  // Sync party states
  if (Array.isArray(snapshot.partyStates)) {
    gameState.partyStates = snapshot.partyStates
  }

  // Sync map seed, dimensions, and player count from host, regenerate map if needed
  // This must happen before syncing buildings so placeBuilding can work
  if (snapshot.mapSeed && snapshot.mapTilesX && snapshot.mapTilesY) {
    syncClientMap(snapshot.mapSeed, snapshot.mapTilesX, snapshot.mapTilesY, snapshot.playerCount, snapshot.mapOreFieldCount, snapshot.mapOreTotalValue, {
      mapSulfurSeedCount: snapshot.mapSulfurSeedCount ?? null,
      mapSulfurDepositQuantity: snapshot.mapSulfurDepositQuantity ?? null,
      mapTopologyFingerprint: snapshot.mapTopologyFingerprint,
      mapTopologySheets: snapshot.mapTopologySheets,
      useIntegratedSpriteSheetMode: snapshot.useIntegratedSpriteSheetMode,
      activeSpriteSheetSelections: snapshot.activeSpriteSheetSelections,
      ...normalizeDecorationSettings(snapshot),
      mapLandFlattening: snapshot.mapLandFlattening,
      mapLandMaxLevel: snapshot.mapLandMaxLevel,
      mapLandDeepLevel: snapshot.mapLandDeepLevel,
      mapWaterPercent: snapshot.mapWaterPercent,
      mapRockPercent: snapshot.mapRockPercent,
      mapShoreNorth: snapshot.mapShoreNorth,
      mapShoreWest: snapshot.mapShoreWest,
      mapShoreEast: snapshot.mapShoreEast,
      mapShoreSouth: snapshot.mapShoreSouth,
      mapCenterLake: snapshot.mapCenterLake,
      mapRiver: snapshot.mapRiver,
      activeSpriteSheetBiomeTag: snapshot.activeSpriteSheetBiomeTag,
      mapBiomeRegionCount: snapshot.mapBiomeRegionCount,
      mapBiomeDistribution: snapshot.mapBiomeDistribution,
      mapBiomeWeights: snapshot.mapBiomeWeights,
      mapShorelineWidth: snapshot.mapShorelineWidth,
      mapBiomeTransitionPixels: snapshot.mapBiomeTransitionPixels,
      mapSnowOnPlateaus: snapshot.mapSnowOnPlateaus
    })
  }

  setOilTrailLifetime(snapshot.fireSettings?.oilLifetimeMs)
  if (snapshot.fireSettings) { setFireSpreadProbability(snapshot.fireSettings.spread); setFireDamagePerSecond(snapshot.fireSettings.damage); if (Number.isFinite(snapshot.fireSettings.windX)) setWindDirectionX(snapshot.fireSettings.windX); if (Number.isFinite(snapshot.fireSettings.windY)) setWindDirectionY(snapshot.fireSettings.windY) }
  previouslyBurningBuildingIds.clear()
  if (gameState.fires?.length) {
    for (const { x, y } of gameState.fires) {
      const building = gameState.mapGrid?.[y]?.[x]?.building
      if (building?.id && building.owner === gameState.humanPlayer) previouslyBurningBuildingIds.add(building.id)
    }
  }
  restoreFires(gameState, gameState.mapGrid, snapshot.fires || [])
  restoreOilTrails(gameState, gameState.mapGrid, snapshot.oilTrails, snapshot.simulationTime)
  for (const { x, y } of snapshot.burnedFuel || []) burnOut(gameState, gameState.mapGrid, x, y)
  applyBridgeSnapshot(gameState.mapGrid, gameState, snapshot.riverBridges)
  if (Array.isArray(snapshot.cityBuildings)) applyCitySnapshot(gameState.mapGrid, gameState, snapshot.cityBuildings)

  if (Array.isArray(snapshot.mapDecals)) {
    applyMapDecals(gameState.mapGrid, snapshot.mapDecals)
  }
  if (snapshot.ammoEconomy) {
    gameState.ammoEconomy = JSON.parse(JSON.stringify(snapshot.ammoEconomy))
  }

  // Sync game settings from host - clients cannot change these
  if (typeof snapshot.oreSpreadEnabled === 'boolean') {
    setOreSpreadEnabled(snapshot.oreSpreadEnabled)
    // Update the checkbox UI to reflect host's setting
    const oreCheckbox = document.getElementById('oreSpreadCheckbox')
    if (oreCheckbox) {
      oreCheckbox.checked = snapshot.oreSpreadEnabled
    }
  }
  if (Number.isFinite(snapshot.oreSpreadInterval)) {
    setOreSpreadInterval(snapshot.oreSpreadInterval)
    const oreSpreadIntervalInput = document.getElementById('mapOreSpreadIntervalSeconds')
    if (oreSpreadIntervalInput) {
      oreSpreadIntervalInput.value = Math.max(1, Math.round(snapshot.oreSpreadInterval / 1000))
    }
  }
  if (typeof snapshot.shadowOfWarEnabled === 'boolean') {
    gameState.shadowOfWarEnabled = snapshot.shadowOfWarEnabled
    // Update the checkbox UI to reflect host's setting
    const shadowCheckbox = document.getElementById('shadowOfWarCheckbox')
    if (shadowCheckbox) {
      shadowCheckbox.checked = snapshot.shadowOfWarEnabled
    }
  }

  // Sync showEnemyResources setting from host
  if (typeof snapshot.showEnemyResources === 'boolean') {
    gameState.showEnemyResources = snapshot.showEnemyResources
  }

  // Sync defeated players from host - check if local player is in the defeated list
  if (Array.isArray(snapshot.defeatedPlayers)) {
    // Convert to Set
    gameState.defeatedPlayers = new Set(snapshot.defeatedPlayers)

    // Check if the local player (client's humanPlayer) was just defeated
    if (gameState.defeatedPlayers.has(gameState.humanPlayer) && !gameState.localPlayerDefeated && !gameState.isSpectator) {
      recordOwnTerminalNotification(gameState, 'defeat')
      gameState.localPlayerDefeated = true
      gameState.gameResult = 'defeat'
      gameState.gameOverMessage = 'DEFEAT'
      gameState.losses++
      // Play defeat sound only once
      if (!gameState._defeatSoundPlayed) {
        gameState._defeatSoundPlayed = true
        // Import playSound dynamically to avoid circular dependency
        import('../sound.js').then(({ playSound }) => {
          playSound('battleLost', 1.0, 0, true)
        })
      }
    }
  }

  // Sync units - update the mainUnits array from main.js (which is what rendering uses)
  // This ensures all units from all parties are visible
  // Use interpolation for smooth movement between snapshots
  if (Array.isArray(snapshot.units)) {
    // Create a map of existing units by ID for merging non-serialized properties
    const existingById = new Map()
    mainUnits.forEach(u => {
      if (u.id) existingById.set(u.id, u)
    })

    // Track which unit IDs are in this snapshot (to clean up removed units from interpolation state)
    const snapshotUnitIds = new Set()

    // Build the updated units array, preserving local-only properties (like cached sprites)
    let ownCrewlessCapacityLost = false
    const updatedUnits = snapshot.units.map(snapshotUnit => {
      if (snapshotUnit.automationCompletion && getCompletionReceipt(snapshotUnit.automationCompletion.receiptId)) applyProductionCompletionAck({ ...snapshotUnit.automationCompletion, ownerId: snapshotUnit.owner, status: 'completed' })
      snapshotUnitIds.add(snapshotUnit.id)
      const existing = existingById.get(snapshotUnit.id)
      const contactPenaltyUntil = restoreContactPenaltyUntil(snapshotUnit, snapshot.simulationTime, simNow)
      const oilBurningUntil = snapshotUnit.oilBurningUntil > 0 ? Math.max(0, simNow + snapshotUnit.oilBurningUntil - (Number(snapshot.simulationTime) || 0)) : 0
      const flareReady = snapshotUnit.type === 'flareTank' ? Math.max(0, simNow + (Number(snapshotUnit.flareCarpetReadyAt) || 0) - (Number(snapshot.simulationTime) || 0)) : undefined

      // Convert elapsed times back to absolute start times for animations
      // This allows animations to work correctly across machines with different performance.now() bases
      const muzzleFlashStartTime = snapshotUnit.muzzleFlashElapsed != null
        ? simNow - snapshotUnit.muzzleFlashElapsed
        : null
      const recoilStartTime = snapshotUnit.recoilElapsed != null
        ? simNow - snapshotUnit.recoilElapsed
        : null

      if (existing) {
        // Set up interpolation: store current position as prev, snapshot as target
        unitInterpolationState.set(snapshotUnit.id, {
          prevX: existing.x,
          prevY: existing.y,
          targetX: snapshotUnit.x,
          targetY: snapshotUnit.y,
          prevDir: existing.direction,
          targetDir: snapshotUnit.direction,
          prevTurretDir: existing.turretDirection,
          targetTurretDir: snapshotUnit.turretDirection
        })

        // Merge all snapshot data EXCEPT position (which we'll interpolate) and elapsed times (already converted)
        const { x, y, tileX, tileY, direction, turretDirection, muzzleFlashElapsed: _mfe, recoilElapsed: _re, ...nonPositionData } = snapshotUnit
        const previousFlightState = existing.flightState
        const wasDescending = Boolean(existing.c5Drop)
        const previousBlock = existing.aircraftDelivery?.blocked
        const offlineBefore = existing.crewlessInstalled === true && existing.crewlessActive !== true
        Object.assign(existing, nonPositionData)
        existing.contactPenaltyUntil = contactPenaltyUntil
        existing.oilBurningUntil = oilBurningUntil
        if (flareReady !== undefined) {
          existing.flareCarpetReadyAt = flareReady
          existing.flareJet = snapshotUnit.flareJet ?? null
        }
        if (!offlineBefore && existing.owner === localPartyId && existing.crewlessInstalled === true && existing.crewlessActive !== true) {
          ownCrewlessCapacityLost = true
        }
        if (existing.owner === localPartyId && existing.aircraftDelivery?.blocked && existing.aircraftDelivery.blocked !== previousBlock) {
          showAircraftDeliveryBlock(existing)
        }
        if (existing.type === 'c5Galaxy' || existing.c5Drop) playC5TransitionSound(existing, previousFlightState, wasDescending)
        // Apply converted animation times
        existing.muzzleFlashStartTime = muzzleFlashStartTime
        existing.recoilStartTime = recoilStartTime
        // Store target position for when interpolation completes
        existing._targetX = x
        existing._targetY = y
        existing._targetTileX = tileX
        existing._targetTileY = tileY
        existing._targetDirection = direction
        existing._targetTurretDirection = turretDirection
        return existing
      } else {
        // New unit from host - no interpolation, just place it
        unitInterpolationState.set(snapshotUnit.id, {
          prevX: snapshotUnit.x,
          prevY: snapshotUnit.y,
          targetX: snapshotUnit.x,
          targetY: snapshotUnit.y,
          prevDir: snapshotUnit.direction,
          targetDir: snapshotUnit.direction,
          prevTurretDir: snapshotUnit.turretDirection,
          targetTurretDir: snapshotUnit.turretDirection
        })
        // Create new unit with converted animation times
        const { muzzleFlashElapsed: _mfe, recoilElapsed: _re, ...unitData } = snapshotUnit
        const unit = { ...unitData, muzzleFlashStartTime, recoilStartTime, contactPenaltyUntil, oilBurningUntil, ...(flareReady !== undefined ? { flareCarpetReadyAt: flareReady } : {}) }
        if (unit.owner === localPartyId && unit.aircraftDelivery?.blocked) showAircraftDeliveryBlock(unit)
        return unit
      }
    })

    // Clean up interpolation state for units that no longer exist
    for (const unitId of unitInterpolationState.keys()) {
      if (!snapshotUnitIds.has(unitId)) {
        unitInterpolationState.delete(unitId)
      }
    }

    // Update snapshot time for interpolation
    lastSnapshotTime = now

    // Replace contents of mainUnits array in-place (so GameLoop reference stays valid)
    mainUnits.length = 0
    mainUnits.push(...updatedUnits)
    if (ownCrewlessCapacityLost) notifyCrewlessCapacity(gameState, localPartyId)

    // Also keep gameState.units in sync
    gameState.units = mainUnits
  }

  if (Array.isArray(snapshot.waterMines)) {
    gameState.waterMines = snapshot.waterMines.map(mine => ({ ...mine }))
    rebuildWaterMineLookup()
  }
  if (Array.isArray(snapshot.depthCharges)) {
    gameState.depthCharges = snapshot.depthCharges.map(charge => ({ ...charge }))
  }

  // Sync buildings - replace entire array from host snapshot
  // This ensures all buildings (including new ones) are properly synced
  if (Array.isArray(snapshot.buildings)) {
    // Create a map of existing buildings by ID and position for merging non-serialized properties
    const existingByIdOrPos = new Map()
    ;(gameState.buildings || []).forEach(b => {
      const key = b.id || `${b.type}_${b.x}_${b.y}`
      existingByIdOrPos.set(key, b)
    })

    // Track new buildings for occupancy map update
    const newBuildings = []

    // Replace buildings array with snapshot data, preserving any local-only properties
    gameState.buildings = snapshot.buildings.map(snapshotBuilding => {
      if (snapshotBuilding.automationCompletion && getCompletionReceipt(snapshotBuilding.automationCompletion.receiptId)) applyProductionCompletionAck({ ...snapshotBuilding.automationCompletion, ownerId: snapshotBuilding.owner, status: 'completed' })
      const key = snapshotBuilding.id || `${snapshotBuilding.type}_${snapshotBuilding.x}_${snapshotBuilding.y}`
      const existing = existingByIdOrPos.get(key)

      // Convert elapsed times back to absolute start times for animations
      const muzzleFlashStartTime = snapshotBuilding.muzzleFlashElapsed != null
        ? simNow - snapshotBuilding.muzzleFlashElapsed
        : null
      const recoilStartTime = snapshotBuilding.recoilElapsed != null
        ? simNow - snapshotBuilding.recoilElapsed
        : null

      const constructionStartTime = snapshotBuilding.constructionElapsed != null
        ? now - snapshotBuilding.constructionElapsed
        : (snapshotBuilding.constructionStartTime ?? existing?.constructionStartTime ?? now)
      // A joining client's local tick origin may differ from the host's.
      // Rebase the authoritative elapsed progress onto the local visual clock.
      const constructionElapsed = snapshotBuilding.constructionElapsed
      const simulationConstructionStartedAt = Number.isFinite(constructionElapsed)
        ? simNow - Math.max(0, constructionElapsed)
        : existing?.simulationConstructionStartedAt ?? simNow
      const sellStartTime = snapshotBuilding.sellElapsed != null
        ? simNow - snapshotBuilding.sellElapsed
        : (snapshotBuilding.sellStartTime ?? existing?.sellStartTime ?? null)

      if (existing) {
        // Merge snapshot data into existing building to preserve non-synced properties
        // But respect construction animation state from snapshot
        const { muzzleFlashElapsed: _mfe, recoilElapsed: _re, constructionElapsed: _ce, sellElapsed: _se, ...buildingData } = snapshotBuilding
        if (snapshotBuilding.type === 'droneFactory' && snapshotBuilding.owner === gameState.humanPlayer &&
            (existing.constructionFinished !== snapshotBuilding.constructionFinished ||
             existing.isBeingSold !== snapshotBuilding.isBeingSold)) gameState.pendingButtonUpdate = true
        Object.assign(existing, buildingData)
        if (!Number.isFinite(existing.power)) existing.power = restoredBuildingGridPower(existing)
        // Apply converted animation times
        existing.muzzleFlashStartTime = muzzleFlashStartTime
        existing.recoilStartTime = recoilStartTime
        restoreBuildingBarrelTimes(existing, snapshotBuilding, simNow)
        existing.constructionStartTime = constructionStartTime
        existing.simulationConstructionStartedAt = simulationConstructionStartedAt
        existing.sellStartTime = sellStartTime
        return existing
      } else {
        // New building from host - use snapshot's construction state if available
        // Otherwise start construction animation
        const { muzzleFlashElapsed: _mfe2, recoilElapsed: _re2, constructionElapsed: _ce2, sellElapsed: _se2, ...buildingData } = snapshotBuilding
        const newBuilding = {
          ...buildingData,
          power: restoredBuildingGridPower(buildingData),
          muzzleFlashStartTime,
          recoilStartTime,
          isBuilding: true,
          constructionFinished: snapshotBuilding.constructionFinished === true,
          constructionStartTime,
          simulationConstructionStartedAt,
          sellStartTime
        }
        restoreBuildingBarrelTimes(newBuilding, snapshotBuilding, simNow)
        newBuildings.push(newBuilding)
        return newBuilding
      }
    })

    // Place new buildings in the map grid and occupancy map
    // Must check that mapGrid is properly initialized (not just truthy but has rows/columns)
    const mapGridReady = gameState.mapGrid && gameState.mapGrid.length > 0 &&
                         Array.isArray(gameState.mapGrid[0]) && gameState.mapGrid[0].length > 0
    if (newBuildings.length > 0 && mapGridReady) {
      window.logger('[GameCommandSync] Placing', newBuildings.length, 'new buildings in client mapGrid')
      newBuildings.forEach(building => {
        // Verify building position is within map bounds before placing
        if (building.y >= 0 && building.y + (building.height || 1) <= gameState.mapGrid.length &&
            building.x >= 0 && building.x + (building.width || 1) <= (gameState.mapGrid[0]?.length || 0)) {
          placeBuilding(building, gameState.mapGrid, gameState.occupancyMap, { recordTransition: false })
        } else {
          window.logger.warn('[GameCommandSync] Building outside map bounds:', building.type, 'at', building.x, building.y)
        }
      })

      // Trigger tech tree sync after buildings are added
      if (needsTechTreeSync) {
        needsTechTreeSync = false
        requestTechTreeSync()
      }
    } else if (newBuildings.length > 0) {
      window.logger.warn('[GameCommandSync] Cannot place buildings - mapGrid not ready. newBuildings:', newBuildings.length, 'mapGrid length:', gameState.mapGrid?.length)
    }
  }

  for (const { x, y } of gameState.fires) {
    const building = gameState.mapGrid?.[y]?.[x]?.building
    if (building?.id && building.owner === gameState.humanPlayer && !previouslyBurningBuildingIds.has(building.id)) {
      previouslyBurningBuildingIds.add(building.id)
      notifyBuildingFire(gameState, gameState.mapGrid, building)
    }
  }

  // Sync factories - update both gameState.factories and mainFactories from main.js
  if (Array.isArray(snapshot.factories)) {
    const existingFactories = gameState.factories || []
    const snapshotFactoryIds = new Set(snapshot.factories.map(f => f.id))

    // Remove factories that no longer exist
    gameState.factories = existingFactories.filter(f => snapshotFactoryIds.has(f.id))

    // Update or add factories
    snapshot.factories.forEach(snapshotFactory => {
      const existing = gameState.factories.find(f => f.id === snapshotFactory.id)
      if (existing) {
        // Update existing factory properties
        Object.assign(existing, snapshotFactory)
      } else {
        // Add new factory
        gameState.factories.push(snapshotFactory)
      }
    })

    // Also sync mainFactories array from main.js for compatibility
    mainFactories.length = 0
    mainFactories.push(...gameState.factories)
  }

  applyOwnerRepairSnapshot(gameState, localPartyId, snapshot.ownerBuildingRepairs)
  applyOwnerOrbitalSnapshot(gameState, snapshot.ownerOrbitalPurchase, true)
  applyOwnerReceiverDisplaySnapshot(gameState, snapshot.ownerReceiverDisplay, true)

  // Sync bullets - update the mainBullets array from main.js.
  // Positions are projected in updateUnitInterpolation from this baseline.
  if (Array.isArray(snapshot.bullets)) {
    const hostSim = Number.isFinite(snapshot.simulationTime) ? snapshot.simulationTime : null
    const existingById = new Map()
    mainBullets.forEach(b => {
      if (b.id) existingById.set(b.id, b)
    })

    const snapshotBulletIds = new Set()

    const updatedBullets = snapshot.bullets.map(snapshotBullet => {
      snapshotBulletIds.add(snapshotBullet.id)
      const existing = existingById.get(snapshotBullet.id)

      if (existing) {
        bulletInterpolationState.set(snapshotBullet.id, {
          prevX: existing.x,
          prevY: existing.y,
          targetX: snapshotBullet.x,
          targetY: snapshotBullet.y
        })

        const { x, y, ...nonPositionData } = snapshotBullet
        Object.assign(existing, nonPositionData)
        existing._targetX = x
        existing._targetY = y
        rebaseBulletTiming(existing, snapshotBullet, hostSim, simNow)
        return existing
      }

      bulletInterpolationState.set(snapshotBullet.id, {
        prevX: snapshotBullet.x,
        prevY: snapshotBullet.y,
        targetX: snapshotBullet.x,
        targetY: snapshotBullet.y
      })
      const created = { ...snapshotBullet }
      rebaseBulletTiming(created, snapshotBullet, hostSim, simNow)
      return created
    })

    for (const bulletId of bulletInterpolationState.keys()) {
      if (!snapshotBulletIds.has(bulletId)) {
        bulletInterpolationState.delete(bulletId)
      }
    }

    mainBullets.length = 0
    mainBullets.push(...updatedBullets)
    gameState.bullets = mainBullets
  }

  if (Array.isArray(snapshot.explosions)) {
    applySyncedExplosions(snapshot.explosions, simNow)
  }

  // Sync unit wrecks
  if (Array.isArray(snapshot.unitWrecks)) {
    // Initialize if needed
    if (!gameState.unitWrecks) {
      gameState.unitWrecks = []
    }

    // Create a map of existing wrecks by ID
    const existingById = new Map()
    gameState.unitWrecks.forEach(w => {
      if (w.id) existingById.set(w.id, w)
    })

    // Sync wrecks from snapshot
    const updatedWrecks = snapshot.unitWrecks.map(snapshotWreck => {
      const existing = existingById.get(snapshotWreck.id)
      const contactPenaltyUntil = restoreContactPenaltyUntil(snapshotWreck, snapshot.simulationTime, simNow)
      if (existing) {
        // Update existing wreck
        Object.assign(existing, snapshotWreck)
        existing.contactPenaltyUntil = contactPenaltyUntil
        return existing
      } else {
        // New wreck from host
        return { ...snapshotWreck, contactPenaltyUntil }
      }
    })

    // Replace wrecks array
    gameState.unitWrecks = updatedWrecks
  }

  if (snapshot.perks) restorePerkState(snapshot.perks)
  if (snapshot.automationSession) restoreAutomationSession(snapshot.automationSession, [...mainUnits, ...(gameState.buildings || []), ...mainFactories], { authority: 'host-snapshot' })
  lastSnapshotTime = now
}

/**
 * Create a client state update for the host
 * Only includes units and buildings owned by this client
 * @returns {Object}
 */
function createClientStateUpdate() {
  const explosionTime = getSimulationTime(gameState)
  const partyId = gameState.humanPlayer

  // Only include units owned by this client - use mainUnits as that's authoritative
  const units = mainUnits
    .filter(u => u.owner === partyId)
    .map(unit => ({
      id: unit.id,
      x: unit.x,
      y: unit.y,
      health: unit.health,
      direction: unit.direction,
      turretDirection: unit.turretDirection,
      gas: unit.gas,
      ammunition: unit.ammunition,
      crew: unit.crew,
      muzzleFlashStartTime: unit.muzzleFlashStartTime,
      recoilStartTime: unit.recoilStartTime,
      target: unit.target ? { id: unit.target.id } : null,
      moveTarget: unit.moveTarget,
      path: unit.path,
      remainingMines: unit.remainingMines,
      supplyCrew: unit.supplyCrew,
      supplyFuel: unit.supplyFuel,
      supplyAmmo: unit.supplyAmmo,
      supplyRepairTools: unit.supplyRepairTools,
      sweeping: unit.sweeping
    }))

  // Only include buildings owned by this client
  const buildings = (gameState.buildings || [])
    .filter(b => b.owner === partyId)
    .map(building => ({
      id: building.id,
      health: building.health,
      constructionElapsed: getBuildingConstructionElapsed(building, explosionTime),
      simulationConstructionStartedAt: building.simulationConstructionStartedAt,
      constructionStartTime: building.constructionStartTime,
      sellElapsed: typeof building.sellStartTime === 'number' ? Math.max(0, explosionTime - building.sellStartTime) : null,
      constructionFinished: building.constructionFinished,
      ammo: building.ammo,
      turretDirection: building.turretDirection,
      muzzleFlashStartTime: building.muzzleFlashStartTime
    }))

  // Include explosions created by this client's units
  const explosions = (gameState.explosions || []).map(exp => ({
    x: exp.x,
    y: exp.y,
    startElapsed: typeof exp.startTime === 'number' ? Math.max(0, explosionTime - exp.startTime) : 0,
    duration: exp.duration,
    maxRadius: exp.maxRadius,
    type: exp.type,
    assetPath: exp.assetPath,
    tileWidth: exp.tileWidth,
    tileHeight: exp.tileHeight,
    columns: exp.columns,
    rows: exp.rows,
    frameCount: exp.frameCount,
    frameSequence: exp.frameSequence,
    frameRects: exp.frameRects,
    loop: exp.loop,
    scale: exp.scale
  }))

  return {
    partyId,
    units,
    buildings,
    explosions,
    timestamp: Date.now()
  }
}

/**
 * Send client state update to host (client only)
 * Currently unused - reserved for future client->host state updates
 */
function _sendClientStateUpdate() {
  if (isHost() || !hasActiveRemoteSession()) {
    return
  }

  const update = createClientStateUpdate()
  broadcastGameCommand(
    'client-state-update',
    update,
    gameState.humanPlayer
  )
}

/**
 * Broadcast game state snapshot to all connected peers (host only)
 */
function broadcastGameStateSnapshot() {
  if (!isHost()) {
    return
  }

  const snapshot = createGameStateSnapshot()
  broadcastGameCommand(
    'game-state-snapshot',
    snapshot,
    gameState.humanPlayer
  )
}

// Handle for client state sync
let clientSyncHandle = null

/**
 * Start periodic game state synchronization
 * Host broadcasts full snapshots to clients
 * Clients do NOT send state updates - they only send user commands
 */
export function startGameStateSync() {
  if (isHost()) {
    // Host: broadcast full snapshots
    if (stateSyncHandle) return

    stateSyncHandle = setInterval(() => {
      if (hasActiveRemoteSession()) {
        broadcastGameStateSnapshot()
      }
    }, GAME_STATE_SYNC_INTERVAL_MS)
  }
  // Note: Client no longer sends periodic state updates
  // Client only sends user commands (move, attack, build, etc.)
}

/**
 * Stop game state synchronization
 */
export function stopGameStateSync() {
  if (stateSyncHandle) {
    clearInterval(stateSyncHandle)
    stateSyncHandle = null
  }
  if (clientSyncHandle) {
    clearInterval(clientSyncHandle)
    clientSyncHandle = null
  }
}

/**
 * Notify that a new client has connected to the host
 * This ensures the first snapshot includes all map configuration data
 */
export function notifyClientConnected() {
  lastAutomationSourceVersion = -1
  window.logger('[GameCommandSync] New client connected, first snapshot will include full map data')
  // The mapSynced flag is only used on clients, not on the host
  // The host always includes map data in snapshots anyway
  // This function serves as a hook for any host-side initialization when a client connects
}

/**
 * Check if this client is in a multiplayer session as a remote player
 * @returns {boolean}
 */
export function isRemoteClient() {
  return !isHost() && gameState.multiplayerSession?.isRemote === true
}

// Import dependencies needed for broadcasting
import { getActiveHostMonitor } from './webrtcSession.js'

// Called once after explicit acceptance and before acknowledging rematch readiness.
export async function prepareClientRound(snapshot) {
  mapSynced = false
  clientMapPreparation = null
  needsTechTreeSync = true
  gameState.gameTime = 0
  gameState.gameOver = false
  gameState.gameResult = null
  gameState.gameOverMessage = null
  applyGameStateSnapshot(snapshot)
  if (!mapSynced || !clientMapPreparation) throw new Error('The rematch map was not installed.')
  await clientMapPreparation
}

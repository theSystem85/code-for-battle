import { setGamePauseIcon } from './ui/pauseButtonIcon.js'
import { restoredBuildingGridPower } from './game/buildingGridFields.js'
import { chapterIndex, chapters } from './missions/tideglass.js'
import { attachSaveOverview, hideSaveOverview } from './ui/saveOverviewPopover.js'
import { maxRaw, packFile, readSaveText } from './saveEnvelope.js'
import { validateSaveState } from './saveValidation.js'
import { sanitizeSulfurSeedCount, sanitizeSulfurDepositQuantity, sulfurSessionSeedSuffix } from './game/ammoProduction/sulfur.js'
import { hasWallPedestal, structureVariantMaxHealth } from './game/wallStructureVariant.js'
import { flattening, reconcileRelief, landLevelBound } from './game/landRelief.js'
import { prepareRelief } from './rendering/landRelief.js'
import { restoreOrdinaryWorkshopServices } from './game/ordinaryWorkshopLift.js'
import { serializeOrdinaryBlueprint } from './planning/ordinaryBlueprintReservation.js'
import { restoreScopedProductionLedger, serializeScopedProductionLedger } from './game/scopedProductionLedger.js'
import { restoreCivilianOrbitalHoldings, serializeCivilianOrbitalHoldings } from './game/civilianOrbitalPayloads.js'
import { ordinaryOrbitalLaneSupported } from './game/orbitalOrderView.js'
import { hasLegacyOrbitalOrders, hasPristineNpcOnlyHumanAccount, restoreOrbitalPurchaseRuntime, serializeOrbitalPurchaseRuntime } from './game/orbitalPurchaseRuntime.js'
import { readContactPenaltyUntil } from './game/passiveContactPenalty.js'
import { beginResumableHostFromSave, clearResumableRuntimeForFreshLoad, invalidateResumableSaveBinding, rememberActiveResumableSave, resumableFeatureEnabled, waitForResumableSaveBinding } from './network/resumableGameRuntime.js'
import { hashResumeMapData } from './network/resumeWorldTransfer.js'
import { savedWorldFingerprint } from './network/resumableClient.js'
import { clearSavedMultiplayerRoster, confirmFreshLoadForSavedRoster, readSavedMultiplayerRoster, storeSavedMultiplayerRoster } from './network/savedMultiplayerRoster.js'
import { snapshotServiceQueue } from './game/serviceTaskAllocation.js'
import { readRescueSupportState, RESCUE_HELICOPTER } from './game/rescueSupport.js'
import { isQuadcopterType } from './production/aircraftProductionRules.js'
import { readCrewlessRetrofitState } from './game/crewlessRetrofitState.js'
import { bridges, restoreBridges } from './game/bridgeRoads.js'
import { saveRiverRoute, restoreRiverRoute } from './game/riverFlow.js'
import { CheckpointMapMirror } from './storage/checkpointMapMirror.js'
import { CheckpointEncoder } from './storage/checkpointEncoder.js'
import { addMapReplacedListener, getMapMutationRevisionStore } from './rendering/prepared/mapMutationNotifier.js'
import { OIL_TRAIL_LIFETIME, setOilTrailLifetime, FIRE_SPREAD_PROBABILITY, FIRE_DAMAGE_PER_SECOND, setFireSpreadProbability, setFireDamagePerSecond, WIND_DIRECTION, setWindDirectionX, setWindDirectionY } from './config.js'
import { restoreFires } from './game/fireSystem.js'
import { readOilLeakState, readFlareCarpetState, restoreOilTrails } from './game/oilTrails.js'
import { readNavalFireState, serializeLocalNavalFireState } from './game/navalFireStatus.js'
import { BIOMES, biomeLayersSignature, upgradeBiomeTransitions } from './game/mapBiomes.js'
import { findCityBuildingById } from './game/cityBuildings.js'
import { normalizeDecorationSettings } from './game/decorationSettings.js'
import { exportAutomationSession, restoreAutomationSession, resetPolicyStore } from './policies/policyStore.js'
import { exportPerkState, restorePerkState } from './perks/perkState.js'
// saveGame.js
import { clearChainBuildState, gameState } from './gameState.js'
import { GAME_STATE_SCHEMA_VERSION } from './gameStateSchema.js'
import { migrateLiveState } from './gameStateMigrations.js'
import { serializeAmmoEconomy } from './game/ammoProduction/economy.js'
import { restoreMatchAmmoEconomy } from './game/ammoProduction/simulation.js'
import { ensureTypedAmmo } from './game/ammoProduction/typedAmmo.js'
import { ensureTruckCargo } from './game/ammoProduction/truck.js'
import { migrateSavedSpriteSheetState } from './ui/spriteSheetRegistry.js'
import { factories } from './main.js'
import { units } from './main.js'
import { mapGrid } from './main.js'
import { bullets } from './main.js'
import { builtinMissions, getBuiltinMissionById } from './missions/index.js'
import { localizeMission } from './missions/missionText.js'
import { flushQueuedMissionIntro, queueMissionIntro } from './ui/missionIntro.js'
import { cleanupOreFromBuildings } from './gameSetup.js'
import {
  TILE_SIZE,
  TANKER_SUPPLY_CAPACITY,
  setMapDimensions,
  DEFAULT_MAP_TILES_X,
  DEFAULT_MAP_TILES_Y,
  AMMO_TRUCK_CARGO,
  HELIPAD_AMMO_RESERVE,
  MINE_HEALTH,
  MINE_ARM_DELAY,
  MINE_DEPLOY_STOP_TIME
} from './config.js'
import { enforceSmokeParticleCapacity } from './utils/smokeUtils.js'
import { createUnit } from './units.js'
import { buildingData, placeBuilding, updatePowerSupply } from './buildings.js'
import { showNotification } from './ui/notifications.js'
import { runWithLoadingScreen } from './ui/loadingScreen.js'
import { milestoneSystem } from './game/milestoneSystem.js'
import { initializeOccupancyMap } from './units.js'
import { getTextureManager, getMapRenderer, publishPreparedRuntimeMap, prepareSatelliteMinimap } from './rendering.js'
import { withPreparedRendering } from './rendering/prepared/runtimeGraphicsPreparation.js'
import {
  assignHarvesterToOptimalRefinery,
  getHarvestedTiles,
  getRefineryQueues,
  restoreHarvesterRuntimeState
} from './game/harvesterLogic.js'
import { productionQueue } from './productionQueue.js'
import {
  getCurrentGame,
  MAP_SEED_STORAGE_KEY,
  PLAYER_COUNT_STORAGE_KEY,
  ORE_FIELD_COUNT_STORAGE_KEY,
  ORE_TOTAL_VALUE_STORAGE_KEY,
  MAP_WIDTH_TILES_STORAGE_KEY,
  MAP_HEIGHT_TILES_STORAGE_KEY
} from './main.js'
import { updateDangerZoneMaps } from './game/dangerZoneMap.js'
import { getKeyboardHandler } from './inputHandler.js'
import { ensurePlayerBuildHistoryLoaded } from './savePlayerBuildPatterns.js'
import { getUniqueId, getBuildingIdentifier } from './utils.js'
import { ensureAirstripOperations, getAirstripParkingSpots, getAirstripRunwayPoints, setAirstripSlotOccupant, setC5ParkingOccupant, reserveC5ParkingSlots } from './utils/airstripUtils.js'
import { getHelipadLandingCenter } from './utils/helipadUtils.js'
import { rebuildMineLookup } from './game/mineSystem.js'
import { rebuildWaterMineLookup } from './game/waterMineSystem.js'
import { getSimulationTime } from './game/time.js'
import { ensureMultiplayerState, regenerateAllInviteTokens } from './network/multiplayerStore.js'
import { refreshSidebarMultiplayer } from './ui/sidebarMultiplayer.js'
import { initSaveGameEditor } from './ui/saveGameEditor.js'
import { stopHostInvite } from './network/webrtcSession.js'
import { gameRandom } from './utils/gameRandom.js'
import { getRNGState } from './utils/gameRandom.js'
import { deterministicRNG, initializeSessionRNG } from './network/deterministicRandom.js'
import {
  flushGameStorageWrites,
  verifyStoredItemPersisted,
  getStoredEntries,
  getStoredItem,
  getStoredItemSize,
  hasPendingStorageWrites,
  hasStoredItem,
  isGameStorageAvailable,
  persistsToIndexedDb,
  removeStoredItem,
  setStoredItem,
  waitForStoredItemWrite
} from './storage/indexedDbStorage.js'
import {
  COMPACT_SAVE_FORMAT,
  SAVE_EXPORT_FORMAT_STORAGE_KEY,
  decodeSaveObject,
  encodeCompactSave,
  getCompactSaveMetadata,
  isCompactSave
} from './saveFormat.js'
import {
  beginMapMutationTransaction,
  commitMapMutationTransaction
} from './rendering/prepared/mapMutationNotifier.js'

const BUILTIN_SAVE_PREFIX = 'builtin:'
const LAST_GAME_LABEL = 'lastGame'
const LAST_GAME_STORAGE_KEY = `rts_save_${LAST_GAME_LABEL}`
const LAST_GAME_RESUME_FLAG_KEY = 'rts_lastGame_resume_pending'
const AUTO_SAVE_INTERVAL_MS = 60_000
const PAUSE_OBSERVER_INTERVAL_MS = 1000
const SAVE_STORAGE_KEY_PREFIX = 'rts_save_'
const BYTE_TO_MB = 1024 * 1024
const FALLBACK_STORAGE_QUOTA_BYTES = 5 * BYTE_TO_MB

let lastGameAutoSaveInterval = null
let pauseWatchInterval = null
let lastPauseState = Boolean(gameState.gamePaused)
let saveQuotaExceeded = false
let storageEstimateCache = null
let mapFileDropListenersAttached = false

export function resetMapSaveFileDropHandlersForTests() {
  mapFileDropListenersAttached = false
}
let saveGraphicsReady = Promise.resolve()

function deriveDeterministicSessionSeed(state = {}) {
  return [
    state.mapSeed || gameState.mapSeed || '1',
    state.mapTilesX || gameState.mapTilesX || DEFAULT_MAP_TILES_X,
    state.mapTilesY || gameState.mapTilesY || DEFAULT_MAP_TILES_Y,
    state.playerCount || gameState.playerCount || 2,
    Number.isFinite(state.mapOreFieldCount)
      ? state.mapOreFieldCount
      : (Number.isFinite(gameState.mapOreFieldCount) ? gameState.mapOreFieldCount : 8),
    Number.isFinite(state.mapOreTotalValue)
      ? state.mapOreTotalValue
      : (Number.isFinite(gameState.mapOreTotalValue) ? gameState.mapOreTotalValue : 64000)
  ].join(':') + sulfurSessionSeedSuffix({ ...gameState, ...state })
}

function restoreDeterministicRng(savedGameState = {}) {
  const rngState = savedGameState?.rngState
  if (rngState && typeof rngState === 'object') {
    deterministicRNG.setState(rngState)
    return
  }

  initializeSessionRNG(deriveDeterministicSessionSeed(savedGameState), true)
}

function markLastGameResumePending() {
  try {
    setStoredItem(LAST_GAME_RESUME_FLAG_KEY, 'true')
  } catch (err) {
    window.logger.warn('Failed to set auto-resume flag for last game:', err)
  }
}

function clearLastGameResumePending() {
  try {
    removeStoredItem(LAST_GAME_RESUME_FLAG_KEY)
  } catch (err) {
    window.logger.warn('Failed to clear auto-resume flag for last game:', err)
  }
}

let demoCheckpoint = null

function canPersistLastGame() {
  if (demoCheckpoint) return false
  return isGameStorageAvailable() && gameState.gameStarted && !gameState.gameOver
}

function saveLastGameCheckpoint(reason = '') {
  if (!canPersistLastGame()) return

  try {
    void saveGame(LAST_GAME_LABEL)
    if (reason) {
      window.logger(`Auto-saved ${LAST_GAME_LABEL} checkpoint (${reason})`)
    }
  } catch (err) {
    window.logger.warn('Failed to auto-save last game checkpoint:', err)
  }
}

export function persistLastGameCheckpoint(reason = '') {
  saveLastGameCheckpoint(reason)
}

// Live update (src/pwa/liveUpdate.js): keep the running game in the lastGame
// checkpoint, mark it for auto-resume and wait until IndexedDB has it, so the
// reload restores it through maybeResumeLastPausedGame.
export async function prepareForLiveUpdateReload() {
  const saved = canPersistLastGame()
  if (saved) {
    // Propagate serialization/storage errors so an update cannot discard the game.
    await saveGame(LAST_GAME_LABEL)
    markLastGameResumePending()
  }
  await flushGameStorageWrites()
  if (saved && (!await verifyStoredItemPersisted(LAST_GAME_STORAGE_KEY)
    || !await verifyStoredItemPersisted(LAST_GAME_RESUME_FLAG_KEY))) {
    throw new Error('Could not persist the game for the update')
  }
  return saved
}

function startLastGameAutoSaveLoop() {
  if (lastGameAutoSaveInterval !== null) return

  lastGameAutoSaveInterval = setInterval(() => {
    void persistPeriodicCheckpoint()
  }, AUTO_SAVE_INTERVAL_MS)
}

function startPauseWatcher() {
  if (pauseWatchInterval !== null) return

  pauseWatchInterval = setInterval(() => {
    if (demoCheckpoint) return
    const currentlyPaused = Boolean(gameState.gamePaused)

    if (currentlyPaused && !lastPauseState) {
      markLastGameResumePending()
      saveLastGameCheckpoint('pause')
    } else if (!currentlyPaused && lastPauseState) {
      clearLastGameResumePending()
    }

    lastPauseState = currentlyPaused
  }, PAUSE_OBSERVER_INTERVAL_MS)
}

function setupLifecycleSaves() {
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        saveLastGameCheckpoint('hidden')
      }
    })
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => saveLastGameCheckpoint('pagehide'))
  }
}

function syncLoadedMapSettings(widthTiles, heightTiles, mapSeed, oreFieldCount, playerCount, oreTotalValue) {
  const widthInput = document.getElementById('mapWidthTiles')
  if (widthInput) {
    widthInput.value = widthTiles
  }

  const heightInput = document.getElementById('mapHeightTiles')
  if (heightInput) {
    heightInput.value = heightTiles
  }

  const seedInput = document.getElementById('mapSeed')
  if (seedInput && typeof mapSeed === 'string') {
    seedInput.value = mapSeed
  }

  const oreFieldInput = document.getElementById('mapOreFieldCount')
  if (oreFieldInput && Number.isFinite(oreFieldCount)) {
    oreFieldInput.value = Math.max(0, Math.min(24, Math.floor(oreFieldCount)))
  }
  const oreTotalInput = document.getElementById('mapOreTotalValue')
  if (oreTotalInput && Number.isFinite(oreTotalValue)) {
    oreTotalInput.value = Math.max(0, Math.floor(oreTotalValue / 1000) * 1000)
  }

  const playerCountInput = document.getElementById('playerCount')
  if (playerCountInput && Number.isFinite(playerCount)) {
    playerCountInput.value = Math.max(2, Math.min(4, Math.floor(playerCount)))
  }

  try {
    setStoredItem(MAP_WIDTH_TILES_STORAGE_KEY, widthTiles.toString())
  } catch (err) {
    window.logger.warn('Failed to persist loaded map width to IndexedDB:', err)
  }

  try {
    setStoredItem(MAP_HEIGHT_TILES_STORAGE_KEY, heightTiles.toString())
  } catch (err) {
    window.logger.warn('Failed to persist loaded map height to IndexedDB:', err)
  }

  if (typeof mapSeed === 'string') {
    try {
      setStoredItem(MAP_SEED_STORAGE_KEY, mapSeed)
    } catch (err) {
      window.logger.warn('Failed to persist loaded map seed to IndexedDB:', err)
    }
  }

  if (Number.isFinite(oreFieldCount)) {
    try {
      setStoredItem(ORE_FIELD_COUNT_STORAGE_KEY, Math.max(0, Math.min(24, Math.floor(oreFieldCount))).toString())
    } catch (err) {
      window.logger.warn('Failed to persist loaded ore field count to IndexedDB:', err)
    }
  }
  if (Number.isFinite(oreTotalValue)) {
    try {
      setStoredItem(ORE_TOTAL_VALUE_STORAGE_KEY, Math.max(0, Math.floor(oreTotalValue / 1000) * 1000).toString())
    } catch (err) {
      window.logger.warn('Failed to persist loaded ore total value to IndexedDB:', err)
    }
  }

  const sulfurSeedInput = document.getElementById('mapSulfurSeedCount')
  if (sulfurSeedInput) sulfurSeedInput.value = gameState.mapSulfurSeedCount ?? ''
  const sulfurQuantityInput = document.getElementById('mapSulfurDepositQuantity')
  if (sulfurQuantityInput) sulfurQuantityInput.value = gameState.mapSulfurDepositQuantity ?? ''

  if (Number.isFinite(playerCount)) {
    try {
      setStoredItem(PLAYER_COUNT_STORAGE_KEY, Math.max(2, Math.min(4, Math.floor(playerCount))).toString())
    } catch (err) {
      window.logger.warn('Failed to persist loaded player count to IndexedDB:', err)
    }
  }
}

function createDefaultMapTile() {
  return { type: 'land', ore: false, oreDensity: 0, seedCrystal: false, seedCrystalDensity: 0, sulfur: false, sulfurDensity: 0, noBuild: 0, decal: null, decalCounter: 0 }
}

function ensureMapGridMatchesDimensions(grid, width, height) {
  if (!Array.isArray(grid)) {
    return Array.from({ length: height }, () =>
      Array.from({ length: width }, () => createDefaultMapTile())
    )
  }

  grid.length = height
  for (let y = 0; y < height; y++) {
    if (!Array.isArray(grid[y])) {
      grid[y] = []
    }
    const row = grid[y]
    row.length = width
    for (let x = 0; x < width; x++) {
      if (!row[x] || typeof row[x] !== 'object') {
        row[x] = createDefaultMapTile()
        continue
      }

      const tile = row[x]
      if (typeof tile.type !== 'string') {
        tile.type = 'land'
      }
      if (typeof tile.ore !== 'boolean') {
        tile.ore = false
      }
      if (typeof tile.seedCrystal !== 'boolean') {
        tile.seedCrystal = false
      }
      if (!Number.isFinite(tile.oreDensity)) {
        tile.oreDensity = tile.ore ? 1 : 0
      }
      if (!Number.isFinite(tile.seedCrystalDensity)) {
        tile.seedCrystalDensity = tile.seedCrystal ? Math.max(1, tile.oreDensity || 1) : 0
      }
      if (typeof tile.sulfur !== 'boolean') tile.sulfur = false
      if (!Number.isFinite(tile.sulfurDensity)) tile.sulfurDensity = tile.sulfur ? 1 : 0
      if (!Number.isFinite(tile.noBuild)) {
        tile.noBuild = 0
      }
      if (!tile.decal || typeof tile.decal !== 'object' || typeof tile.decal.tag !== 'string') {
        tile.decal = null
      }
      if (!Number.isFinite(tile.decalCounter)) {
        tile.decalCounter = 0
      }
    }
  }

  return grid
}

function copyBiomeBlend(blend) {
  if (!blend || typeof blend.biome !== 'string') return undefined
  const weights = values => Array.isArray(values) && values.length === 4
    ? values.map(value => Math.max(0, Math.min(1, Number(value) || 0))) : undefined
  const copy = {
    biome: blend.biome,
    alpha: Number(blend.alpha) || 0,
    angle: Number(blend.angle) || 0,
    featherPixels: Number.isFinite(blend.featherPixels) ? Math.max(0, blend.featherPixels) : undefined,
    cornerWeights: weights(blend.cornerWeights)
  }
  if (Array.isArray(blend.layers)) {
    const layers = blend.layers.slice(0, 4).filter(layer => BIOMES.includes(layer?.biome) &&
      weights(layer.cornerWeights) && weights(layer.underlayWeights)).map(layer => ({
      biome: layer.biome,
      alpha: 0.5,
      cornerWeights: weights(layer.cornerWeights),
      underlayWeights: weights(layer.underlayWeights)
    }))
    if (layers.length > 1) {
      copy.layers = layers
      copy.layersKey = biomeLayersSignature(layers)
    }
  }
  return copy
}

function createSerializableMapTile(tile = {}) {
  return {
    cityBuilding: tile.cityBuilding ? { ...tile.cityBuilding } : undefined,
    cityStreet: tile.cityStreet ? true : undefined,
    landLevel: tile.landLevel || undefined,
    cliffLevel: tile.cliffLevel || undefined,
    cliffApproach: tile.cliffApproach || undefined,
    burnedFuel: tile.burnedFuel ? true : undefined,
    type: typeof tile.type === 'string' ? tile.type : 'land',
    ore: Boolean(tile.ore),
    oreDensity: Number.isFinite(tile.oreDensity) ? Math.max(0, Math.min(5, Math.floor(tile.oreDensity))) : undefined,
    sulfur: Boolean(tile.sulfur) || undefined,
    sulfurDensity: tile.sulfur && Number.isFinite(tile.sulfurDensity)
      ? Math.max(0, Math.min(5, Math.floor(tile.sulfurDensity)))
      : undefined,
    seedCrystal: Boolean(tile.seedCrystal),
    seedCrystalDensity: Number.isFinite(tile.seedCrystalDensity) ? Math.max(0, Math.min(5, Math.floor(tile.seedCrystalDensity))) : undefined,
    decal: tile.decal && typeof tile.decal === 'object'
      ? {
        tag: typeof tile.decal.tag === 'string' ? tile.decal.tag : null,
        variantSeed: Number.isFinite(tile.decal.variantSeed) ? tile.decal.variantSeed : 0,
        groupWidth: Number.isFinite(tile.decal.groupWidth) ? Math.max(1, Math.floor(tile.decal.groupWidth)) : 1,
        groupHeight: Number.isFinite(tile.decal.groupHeight) ? Math.max(1, Math.floor(tile.decal.groupHeight)) : 1,
        groupOriginX: Number.isFinite(tile.decal.groupOriginX) ? Math.floor(tile.decal.groupOriginX) : undefined,
        groupOriginY: Number.isFinite(tile.decal.groupOriginY) ? Math.floor(tile.decal.groupOriginY) : undefined
      }
      : undefined,
    decalCounter: Number.isFinite(tile.decalCounter) && tile.decalCounter > 0 ? tile.decalCounter : undefined,
    walkable: typeof tile.walkable === 'boolean' ? tile.walkable : undefined,
    passable: typeof tile.passable === 'boolean' ? tile.passable : undefined,
    biome: typeof tile.biome === 'string' ? tile.biome : undefined,
    shorelineBiome: typeof tile.shorelineBiome === 'string' ? tile.shorelineBiome : undefined,
    biomeRegion: Number.isFinite(tile.biomeRegion) ? tile.biomeRegion : undefined,
    biomeBlend: copyBiomeBlend(tile.biomeBlend)
  }
}

function createMapTileStateSnapshot(grid = []) {
  if (!Array.isArray(grid)) {
    return []
  }

  return grid.map(row => Array.isArray(row)
    ? row.map(tile => createSerializableMapTile(tile))
    : [])
}

function getSavedMapDimensions(loaded = {}) {
  const fallbackWidth = Array.isArray(loaded?.mapTileState?.[0])
    ? loaded.mapTileState[0].length
    : (Array.isArray(loaded?.mapGridTypes?.[0]) ? loaded.mapGridTypes[0].length : DEFAULT_MAP_TILES_X)
  const fallbackHeight = Array.isArray(loaded?.mapTileState)
    ? loaded.mapTileState.length
    : (Array.isArray(loaded?.mapGridTypes) ? loaded.mapGridTypes.length : DEFAULT_MAP_TILES_Y)

  return {
    width: Number.isFinite(loaded?.gameState?.mapTilesX) ? loaded.gameState.mapTilesX : fallbackWidth,
    height: Number.isFinite(loaded?.gameState?.mapTilesY) ? loaded.gameState.mapTilesY : fallbackHeight
  }
}

function restoreStaticMapTiles(loaded, targetMapGrid) {
  if (Array.isArray(loaded?.mapTileState) && loaded.mapTileState.length > 0) {
    for (let y = 0; y < targetMapGrid.length; y++) {
      for (let x = 0; x < targetMapGrid[y].length; x++) {
        const savedTile = loaded.mapTileState[y]?.[x]
        const targetTile = targetMapGrid[y][x]
        targetTile.type = typeof savedTile?.type === 'string' ? savedTile.type : 'land'
        if (Number.isInteger(savedTile?.landLevel) && Math.abs(savedTile.landLevel) <= 10) targetTile.landLevel = savedTile.landLevel
        else delete targetTile.landLevel
        if ([0.5, 1, 1.5, 2, 2.5, 3].includes(savedTile?.cliffLevel)) targetTile.cliffLevel = savedTile.cliffLevel
        else delete targetTile.cliffLevel
        if (savedTile?.cliffApproach) targetTile.cliffApproach = true
        else delete targetTile.cliffApproach
        targetTile.ore = Boolean(savedTile?.ore)
        targetTile.oreDensity = Number.isFinite(savedTile?.oreDensity) ? Math.max(0, Math.min(5, Math.floor(savedTile.oreDensity))) : (targetTile.ore ? 1 : 0)
        targetTile.seedCrystal = Boolean(savedTile?.seedCrystal)
        targetTile.seedCrystalDensity = Number.isFinite(savedTile?.seedCrystalDensity)
          ? Math.max(0, Math.min(5, Math.floor(savedTile.seedCrystalDensity)))
          : (targetTile.seedCrystal ? Math.max(1, targetTile.oreDensity || 1) : 0)
        targetTile.sulfur = Boolean(savedTile?.sulfur)
        targetTile.sulfurDensity = Number.isFinite(savedTile?.sulfurDensity) ? Math.max(0, Math.min(5, Math.floor(savedTile.sulfurDensity))) : (targetTile.sulfur ? 1 : 0)
        targetTile.cityBuilding = savedTile?.cityBuilding ? { ...savedTile.cityBuilding } : undefined
        if (savedTile?.burnedFuel) targetTile.burnedFuel = true
        else delete targetTile.burnedFuel
        if (savedTile?.cityStreet) targetTile.cityStreet = true
        else delete targetTile.cityStreet
        targetTile.decal = savedTile?.decal && typeof savedTile.decal.tag === 'string'
          ? {
            tag: savedTile.decal.tag,
            variantSeed: Number.isFinite(savedTile.decal.variantSeed) ? savedTile.decal.variantSeed : 0,
            groupWidth: Number.isFinite(savedTile.decal.groupWidth) ? Math.max(1, Math.floor(savedTile.decal.groupWidth)) : 1,
            groupHeight: Number.isFinite(savedTile.decal.groupHeight) ? Math.max(1, Math.floor(savedTile.decal.groupHeight)) : 1,
            groupOriginX: Number.isFinite(savedTile.decal.groupOriginX) ? Math.floor(savedTile.decal.groupOriginX) : x,
            groupOriginY: Number.isFinite(savedTile.decal.groupOriginY) ? Math.floor(savedTile.decal.groupOriginY) : y
          }
          : null
        targetTile.decalCounter = Number.isFinite(savedTile?.decalCounter) ? savedTile.decalCounter : 0
        targetTile.biome = typeof savedTile?.biome === 'string' ? savedTile.biome : (targetTile.biome || 'grass')
        targetTile.shorelineBiome = typeof savedTile?.shorelineBiome === 'string' ? savedTile.shorelineBiome : undefined
        targetTile.biomeRegion = Number.isFinite(savedTile?.biomeRegion) ? savedTile.biomeRegion : undefined
        targetTile.biomeBlend = copyBiomeBlend(savedTile?.biomeBlend)

        if (typeof savedTile?.walkable === 'boolean') {
          targetTile.walkable = savedTile.walkable
        } else {
          delete targetTile.walkable
        }

        if (typeof savedTile?.passable === 'boolean') {
          targetTile.passable = savedTile.passable
        } else {
          delete targetTile.passable
        }
      }
    }
    upgradeBiomeTransitions(targetMapGrid)
    return
  }

  for (let y = 0; y < targetMapGrid.length; y++) {
    for (let x = 0; x < targetMapGrid[y].length; x++) {
      const tile = targetMapGrid[y][x]
      tile.ore = false
      tile.oreDensity = 0
      tile.seedCrystal = false
      tile.seedCrystalDensity = 0
      tile.decal = null
      tile.decalCounter = 0
      delete tile.walkable
      delete tile.passable

      delete tile.landLevel
      if (loaded?.mapGridTypes) {
        delete tile.cliffLevel
        delete tile.cliffApproach
      }
      if (loaded?.mapGridTypes?.[y]?.[x] && loaded.mapGridTypes[y][x] !== 'building') {
        tile.type = loaded.mapGridTypes[y][x]
      } else if (typeof tile.type !== 'string') {
        tile.type = 'land'
      }
    }
  }

  if (Array.isArray(loaded?.orePositions)) {
    loaded.orePositions.forEach(pos => {
      if (targetMapGrid[pos?.y]?.[pos?.x]) {
        targetMapGrid[pos.y][pos.x].ore = true
        targetMapGrid[pos.y][pos.x].oreDensity = 1
      }
    })
  }
}

// === Save/Load Game Logic ===
export function getSaveGames() {
  const saves = builtinMissions.map(mission => {
    const text = localizeMission(mission)
    return {
      key: `${BUILTIN_SAVE_PREFIX}${mission.id}`,
      label: text.label,
      time: mission.time,
      builtin: true,
      description: text.description,
      sizeBytes: mission.fileSizeBytes ?? computeStoredStringSize(JSON.stringify(mission))
    }
  })

  for (const [key, rawSave] of getStoredEntries(SAVE_STORAGE_KEY_PREFIX)) {
    try {
      const save = isCompactSave(rawSave) ? getCompactSaveMetadata(rawSave) : JSON.parse(rawSave)
      const storedSizeBytes = getStoredItemSize(key)
      saves.push({
        key,
        label: save?.label || '(no label)',
        time: save?.time || 0,
        builtin: false,
        description: null,
        sizeBytes: storedSizeBytes
      })
    } catch (err) {
      window.logger.warn('Error processing saved game:', err)
    }
  }

  saves.sort((a, b) => {
    if (a.builtin && !b.builtin) return -1
    if (!a.builtin && b.builtin) return 1
    return (b.time || 0) - (a.time || 0)
  })

  return saves
}

function computeStoredStringSize(value) {
  if (typeof value !== 'string') return 0
  return new Blob([value]).size
}

function serializeUnitCommand(command) {
  if (!command || typeof command !== 'object') return command
  const serialized = { ...command }
  if (command.target && typeof command.target === 'object') {
    serialized.targetId = command.target.id || null
    serialized.targetType = command.target.type || null
    delete serialized.target
  }
  if (Array.isArray(command.targets)) {
    serialized.targetIds = command.targets.map(target => target?.id).filter(Boolean)
    delete serialized.targets
  }
  return serialized
}

async function getStorageEstimate() {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return {
      usage: 0,
      quota: FALLBACK_STORAGE_QUOTA_BYTES
    }
  }

  try {
    const estimate = await navigator.storage.estimate()
    return {
      usage: Number.isFinite(estimate?.usage) ? estimate.usage : 0,
      quota: Number.isFinite(estimate?.quota) && estimate.quota > 0
        ? estimate.quota
        : FALLBACK_STORAGE_QUOTA_BYTES
    }
  } catch (err) {
    window.logger.warn('Failed to read browser storage estimate:', err)
    return {
      usage: 0,
      quota: FALLBACK_STORAGE_QUOTA_BYTES
    }
  }
}

async function refreshStorageEstimateCache() {
  storageEstimateCache = await getStorageEstimate()
  return storageEstimateCache
}

function buildSaveObject(label, { includeMap = true, includeStaticConfiguration = true, serialize = true } = {}) {
  const normalizedLabel = label || 'Unnamed'
  const simulationNow = getSimulationTime(gameState)
  // Gather AI player money (budget) from all AI factories
  const aiFactoryBudgets = {}
  factories.forEach(factory => {
    if (factory.owner !== gameState.humanPlayer && factory.budget !== undefined) {
      aiFactoryBudgets[factory.owner || factory.id] = factory.budget
    }
  })

  // Gather all units (human player and AI players)
  const allUnits = units.map(u => {
    const serialized = {
      ...(u.ordinaryWorkshopService || (u.type === RESCUE_HELICOPTER && u.rescueSupport?.facilityId) ? {
        ordinaryWorkshopService: u.ordinaryWorkshopService ? { ...u.ordinaryWorkshopService } : undefined,
        workshopRepairCost: u.workshopRepairCost,
        workshopRepairPaid: u.workshopRepairPaid,
        workshopStartHealth: u.workshopStartHealth,
        ordinaryWorkshopMotionLocked: u.ordinaryWorkshopMotionLocked === true,
        repairingAtWorkshop: u.repairingAtWorkshop === true
      } : {}),
      aircraftDelivery: u.aircraftDelivery ? { ...u.aircraftDelivery } : null,
      factoryExit: u.factoryExit ? { ...u.factoryExit } : null,
      type: u.type,
      owner: u.owner,
      productionCompletedAt: u.productionCompletedAt ?? null,
      unitCreatedAt: u.unitCreatedAt ?? null,
      x: u.x,
      y: u.y,
      tileX: u.tileX,
      tileY: u.tileY,
      health: u.health,
      maxHealth: u.maxHealth,
      contactPenaltyUntil: readContactPenaltyUntil(u),
      id: u.id,
      gas: u.gas,
      maxGas: u.maxGas,
      ...readOilLeakState(u),
      ...serializeLocalNavalFireState(u, gameState),
      ...readFlareCarpetState(u),
      water: u.water, maxWater: u.maxWater, fireHomeId: u.fireHomeId, fireRepathAt: u.fireRepathAt,
      supplyGas: u.supplyGas,
      maxSupplyGas: u.maxSupplyGas,
      supplyCrew: u.supplyCrew,
      maxSupplyCrew: u.maxSupplyCrew,
      supplyFuel: u.supplyFuel,
      maxSupplyFuel: u.maxSupplyFuel,
      supplyAmmo: u.supplyAmmo,
      maxSupplyAmmo: u.maxSupplyAmmo,
      supplyRepairTools: u.supplyRepairTools,
      maxSupplyRepairTools: u.maxSupplyRepairTools,
      gasRefillTimer: u.gasRefillTimer,
      refueling: u.refueling,
      outOfGasPlayed: u.outOfGasPlayed,
      // Ammunition system properties
      ammunition: u.ammunition,
      maxAmmunition: u.maxAmmunition,
      ammoCargo: u.ammoCargo,
      maxAmmoCargo: u.maxAmmoCargo,
      ammoCargoByType: u.ammoCargoByType || undefined,
      typedAmmo: u.typedAmmo || undefined,
      sulfurCarriedTnt: u.sulfurCarriedTnt,
      rocketAmmo: u.rocketAmmo,
      maxRocketAmmo: u.maxRocketAmmo,
      apacheAmmoEmpty: u.apacheAmmoEmpty,
      canFire: u.canFire,
      // Harvester-specific properties
      oreCarried: u.oreCarried,
      assignedRefinery: u.assignedRefinery,
      oreField: u.oreField,
      pendingHarvesterAction: u.pendingHarvesterAction || null,
      pendingHarvesterActionAt: Number.isFinite(u.pendingHarvesterActionAt) ? u.pendingHarvesterActionAt : null,
      path: u.path || [],
      utilityQueue: snapshotServiceQueue(u, true),
      medics: u.medics, maxMedics: u.maxMedics,
      ...(u.type === RESCUE_HELICOPTER ? { rescueSupport: readRescueSupportState(u), moveTarget: u.moveTarget, flightState: u.flightState, altitude: u.altitude, groundedOccupancyApplied: u.groundedOccupancyApplied } : {}),
      ...(isQuadcopterType(u.type) ? { moveTarget: u.moveTarget, scoutSupplyOrder: u.scoutSupplyOrder, quadcopterStrikeOrder: u.quadcopterStrikeOrder,
        quadcopterBattery: u.quadcopterBattery, quadcopterLandingMs: u.quadcopterLandingMs,
        quadcopterManualWait: u.quadcopterManualWait === true,
        quadcopterWaitAttack: u.quadcopterWaitAttack ? { ...u.quadcopterWaitAttack } : null,
        quadcopterRechargeOrder: u.quadcopterRechargeOrder, quadcopterCharging: u.quadcopterCharging,
        quadcopterLastGround: u.quadcopterLastGround, quadcopterDiversion: u.quadcopterDiversion, quadcopterShoreSearchDone: u.quadcopterShoreSearchDone, flightState: u.flightState, altitude: u.altitude } : {}),
      commandQueue: Array.isArray(u.commandQueue) ? u.commandQueue.map(serializeUnitCommand) : [],
      currentCommand: serializeUnitCommand(u.currentCommand),
      combatStance: u.combatStance || null,
      stanceTargetId: u.stanceTargetId || null,
      patrol: u.patrol ? globalThis.structuredClone(u.patrol) : null,
      formationActive: Boolean(u.formationActive),
      formationOffset: u.formationOffset ? { ...u.formationOffset } : null,
      // Save target as ID only to avoid circular references
      targetId: u.target?.id || null,
      guardTargetIds: u.guardTargets?.map(target => target.id) || (u.guardTarget ? [u.guardTarget.id] : []),
      guardOrderMode: u.guardOrderMode || null,
      targetType: u.target ? (u.target.type || 'unknown') : null,
      attackTargetId: u.attackTarget?.id || null,
      groupNumber: u.groupNumber,
      // Experience/Leveling system properties
      level: u.level || 0,
      experience: u.experience || 0,
      baseCost: u.baseCost,
      rangeMultiplier: u.rangeMultiplier,
      fireRateMultiplier: u.fireRateMultiplier,
      armor: u.armor,
      weight: u.weight,
      ...(u.c5Drop ? { c5Drop: globalThis.structuredClone(u.c5Drop), altitude: u.altitude } : {}),
      ...(u.c5Boarding ? { c5Boarding: globalThis.structuredClone(u.c5Boarding) } : {}),
      selfRepair: u.selfRepair,
      damageValue: u.damageValue,
      totalRepairPaid: u.totalRepairPaid,
      isRestoredFromWreck: u.isRestoredFromWreck,
      ...readCrewlessRetrofitState(u),
      crew: u.crew && typeof u.crew === 'object' ? { ...u.crew } : undefined,
      direction: u.direction,
      rotation: u.rotation
    }

    if (u.type === 'mineLayer') {
      serialized.mineCapacity = u.mineCapacity
      serialized.remainingMines = u.remainingMines
      serialized.deployTargetX = Number.isFinite(u.deployTargetX) ? u.deployTargetX : null
      serialized.deployTargetY = Number.isFinite(u.deployTargetY) ? u.deployTargetY : null
      serialized.mineDeployRemaining = u.deployingMine && typeof u.deployStartTime === 'number'
        ? Math.max(0, MINE_DEPLOY_STOP_TIME - (simulationNow - u.deployStartTime))
        : 0
    }

    if (u.type === 'mineSweeper') {
      serialized.sweeping = Boolean(u.sweeping)
    }

    if (u.type === 'hovercraft' || u.type === 'vehicleFerry' || u.type === 'c5Galaxy') {
      serialized.transportCapacity = u.transportCapacity
      serialized.embarkedUnitIds = [...(u.embarkedUnitIds || [])]
      serialized.pendingLoadUnitId = u.pendingLoadUnitId || null
      serialized.pendingLoadUnitIds = [...(u.pendingLoadUnitIds || [])]
      serialized.embarkedUnitTypes = [...(u.embarkedUnitTypes || [])]
      serialized.pendingUnloadTile = u.pendingUnloadTile || null
      serialized.transportOperation = u.transportOperation ? { ...u.transportOperation } : null
      if (u.type === 'c5Galaxy') {
        serialized.dropQueueState = u.dropQueueState ? globalThis.structuredClone(u.dropQueueState) : null
        serialized.c5Mission = u.c5Mission ? globalThis.structuredClone(u.c5Mission) : null
        serialized.cargoWeight = u.cargoWeight
        serialized.c5GroundOccupancy = u.c5GroundOccupancy
      }
    }

    if (u.type === 'aircraftCarrier') {
      serialized.deckSlotCapacity = u.deckSlotCapacity
      serialized.carrierAircraftIds = [...(u.carrierAircraftIds || [])]
      serialized.carrierFuel = u.carrierFuel
      serialized.maxCarrierFuel = u.maxCarrierFuel
      serialized.carrierAmmo = u.carrierAmmo
      serialized.maxCarrierAmmo = u.maxCarrierAmmo
      serialized.carrierStrikeTargetIds = [...(u.carrierStrikeTargetIds || [])]
    }

    if (u.type === 'f22Raptor' || u.type === 'f35' || u.type === 'apache' || u.type === 'c5Galaxy') {
      serialized.carrierId = u.carrierId || null
      serialized.carrierDeckSlotIndex = Number.isInteger(u.carrierDeckSlotIndex) ? u.carrierDeckSlotIndex : null
      serialized.carrierOperation = u.carrierOperation ? { ...u.carrierOperation } : null
      serialized.homeCarrierId = u.homeCarrierId || null
      serialized.homeAirstripId = u.homeAirstripId || null
      serialized.carrierStrikeActive = Boolean(u.carrierStrikeActive)
      serialized.carrierStrikeNeedsFullService = Boolean(u.carrierStrikeNeedsFullService)
      serialized.pendingCarrierStrikeTargetId = u.pendingCarrierStrikeTargetId || null
      serialized.carrierResumeAttack = Boolean(u.carrierResumeAttack)
      serialized.carrierResumeAttackTargetId = u.carrierResumeAttackTargetId || null
      serialized.carrierResumeNeedsService = Boolean(u.carrierResumeNeedsService)
      serialized.carrierRecallRequested = Boolean(u.carrierRecallRequested)
      serialized.airGuardInterceptId = u.airGuardInterceptId || null
    }

    if (u.type === 'navalMineLayer') {
      serialized.waterMineCapacity = u.waterMineCapacity
      serialized.remainingWaterMines = u.remainingWaterMines
      serialized.waterMineSweepMode = Boolean(u.waterMineSweepMode)
      serialized.pendingWaterMineTile = u.pendingWaterMineTile ? { ...u.pendingWaterMineTile } : null
    }

    if (u.type === 'battleship') {
      serialized.selectedTurret = u.selectedTurret || null
      serialized.turretDamageOrder = [...(u.turretDamageOrder || [])]
      serialized.lastHullTargetId = u.lastHullTargetId || null
      serialized.broadsideStartedAt = Number.isFinite(u.broadsideStartedAt) ? u.broadsideStartedAt : null
      serialized.broadsideReloadUntil = Number.isFinite(u.broadsideReloadUntil) ? u.broadsideReloadUntil : 0
      serialized.batteries = Object.fromEntries(Object.entries(u.batteries || {}).map(([name, turret]) => [
        name,
        {
          ...turret,
          barrelRecoilStartTimes: [...(turret.barrelRecoilStartTimes || [])],
          muzzleFlashStartTimes: [...(turret.muzzleFlashStartTimes || [])]
        }
      ]))
    }

    if (u.type === 'submarine') {
      serialized.depthState = u.depthState
      serialized.depthTransitionProgress = u.depthTransitionProgress
      serialized.depthTransitionStartedAt = u.depthTransitionStartedAt
      serialized.detectedByOwners = { ...(u.detectedByOwners || {}) }
      serialized.lastTorpedoTime = u.lastTorpedoTime
    }

    if (u.quadRecoveryCarrierId) serialized.quadRecoveryCarrierId = u.quadRecoveryCarrierId
    if (u.quadRecoveryOrder) {
      serialized.quadRecoveryOrder = { ...u.quadRecoveryOrder }
      serialized.moveTarget = u.moveTarget
    }
    if (u.quadRecoveryCargo?.length) serialized.quadRecoveryCargo = [...u.quadRecoveryCargo]
    if (u.coverAssociation) serialized.coverAssociation = { ...u.coverAssociation }
    if (u.coverOrder) serialized.coverOrder = { ...u.coverOrder }
    if (u.coverCompromised) serialized.coverCompromised = true
    if (u.embarkedOnId) serialized.embarkedOnId = u.embarkedOnId
    if (u.transportTransfer) serialized.transportTransfer = { ...u.transportTransfer }

    if (u.type === 'f22Raptor' || u.type === 'f35' || u.type === 'apache' || u.type === 'c5Galaxy') {
      serialized.f22State = u.f22State
      serialized.airstripId = u.airstripId
      serialized.airstripParkingSlotIndex = u.airstripParkingSlotIndex
      serialized.flightState = u.flightState
      serialized.altitude = u.altitude
      serialized.landedHelipadId = u.landedHelipadId
      serialized.helipadTargetId = u.helipadTargetId
      serialized.f22PendingTakeoff = u.f22PendingTakeoff
      serialized.groundedOccupancyApplied = u.groundedOccupancyApplied
      serialized.groundLandingRequested = u.groundLandingRequested
      serialized.groundLandingTarget = u.groundLandingTarget
      serialized.landedOnGround = u.landedOnGround
      serialized.flightPlan = u.flightPlan ? { ...u.flightPlan } : null
      serialized.manualFlightState = u.manualFlightState
      serialized.autoHoldAltitude = u.autoHoldAltitude
      serialized.helipadLandingRequested = u.helipadLandingRequested
      serialized.autoHelipadReturnActive = u.autoHelipadReturnActive
      serialized.autoHelipadReturnTargetId = u.autoHelipadReturnTargetId
      serialized.autoHelipadReturnAttackTargetId = u.autoHelipadReturnAttackTargetId
      serialized.autoHelipadReturnAttackTargetType = u.autoHelipadReturnAttackTargetType
      serialized.autoReturnToHelipadOnTargetLoss = u.autoReturnToHelipadOnTargetLoss
    }

    return serialized
  })

  const allWrecks = Array.isArray(gameState.unitWrecks)
    ? gameState.unitWrecks.map(wreck => ({
      id: wreck.id,
      sourceUnitId: wreck.sourceUnitId,
      unitType: wreck.unitType,
      owner: wreck.owner,
      x: wreck.x,
      y: wreck.y,
      tileX: wreck.tileX,
      tileY: wreck.tileY,
      direction: wreck.direction,
      turretDirection: wreck.turretDirection,
      createdAt: wreck.createdAt,
      cost: wreck.cost,
      buildDuration: wreck.buildDuration,
      assignedTankId: wreck.assignedTankId,
      towedBy: wreck.towedBy,
      ordinaryWorkshopLift: wreck.ordinaryWorkshopLift === true,
      isBeingRecycled: wreck.isBeingRecycled,
      recycleStartedAt: wreck.recycleStartedAt,
      recycleDuration: wreck.recycleDuration,
      noiseSeed: wreck.noiseSeed,
      spriteCacheKey: wreck.spriteCacheKey,
      maxHealth: wreck.maxHealth,
      contactPenaltyUntil: readContactPenaltyUntil(wreck),
      health: wreck.health,
      occupancyTileX: wreck.occupancyTileX,
      occupancyTileY: wreck.occupancyTileY
    }))
    : []

  const allBuildings = gameState.buildings.map(b => ({
    type: b.type,
    power: b.type === 'constructionYard' ? undefined : restoredBuildingGridPower(b),
    powerDisconnected: b.powerDisconnected,
    owner: b.owner,
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    health: b.health,
    maxHealth: b.maxHealth,
    wallPedestal: hasWallPedestal(b) || undefined,
    gateLowered: b.gateLowered,
    gateLastUpdate: b.gateLastUpdate,
    id: b.id,
    constructionFinished: b.constructionFinished !== false,
    simulationConstructionStartedAt: b.constructionFinished === false ? b.simulationConstructionStartedAt : undefined,
    rallyPoint: b.rallyPoint,
    fuel: typeof b.fuel === 'number' ? b.fuel : undefined,
    maxFuel: typeof b.maxFuel === 'number' ? b.maxFuel : undefined,
    fuelReloadTime: typeof b.fuelReloadTime === 'number' ? b.fuelReloadTime : undefined,
    ammo: typeof b.ammo === 'number' ? b.ammo : undefined,
    sulfurTnt: typeof b.sulfurTnt === 'number' ? b.sulfurTnt : undefined,
    siloCapacityTnt: typeof b.siloCapacityTnt === 'number' ? b.siloCapacityTnt : undefined,
    ammoStore: b.ammoStore || undefined,
    maxAmmo: typeof b.maxAmmo === 'number' ? b.maxAmmo : undefined,
    ammoReloadTime: typeof b.ammoReloadTime === 'number' ? b.ammoReloadTime : undefined,
    needsAmmo: typeof b.needsAmmo === 'boolean' ? b.needsAmmo : undefined,
    landedUnitId: b.landedUnitId,
    ...(b.type === 'vehicleWorkshop' ? {
      restorationQueue: b.restorationQueue?.filter(r => r.ordinaryLift).map(r => ({ ...r })),
      currentRestoration: b.currentRestoration?.ordinaryLift ? { ...b.currentRestoration } : undefined
    } : {}),
    ...(b.type === 'airstrip' ? {
      f22OccupiedSlotUnitIds: b.f22OccupiedSlotUnitIds?.slice(),
      f22ReservedSlotUnitIds: b.f22ReservedSlotUnitIds?.slice(),
      f22RunwayOperation: b.f22RunwayOperation ? { ...b.f22RunwayOperation } : null,
      f22RunwayTakeoffQueue: b.f22RunwayTakeoffQueue?.slice(),
      f22RunwayLandingQueue: b.f22RunwayLandingQueue?.slice()
    } : {}),
    damageValue: b.damageValue,
    level: b.level || 0,
    experience: b.experience || 0,
    baseCost: b.baseCost,
    rangeMultiplier: b.rangeMultiplier,
    fireRateMultiplier: b.fireRateMultiplier,
    armor: b.armor,
    selfRepair: b.selfRepair,
    lastRepairTime: b.lastRepairTime
  }))

  const factoryRallyPoints = factories.map(f => ({
    id: f.id,
    rallyPoint: f.rallyPoint
  }))

  const orePositions = []
  if (includeMap) for (let y = 0; y < mapGrid.length; y++) for (let x = 0; x < mapGrid[y].length; x++) {
    if (mapGrid[y][x].ore) orePositions.push({ x, y })
  }
  const mapGridTypes = includeMap ? mapGrid.map(row => row.map(tile => tile.type)) : undefined
  const mapTileState = includeMap ? createMapTileStateSnapshot(mapGrid) : undefined

  const saveData = {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    perks: exportPerkState(),
    automationSession: exportAutomationSession([...units, ...gameState.buildings, ...factories]),
    gameState: {
      money: gameState.money,
      gameTime: gameState.gameTime,
      diplomacy: gameState.diplomacy ? globalThis.structuredClone(gameState.diplomacy) : null,
      frameCount: gameState.frameCount,
      simulationTime: gameState.simulationTime,
      simulationAccumulator: gameState.simulationAccumulator,
      simulationStepMs: gameState.simulationStepMs,
      rngState: getRNGState(),
      wins: gameState.wins,
      losses: gameState.losses,
      gameStarted: gameState.gameStarted,
      gamePaused: gameState.gamePaused,
      gameOver: gameState.gameOver,
      gameOverMessage: gameState.gameOverMessage,
      gameResult: gameState.gameResult,
      playerUnitsDestroyed: gameState.playerUnitsDestroyed,
      enemyUnitsDestroyed: gameState.enemyUnitsDestroyed,
      playerBuildingsDestroyed: gameState.playerBuildingsDestroyed,
      enemyBuildingsDestroyed: gameState.enemyBuildingsDestroyed,
      totalMoneyEarned: gameState.totalMoneyEarned,
      scopedProductionLedger: serializeScopedProductionLedger(gameState),
      // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
      // civilian orbital owned counts persist only for the owning local human.
      civilianOrbitalHoldings: serializeCivilianOrbitalHoldings(gameState),
      orbitalPurchaseRuntime: serializeOrbitalPurchaseRuntime(gameState),
      scrollOffset: gameState.scrollOffset,
      mapTilesX: gameState.mapTilesX,
      mapTilesY: gameState.mapTilesY,
      mapSeed: gameState.mapSeed,
      mapLandFlattening: flattening(gameState.mapLandFlattening),
      mapLandMaxLevel: landLevelBound(gameState.mapLandMaxLevel),
      mapLandDeepLevel: landLevelBound(gameState.mapLandDeepLevel),
      mapRiver: !!gameState.mapRiver,
      mapTopologyFingerprint: gameState.mapTopologyFingerprint,
      ...(includeStaticConfiguration ? getCheckpointConfiguration() : {}),
      ...normalizeDecorationSettings(gameState),
      mapOreFieldCount: gameState.mapOreFieldCount,
      mapOreTotalValue: gameState.mapOreTotalValue,
      mapSulfurSeedCount: gameState.mapSulfurSeedCount ?? null,
      mapSulfurDepositQuantity: gameState.mapSulfurDepositQuantity ?? null,
      lastOreUpdate: Number.isFinite(gameState.lastOreUpdate) ? gameState.lastOreUpdate : 0,
      ammoEconomy: serializeAmmoEconomy(gameState.ammoEconomy),
      speedMultiplier: gameState.speedMultiplier,
      useIntegratedSpriteSheetMode: Boolean(gameState.useIntegratedSpriteSheetMode),
      activeSpriteSheetSelections: gameState.activeSpriteSheetSelections,
      activeSpriteSheetPath: gameState.activeSpriteSheetPath || null,
      activeSpriteSheetBiomeTag: gameState.activeSpriteSheetBiomeTag || 'grass',
      mapBiomeRegionCount: gameState.mapBiomeRegionCount,
      mapBiomeDistribution: gameState.mapBiomeDistribution,
      mapBiomeWeights: { ...gameState.mapBiomeWeights },
      mapShorelineWidth: gameState.mapShorelineWidth,
      mapBiomeTransitionPixels: gameState.mapBiomeTransitionPixels,
      mapSnowOnPlateaus: gameState.mapSnowOnPlateaus,
      powerSupply: gameState.powerSupply,
      playerBuildHistory: gameState.playerBuildHistory,
      currentSessionId: gameState.currentSessionId,
      enemyLastBuildingTime: gameState.enemyLastBuildingTime,
      radarActive: gameState.radarActive,
      gridVisible: gameState.gridVisible,
      occupancyVisible: gameState.occupancyVisible,
      fpsVisible: gameState.fpsVisible,
      benchmarkActive: Boolean(gameState.benchmarkActive),
      useTankImages: gameState.useTankImages,
      entityImageOpacityLevel: gameState.entityImageOpacityLevel,
      useTurretImages: gameState.useTurretImages,
      nextVehicleFactoryIndex: gameState.nextVehicleFactoryIndex,
      refineryStatus: gameState.refineryStatus,
      playerCount: gameState.playerCount,
      humanPlayer: gameState.humanPlayer,
      availableUnitTypes: Array.from(gameState.availableUnitTypes || []),
      availableBuildingTypes: Array.from(gameState.availableBuildingTypes || []),
      newUnitTypes: Array.from(gameState.newUnitTypes || []),
      newBuildingTypes: Array.from(gameState.newBuildingTypes || []),
      defeatedPlayers: gameState.defeatedPlayers instanceof Set
        ? Array.from(gameState.defeatedPlayers)
        : (Array.isArray(gameState.defeatedPlayers) ? gameState.defeatedPlayers : []),
      selectedWreckId: gameState.selectedWreckId || null,
      buildingPlacementMode: Boolean(gameState.buildingPlacementMode),
      currentBuildingType: gameState.currentBuildingType || null,
      blueprints: Array.isArray(gameState.blueprints)
        ? gameState.blueprints.map(serializeOrdinaryBlueprint).filter(Boolean)
        : [],
      mines: Array.isArray(gameState.mines)
        ? gameState.mines.map(mine => ({
          id: mine.id,
          tileX: mine.tileX,
          tileY: mine.tileY,
          owner: mine.owner,
          health: mine.health,
          maxHealth: mine.maxHealth,
          active: Boolean(mine.active),
          armDelayRemaining: !mine.active && typeof mine.armedAt === 'number'
            ? Math.max(0, mine.armedAt - simulationNow)
            : 0
        }))
        : [],
      waterMines: Array.isArray(gameState.waterMines)
        ? gameState.waterMines.map(mine => ({ ...mine }))
        : [],
      depthCharges: Array.isArray(gameState.depthCharges)
        ? gameState.depthCharges.map(charge => ({ ...charge }))
        : [],
      mineDeploymentPreview: gameState.mineDeploymentPreview
        ? {
          startX: gameState.mineDeploymentPreview.startX,
          startY: gameState.mineDeploymentPreview.startY,
          endX: gameState.mineDeploymentPreview.endX,
          endY: gameState.mineDeploymentPreview.endY
        }
        : null,
      sweepAreaPreview: gameState.sweepAreaPreview
        ? {
          startX: gameState.sweepAreaPreview.startX,
          startY: gameState.sweepAreaPreview.startY,
          endX: gameState.sweepAreaPreview.endX,
          endY: gameState.sweepAreaPreview.endY
        }
        : null,
      mineFreeformPaint: gameState.mineFreeformPaint instanceof Set
        ? Array.from(gameState.mineFreeformPaint)
        : (Array.isArray(gameState.mineFreeformPaint) ? [...gameState.mineFreeformPaint] : null)
    },
    aiFactoryBudgets,
    units: allUnits,
    bullets: bullets.map(bullet => ({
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
      targetId: bullet.target?.id || bullet.targetId || null
    })),
    unitWrecks: allWrecks,
    buildings: allBuildings,
    factoryRallyPoints,
    orePositions,
    fireSettings: { oilLifetimeMs: OIL_TRAIL_LIFETIME, spread: FIRE_SPREAD_PROBABILITY, damage: FIRE_DAMAGE_PER_SECOND, windX: WIND_DIRECTION.x, windY: WIND_DIRECTION.y },
    fires: gameState.fires || [],
    oilTrails: gameState.oilTrails || [],
    riverBridges: bridges(mapGrid).map(span => ({ ...span })),
    riverRoute: saveRiverRoute(mapGrid),
    mapGridTypes,
    mapTileState,
    harvestedTiles: Array.from(getHarvestedTiles()),
    refineryQueues: Object.fromEntries(
      Object.entries(getRefineryQueues()).map(([refineryId, queue]) => [refineryId, Array.isArray(queue) ? [...queue] : []])
    ),
    targetedOreTiles: gameState.targetedOreTiles || {},
    achievedMilestones: milestoneSystem.getAchievedMilestones(),
    productionQueueState: productionQueue.getSerializableState()
  }

  return {
    label: normalizedLabel,
    time: Date.now(),
    state: serialize ? JSON.stringify(saveData) : saveData
  }
}

let checkpointContext = null
let periodicCheckpoint = null
let checkpointWriteEpoch = 0
let checkpointConfiguration = null
let checkpointConfigurationVersion = -1
let checkpointConfigurationMetadata = null

function getCheckpointConfiguration() {
  return {
    mapTopologySheets: (getTextureManager()?.integratedSpriteSheets || []).map(({ sheetPath, metadata }) => ({ sheetPath, metadata })),
    activeSpriteSheetMetadata: gameState.activeSpriteSheetMetadata || null
  }
}

function getCheckpointContext() {
  if (!checkpointContext) {
    const encoder = new CheckpointEncoder()
    const mirror = new CheckpointMapMirror({
      serializeTile: createSerializableMapTile,
      onReset: data => encoder.send({ type: 'reset', ...data }),
      onChunk: data => encoder.send({ type: 'chunk', ...data })
    })
    checkpointContext = { encoder, mirror, preparing: null }
  }
  const version = getTextureManager()?.integratedConfigVersion || 0
  if (!checkpointConfiguration || version !== checkpointConfigurationVersion || checkpointConfigurationMetadata !== gameState.activeSpriteSheetMetadata) {
    checkpointConfiguration = globalThis.structuredClone(getCheckpointConfiguration())
    checkpointConfigurationVersion = version
    checkpointConfigurationMetadata = gameState.activeSpriteSheetMetadata
    checkpointContext.encoder.send({ type: 'configuration', configuration: checkpointConfiguration })
  }
  return checkpointContext
}

function preparePeriodicCheckpointMap() {
  if (!mapGrid.length) return Promise.resolve()
  const context = getCheckpointContext()
  if (!context.preparing) {
    context.preparing = context.mirror.synchronize(mapGrid, getMapMutationRevisionStore)
      .catch(error => { if (error.name !== 'AbortError') window.logger?.warn?.('Checkpoint map preparation failed:', error) })
      .finally(() => { context.preparing = null })
  }
  return context.preparing
}

addMapReplacedListener(() => {
  checkpointWriteEpoch++
  checkpointContext?.mirror.reset()
  checkpointContext?.encoder.dispose()
  checkpointContext = null
  periodicCheckpoint = null
  checkpointConfiguration = null
})

export function persistPeriodicCheckpoint() {
  if (!canPersistLastGame()) return Promise.resolve(false)
  if (periodicCheckpoint) return periodicCheckpoint
  const epoch = ++checkpointWriteEpoch
  const context = getCheckpointContext()
  const job = (async() => {
    await context.preparing
    if (epoch !== checkpointWriteEpoch) return false
    const encoded = await context.mirror.synchronizeAndCapture(mapGrid, getMapMutationRevisionStore, generation => {
      if (epoch !== checkpointWriteEpoch) throw new DOMException('Checkpoint superseded', 'AbortError')
      getCheckpointContext()
      const configuration = checkpointConfiguration
      ensurePlayerBuildHistoryLoaded()
      // Only dynamic state is cloned here. Map chunks and large sheet metadata
      // have already been mirrored; postMessage therefore stays bounded by the
      // entity count, not by all 40,000 map tiles.
      const save = globalThis.structuredClone(buildSaveObject(LAST_GAME_LABEL, { includeMap: false, includeStaticConfiguration: false, serialize: false }))
      const chunks = context.mirror.chunks.slice()
      const width = context.mirror.width, height = context.mirror.height
      const snapshot = { snapshotRows: () => {
        const rows = Array.from({ length: height }, () => new Array(width))
        for (const chunk of chunks) for (let y = 0; y < chunk.rows.length; y++) for (let x = 0; x < chunk.rows[y].length; x++) {
          rows[chunk.y + y][chunk.x + x] = chunk.rows[y][x]
        }
        return rows
      } }
      return context.encoder.encode(save, generation, snapshot, configuration)
    })
    if (epoch !== checkpointWriteEpoch || !canPersistLastGame()) return false
    setStoredItem(LAST_GAME_STORAGE_KEY, encoded)
    saveQuotaExceeded = false
    window.logger?.('Auto-saved lastGame checkpoint (interval)')
    return true
  })().catch(error => {
    if (error.name !== 'AbortError') window.logger?.warn?.('Failed to auto-save last game checkpoint:', error)
    return false
  }).finally(() => { if (periodicCheckpoint === job) periodicCheckpoint = null })
  periodicCheckpoint = job
  return job
}

export async function saveGame(label) {
  if (demoCheckpoint) throw new Error('Exit the demo before saving')
  checkpointWriteEpoch++
  ensurePlayerBuildHistoryLoaded()
  const saveObj = buildSaveObject(label)
  const key = SAVE_STORAGE_KEY_PREFIX + saveObj.label
  const encoded = encodeCompactSave(saveObj)
  setStoredItem(key, encoded)
  refreshSaveStoragePendingStatus()
  await waitForStoredItemWrite(key)
  if (persistsToIndexedDb() && !await verifyStoredItemPersisted(key)) {
    throw new Error(`Save "${saveObj.label}" did not persist durably`)
  }
  refreshSaveStoragePendingStatus()
  if (key !== LAST_GAME_STORAGE_KEY && resumableFeatureEnabled()) {
    storeSavedMultiplayerRoster(key, gameState, saveObj.time)
    rememberActiveResumableSave(key, saveObj.time, encoded)
  }
  saveQuotaExceeded = false
}

function refreshSaveStoragePendingStatus() {
  const status = document.getElementById('saveStoragePendingStatus')
  if (!status) return
  const pending = hasPendingStorageWrites()
  status.hidden = !pending
  status.textContent = pending
    ? 'Browser storage is still finalizing compressed saves. Keep this tab open until this clears.'
    : ''
}

function isQuotaExceededError(error) {
  return Boolean(error) && (
    error.name === 'QuotaExceededError'
    || error.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || error.code === 22
    || error.code === 1014
  )
}

function canWriteToIndexedDbStorage() {
  return isGameStorageAvailable()
}

export function exportCurrentGameToFile(label = 'Unnamed') {
  ensurePlayerBuildHistoryLoaded()
  const saveObj = buildSaveObject(label)
  return downloadSaveObject(saveObj)
}

function getSelectedExportFormat() {
  const select = document.getElementById('saveFileFormatSelect')
  return select?.value || getStoredItem(SAVE_EXPORT_FORMAT_STORAGE_KEY) || 'compressed'
}

function reportDownloadError(error) {
  window.logger.warn('Save download failed:', error)
  showNotification('Could not download save. Try legacy JSON.')
}

async function downloadSaveObject(saveObj, original) {
  const normalizedSave = decodeSaveObject(saveObj)
  const format = getSelectedExportFormat()
  // Keep the entire snapshot, including any fields the legacy table writer
  // cannot represent. Named saves can be wrapped without re-serialization.
  const payload = format === 'compact' ? encodeCompactSave(normalizedSave)
    : format === 'json' ? JSON.stringify(normalizedSave, null, 2)
      : original ?? JSON.stringify(saveObj)
  const compact = payload.startsWith('CFB2\n')
  let extension = compact ? 'cfb' : 'json'
  let blob = new Blob([payload], { type: compact ? 'application/x-code-for-battle-save' : 'application/json' })
  if (format === 'compressed' && blob.size <= maxRaw && typeof globalThis.CompressionStream === 'function' && blob.stream) {
    try {
      blob = await packFile(blob)
      extension = 'cfbz'
    } catch {
      showNotification('Compression unavailable. Downloading the original save.')
    }
  }
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = buildExportFilename(normalizedSave.label, normalizedSave.time, extension)
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(objectUrl), 30000)
}

function loadGameFromSaveObject(saveObj, key, resumeContext = null) {
  if (isCompactSave(saveObj)) saveObj = decodeSaveObject(saveObj)
  if (saveObj && saveObj.state !== undefined) {
    let stateString
    if (typeof saveObj.state === 'string') {
      stateString = saveObj.state
    } else if (saveObj.state && typeof saveObj.state === 'object') {
      stateString = JSON.stringify(saveObj.state)
    } else {
      window.logger.warn('Invalid save game format for key:', key)
      return
    }

    let loaded
    try {
      loaded = JSON.parse(stateString)
    } catch (err) {
      window.logger.warn('Failed to parse saved game state:', err)
      return
    }

    try {
      const savedSchemaVersion = loaded.schemaVersion ?? 1
      loaded = migrateLiveState(loaded, savedSchemaVersion, GAME_STATE_SCHEMA_VERSION)
    } catch (err) {
      window.logger.warn(`Failed to migrate saved game state for ${key}:`, err)
      return
    }

    const savedOrbitalRuntime = loaded.gameState?.orbitalPurchaseRuntime
    const restoredOrbitalRuntime = restoreOrbitalPurchaseRuntime(savedOrbitalRuntime)
    if (savedOrbitalRuntime != null && (!ordinaryOrbitalLaneSupported() || !restoredOrbitalRuntime || !restoredOrbitalRuntime.accounts[loaded.gameState?.humanPlayer] ||
      !hasPristineNpcOnlyHumanAccount(restoredOrbitalRuntime, loaded.gameState?.humanPlayer) ||
      (!restoredOrbitalRuntime.npcOnly && hasLegacyOrbitalOrders(loaded.productionQueueState)))) {
      window.logger.warn('Invalid orbital purchase state; refusing to restore inconsistent accounting.')
      return false
    }

    if (resumeContext) {
      if (loaded.gameState?.humanPlayer !== resumeContext.hostParty) return false
      for (const party of gameState.partyStates || []) stopHostInvite(party.partyId)
      gameState.gamePaused = true
    }
    if (!resumeContext && resumableFeatureEnabled()) clearResumableRuntimeForFreshLoad()
    if (!loaded.automationSession) resetPolicyStore() // Old saves/replays cannot execute unrelated local automations.
    const previousTopologyFingerprint = gameState.mapTopologyFingerprint
    Object.assign(gameState, loaded.gameState)
    gameState.scopedProductionLedger = restoreScopedProductionLedger(loaded.gameState?.scopedProductionLedger)
    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
    // validated civilian orbital counts; old saves default to an empty ledger.
    gameState.civilianOrbitalHoldings = restoreCivilianOrbitalHoldings(loaded.gameState?.civilianOrbitalHoldings)
    gameState.orbitalPurchaseRuntime = restoredOrbitalRuntime
    gameState.remoteOrbitalPurchaseView = null
    gameState.orbitalPurchaseLaneEnabled = ordinaryOrbitalLaneSupported()
    gameState.diplomacy = loaded.gameState?.diplomacy ?? null

    gameState.speedMultiplier = Number.isFinite(loaded.gameState?.speedMultiplier)
      ? Math.max(0.5, Math.min(5, loaded.gameState.speedMultiplier))
      : 1
    gameState.simulationTime = Number.isFinite(loaded.gameState?.simulationTime)
      ? loaded.gameState.simulationTime
      : Math.max(0, (gameState.gameTime || 0) * 1000)
    gameState.simulationAccumulator = Number.isFinite(loaded.gameState?.simulationAccumulator)
      ? Math.max(0, loaded.gameState.simulationAccumulator)
      : 0
    gameState.simulationStepMs = Number.isFinite(loaded.gameState?.simulationStepMs)
      ? loaded.gameState.simulationStepMs
      : gameState.simulationStepMs
    gameState.lastOreUpdate = Number.isFinite(loaded.gameState?.lastOreUpdate)
      ? Math.max(0, loaded.gameState.lastOreUpdate)
      : 0
    restoreDeterministicRng(loaded.gameState)

    const topologyMismatch = loaded.gameState.mapTopologyFingerprint && previousTopologyFingerprint !== loaded.gameState.mapTopologyFingerprint
    gameState.mapTopologyFingerprint = loaded.gameState.mapTopologyFingerprint || 'default'
    migrateSavedSpriteSheetState(loaded.gameState)
    gameState.useIntegratedSpriteSheetMode = Boolean(loaded.gameState?.useIntegratedSpriteSheetMode)
    gameState.activeSpriteSheetSelections = Array.isArray(loaded.gameState?.activeSpriteSheetSelections)
      ? loaded.gameState.activeSpriteSheetSelections.filter(path => typeof path === 'string')
      : undefined
    gameState.activeSpriteSheetPath = loaded.gameState?.activeSpriteSheetPath || null
    gameState.activeSpriteSheetMetadata = loaded.gameState?.activeSpriteSheetMetadata || null
    gameState.activeSpriteSheetBiomeTag = loaded.gameState?.activeSpriteSheetBiomeTag || 'grass'

    // Clear defeat/victory state when loading - let the game check conditions fresh
    gameState.gameOver = false
    gameState.gameOverMessage = null
    gameState.gameResult = null
    gameState.localPlayerDefeated = false
    gameState.isSpectator = false
    // Ensure game is marked as started
    gameState.gameStarted = true

    const { width: savedWidthTiles, height: savedHeightTiles } = getSavedMapDimensions(loaded)
    const { width: appliedWidth, height: appliedHeight } = setMapDimensions(savedWidthTiles, savedHeightTiles)
    gameState.mapTilesX = appliedWidth
    gameState.mapTilesY = appliedHeight

    gameState.mapLandFlattening = flattening(loaded?.gameState?.mapLandFlattening)
    const flatInput = document.getElementById('mapLandFlattening')
    if (flatInput) flatInput.value = gameState.mapLandFlattening
    gameState.mapLandMaxLevel = landLevelBound(loaded?.gameState?.mapLandMaxLevel)
    gameState.mapLandDeepLevel = landLevelBound(loaded?.gameState?.mapLandDeepLevel)
    const maxLevelInput = document.getElementById('mapLandMaxLevel')
    const deepLevelInput = document.getElementById('mapLandDeepLevel')
    if (maxLevelInput) maxLevelInput.value = gameState.mapLandMaxLevel
    if (deepLevelInput) deepLevelInput.value = gameState.mapLandDeepLevel
    gameState.mapRiver = loaded?.gameState?.mapRiver === true
    const flatValue = document.getElementById('landFlatValue')
    if (flatValue) flatValue.textContent = gameState.mapLandFlattening + '%'
    const riverCheckbox = document.getElementById('mapRiverCheckbox')
    if (riverCheckbox) riverCheckbox.checked = gameState.mapRiver
    const savedSeed = typeof loaded?.gameState?.mapSeed === 'string'
      ? loaded.gameState.mapSeed
      : (loaded?.gameState?.mapSeed != null ? String(loaded.gameState.mapSeed) : null)
    if (typeof savedSeed === 'string') {
      gameState.mapSeed = savedSeed
    }

    restoreMatchAmmoEconomy(loaded.gameState?.ammoEconomy, gameState)
    Object.assign(gameState, normalizeDecorationSettings(loaded.gameState))
    for (const [key, value] of Object.entries(normalizeDecorationSettings(gameState))) {
      const input = document.getElementById(key)
      if (input) input.value = value
    }
    const savedOreFieldCount = Number.isFinite(loaded?.gameState?.mapOreFieldCount)
      ? Math.max(0, Math.min(24, Math.floor(loaded.gameState.mapOreFieldCount)))
      : (Number.isFinite(gameState.mapOreFieldCount)
        ? Math.max(0, Math.min(24, Math.floor(gameState.mapOreFieldCount)))
        : 8)
    gameState.mapOreFieldCount = savedOreFieldCount
    const savedOreTotalValue = Number.isFinite(loaded?.gameState?.mapOreTotalValue)
      ? Math.max(0, Math.floor(loaded.gameState.mapOreTotalValue / 1000) * 1000)
      : (Number.isFinite(gameState.mapOreTotalValue)
        ? Math.max(0, Math.floor(gameState.mapOreTotalValue / 1000) * 1000)
        : 64000)
    gameState.mapOreTotalValue = savedOreTotalValue
    gameState.mapSulfurSeedCount = sanitizeSulfurSeedCount(loaded?.gameState?.mapSulfurSeedCount)
    gameState.mapSulfurDepositQuantity = sanitizeSulfurDepositQuantity(loaded?.gameState?.mapSulfurDepositQuantity)

    const savedPlayerCount = Number.isFinite(loaded?.gameState?.playerCount)
      ? Math.max(2, Math.min(4, Math.floor(loaded.gameState.playerCount)))
      : (Number.isFinite(gameState.playerCount)
        ? Math.max(2, Math.min(4, Math.floor(gameState.playerCount)))
        : 2)
    const campaign = !resumeContext && chapterIndex(loaded.gameState) >= 0
    gameState.playerCount = campaign ? 1 : savedPlayerCount

    if (!campaign) syncLoadedMapSettings(appliedWidth, appliedHeight, savedSeed, savedOreFieldCount, savedPlayerCount, savedOreTotalValue)

    const pendingFactoryBudgets = loaded.aiFactoryBudgets || null
    const legacyEnemyMoney = loaded.enemyMoney

    if (Array.isArray(loaded.gameState?.blueprints)) {
      gameState.blueprints = loaded.gameState.blueprints.map(serializeOrdinaryBlueprint).filter(Boolean)
    } else {
      gameState.blueprints = []
    }

    gameState.buildingPlacementMode = Boolean(loaded.gameState?.buildingPlacementMode)
    gameState.currentBuildingType = typeof loaded.gameState?.currentBuildingType === 'string'
      ? loaded.gameState.currentBuildingType
      : null

    // Chain building is transient user intent. Never restore a held/cancelled
    // gesture from a save into the next build action.
    clearChainBuildState()
    gameState.entityImageOpacityLevel = Number.isFinite(loaded.gameState?.entityImageOpacityLevel)
      ? Math.max(0, Math.min(2, loaded.gameState.entityImageOpacityLevel))
      : 0

    gameState.draggedBuildingType = null
    gameState.draggedBuildingButton = null
    gameState.draggedUnitType = null
    gameState.draggedUnitButton = null

    const sanitizeRect = rect => {
      if (!rect || typeof rect !== 'object') return null
      const startX = Number.isFinite(rect.startX) ? rect.startX : 0
      const startY = Number.isFinite(rect.startY) ? rect.startY : 0
      const endX = Number.isFinite(rect.endX) ? rect.endX : startX
      const endY = Number.isFinite(rect.endY) ? rect.endY : startY
      return { startX, startY, endX, endY }
    }

    gameState.mineDeploymentPreview = sanitizeRect(loaded.gameState?.mineDeploymentPreview)
    gameState.sweepAreaPreview = sanitizeRect(loaded.gameState?.sweepAreaPreview)

    const savedFreeformPaint = loaded.gameState?.mineFreeformPaint
    if (Array.isArray(savedFreeformPaint) && savedFreeformPaint.length > 0) {
      gameState.mineFreeformPaint = new Set(savedFreeformPaint)
    } else {
      gameState.mineFreeformPaint = null
    }

    // Rehydrate Set from saved array
    if (Array.isArray(loaded.gameState.defeatedPlayers)) {
      gameState.defeatedPlayers = new Set(loaded.gameState.defeatedPlayers)
    } else if (!(gameState.defeatedPlayers instanceof Set)) {
      gameState.defeatedPlayers = new Set()
    }

    // Rehydrate other Set properties
    if (Array.isArray(loaded.gameState.availableUnitTypes)) {
      gameState.availableUnitTypes = new Set(loaded.gameState.availableUnitTypes)
    }
    if (Array.isArray(loaded.gameState.availableBuildingTypes)) {
      gameState.availableBuildingTypes = new Set(loaded.gameState.availableBuildingTypes)
      if (gameState.availableBuildingTypes.has('concreteWall')) {
        gameState.availableBuildingTypes.add('wallGateHorizontal')
        gameState.availableBuildingTypes.add('wallGateVertical')
      }
    }
    if (Array.isArray(loaded.gameState.newUnitTypes)) {
      gameState.newUnitTypes = new Set(loaded.gameState.newUnitTypes)
    }
    if (Array.isArray(loaded.gameState.newBuildingTypes)) {
      gameState.newBuildingTypes = new Set(loaded.gameState.newBuildingTypes)
    }

    const simulationNowAfterLoad = getSimulationTime(gameState)

    if (Array.isArray(loaded.gameState?.mines)) {
      gameState.mines = loaded.gameState.mines.map(savedMine => {
        const tileX = Number.isFinite(savedMine.tileX) ? savedMine.tileX : 0
        const tileY = Number.isFinite(savedMine.tileY) ? savedMine.tileY : 0
        const health = Number.isFinite(savedMine.health) ? savedMine.health : MINE_HEALTH
        const maxHealth = Number.isFinite(savedMine.maxHealth) ? savedMine.maxHealth : MINE_HEALTH
        const armDelayRemaining = Number.isFinite(savedMine.armDelayRemaining)
          ? Math.max(0, savedMine.armDelayRemaining)
          : 0
        const armedAt = simulationNowAfterLoad + armDelayRemaining
        const deployTime = armedAt - MINE_ARM_DELAY
        const active = armDelayRemaining <= 0 ? true : Boolean(savedMine.active)
        return {
          id: savedMine.id || getUniqueId(),
          tileX,
          tileY,
          owner: savedMine.owner || gameState.humanPlayer,
          health,
          maxHealth,
          deployTime,
          armedAt,
          active
        }
      })
    } else {
      gameState.mines = []
    }

    rebuildMineLookup()

    gameState.waterMines = Array.isArray(loaded.gameState?.waterMines)
      ? loaded.gameState.waterMines.map(mine => ({
        ...mine,
        id: mine.id || getUniqueId(),
        tileX: Number.isFinite(mine.tileX) ? mine.tileX : 0,
        tileY: Number.isFinite(mine.tileY) ? mine.tileY : 0,
        owner: mine.owner || gameState.humanPlayer,
        active: Boolean(mine.active),
        armedAt: Number.isFinite(mine.armedAt) ? mine.armedAt : simulationNowAfterLoad
      }))
      : []
    rebuildWaterMineLookup()
    gameState.depthCharges = Array.isArray(loaded.gameState?.depthCharges)
      ? loaded.gameState.depthCharges.map(charge => ({ ...charge }))
      : []

    const loadedWrecks = Array.isArray(loaded.unitWrecks) ? loaded.unitWrecks : []
    gameState.unitWrecks = loadedWrecks.map(wreck => {
      const baseX = typeof wreck.x === 'number' ? wreck.x : 0
      const baseY = typeof wreck.y === 'number' ? wreck.y : 0
      const computedTileX = Number.isFinite(wreck.tileX)
        ? wreck.tileX
        : Math.floor((baseX + TILE_SIZE / 2) / TILE_SIZE)
      const computedTileY = Number.isFinite(wreck.tileY)
        ? wreck.tileY
        : Math.floor((baseY + TILE_SIZE / 2) / TILE_SIZE)
      const computedMaxHealth = Math.max(1, wreck.maxHealth ?? wreck.health ?? 1)
      const computedHealth = Math.min(
        computedMaxHealth,
        Math.max(0, wreck.health ?? computedMaxHealth)
      )

      return {
        id: wreck.id || `${wreck.sourceUnitId || 'wreck'}-${computedTileX}-${computedTileY}`,
        sourceUnitId: wreck.sourceUnitId || null,
        unitType: wreck.unitType || 'unknown',
        owner: wreck.owner || null,
        x: baseX,
        y: baseY,
        tileX: computedTileX,
        tileY: computedTileY,
        direction: typeof wreck.direction === 'number' ? wreck.direction : 0,
        turretDirection: typeof wreck.turretDirection === 'number'
          ? wreck.turretDirection
          : (typeof wreck.direction === 'number' ? wreck.direction : 0),
        createdAt: typeof wreck.createdAt === 'number' ? wreck.createdAt : simulationNowAfterLoad,
        cost: typeof wreck.cost === 'number' ? wreck.cost : 0,
        buildDuration: typeof wreck.buildDuration === 'number' ? wreck.buildDuration : null,
        assignedTankId: typeof wreck.assignedTankId === 'string' ? wreck.assignedTankId : null,
        towedBy: typeof wreck.towedBy === 'string' ? wreck.towedBy : null,
        ordinaryWorkshopLift: wreck.ordinaryWorkshopLift === true,
        isBeingRestored: wreck.ordinaryWorkshopLift === true,
        isBeingRecycled: Boolean(wreck.isBeingRecycled),
        recycleStartedAt: typeof wreck.recycleStartedAt === 'number' ? wreck.recycleStartedAt : null,
        recycleDuration: typeof wreck.recycleDuration === 'number' ? wreck.recycleDuration : null,
        noiseSeed: typeof wreck.noiseSeed === 'number' ? wreck.noiseSeed : gameRandom(),
        spriteCacheKey: wreck.spriteCacheKey || wreck.unitType || 'default',
        maxHealth: computedMaxHealth,
        health: computedHealth,
        contactPenaltyUntil: readContactPenaltyUntil(wreck),
        occupancyTileX: Number.isFinite(wreck.occupancyTileX) ? wreck.occupancyTileX : computedTileX,
        occupancyTileY: Number.isFinite(wreck.occupancyTileY) ? wreck.occupancyTileY : computedTileY
      }
    })

    if (!Array.isArray(gameState.unitWrecks)) {
      gameState.unitWrecks = []
    }

    if (gameState.selectedWreckId) {
      const selectedExists = gameState.unitWrecks.some(w => w.id === gameState.selectedWreckId)
      if (!selectedExists) {
        gameState.selectedWreckId = null
      }
    }

    // Ensure smokeParticles is properly initialized and clean up any invalid particles
    if (!Array.isArray(gameState.smokeParticles)) {
      gameState.smokeParticles = []
    } else {
      // Clean up any invalid smoke particles from saved data
      gameState.smokeParticles = gameState.smokeParticles.filter(p =>
        p && typeof p === 'object' &&
        typeof p.x === 'number' &&
        typeof p.y === 'number' &&
        typeof p.size === 'number' &&
        p.size > 0 &&
        typeof p.startTime === 'number' &&
        typeof p.duration === 'number'
      )
    }

    // Smoke particle pools are transient and should always be reset on load/save
    gameState.smokeParticlePool = []
    enforceSmokeParticleCapacity(gameState)

    // Restore AI player budgets
    gameState.replayUnitSpawnOrdinals = {}
    units.length = 0
    bullets.length = 0
    if (Array.isArray(loaded.bullets)) bullets.push(...loaded.bullets.map(bullet => ({ ...bullet })))
    loaded.units.forEach(u => {
      // Rehydrate unit using createUnit logic
      // Find the factory for owner (player/enemy)
      let factory = factories.find(f => (f.owner === u.owner || f.id === u.owner))
      if (!factory) {
        // fallback: use first factory of that owner
        factory = factories.find(f => f.owner === u.owner) || factories[0]
      }
      // Skip this unit if no factory exists (shouldn't happen in valid save games)
      if (!factory) {
        window.logger.warn('Skipping unit with no factory:', u.type, 'owner:', u.owner)
        return
      }
      // Use tileX/tileY if present, else calculate from x/y
      const tileX = u.tileX !== undefined ? u.tileX : Math.floor((u.x + TILE_SIZE / 2) / TILE_SIZE)
      const tileY = u.tileY !== undefined ? u.tileY : Math.floor((u.y + TILE_SIZE / 2) / TILE_SIZE)
      const hydrated = createUnit(factory, u.type, tileX, tileY)
      // Store the default maxHealth from createUnit before Object.assign overwrites it
      const defaultMaxHealth = hydrated.maxHealth
      const defaultReplaySpawnOrdinal = hydrated.replaySpawnOrdinal
      // Copy over all saved properties (health, id, etc.)
      Object.assign(hydrated, u)
      if (u.type === RESCUE_HELICOPTER) {
        hydrated.rescueSupport = readRescueSupportState(u)
        hydrated.alertMode = hydrated.rescueSupport.auto
        hydrated.moveTarget = u.moveTarget || null
        hydrated.flightState = u.flightState || 'airborne'
        hydrated.altitude = Number.isFinite(u.altitude) ? u.altitude : 32
        hydrated.groundedOccupancyApplied = u.groundedOccupancyApplied === true
        hydrated.canFire = false
      }
      hydrated.unitCreatedAt = u.unitCreatedAt ?? null
      // Ensure maxHealth is valid (fix for older save games that may not have saved maxHealth)
      if (!Number.isFinite(hydrated.maxHealth) || hydrated.maxHealth <= 0) {
        hydrated.maxHealth = defaultMaxHealth || hydrated.health || 100
      }
      if (!Number.isFinite(hydrated.replaySpawnOrdinal)) {
        hydrated.replaySpawnOrdinal = defaultReplaySpawnOrdinal
      }
      if (Number.isFinite(hydrated.replaySpawnOrdinal)) {
        const replayKey = `${hydrated.owner || u.owner || 'unknown'}::${hydrated.type || u.type || 'unknown'}`
        gameState.replayUnitSpawnOrdinals[replayKey] = Math.max(
          gameState.replayUnitSpawnOrdinals[replayKey] || 0,
          hydrated.replaySpawnOrdinal
        )
      }
      // Ensure tileX/tileY/x/y are consistent
      hydrated.tileX = tileX
      hydrated.tileY = tileY
      hydrated.x = u.x
      hydrated.y = u.y
      hydrated.gas = u.gas
      hydrated.maxGas = u.maxGas
      Object.assign(hydrated, readOilLeakState(u), readFlareCarpetState(u), readNavalFireState(u))
      if (hydrated.type === 'fireEngine') { hydrated.water = u.water ?? 1000; hydrated.maxWater = u.maxWater ?? 1000; hydrated.fireHomeId = u.fireHomeId; hydrated.fireRepathAt = u.fireRepathAt ?? 0 }
      if (typeof u.supplyGas === 'number') {
        hydrated.supplyGas = u.supplyGas
      } else if (hydrated.type === 'tankerTruck') {
        // Fallback for older save games
        hydrated.supplyGas = TANKER_SUPPLY_CAPACITY
      }
      if (typeof u.maxSupplyGas === 'number') {
        hydrated.maxSupplyGas = u.maxSupplyGas
      } else if (hydrated.type === 'tankerTruck') {
        hydrated.maxSupplyGas = TANKER_SUPPLY_CAPACITY
      }
      ;['supplyCrew', 'maxSupplyCrew', 'supplyFuel', 'maxSupplyFuel', 'supplyAmmo', 'maxSupplyAmmo', 'supplyRepairTools', 'maxSupplyRepairTools'].forEach(key => {
        if (typeof u[key] === 'number') hydrated[key] = u[key]
      })
      hydrated.gasRefillTimer = u.gasRefillTimer
      hydrated.refueling = u.refueling
      hydrated.outOfGasPlayed = u.outOfGasPlayed

      // Restore ammunition system properties
      if (typeof u.ammunition === 'number') {
        hydrated.ammunition = u.ammunition
      } else if (hydrated.maxAmmunition && typeof hydrated.ammunition !== 'number') {
        // Fallback for older saves - initialize to max if not saved
        hydrated.ammunition = hydrated.maxAmmunition
      }
      if (typeof u.maxAmmunition === 'number') {
        hydrated.maxAmmunition = u.maxAmmunition
      }
      if (typeof u.ammoCargo === 'number') {
        hydrated.ammoCargo = u.ammoCargo
      } else if (hydrated.type === 'ammunitionTruck' && typeof hydrated.ammoCargo !== 'number') {
        // Fallback for older saves - initialize ammo trucks to full capacity
        hydrated.ammoCargo = hydrated.maxAmmoCargo || AMMO_TRUCK_CARGO
      }
      if (typeof u.maxAmmoCargo === 'number') {
        hydrated.maxAmmoCargo = u.maxAmmoCargo
      }
      if (u.ammoCargoByType) hydrated.ammoCargoByType = u.ammoCargoByType
      if (u.typedAmmo) hydrated.typedAmmo = u.typedAmmo
      if (typeof u.sulfurCarriedTnt === 'number') hydrated.sulfurCarriedTnt = u.sulfurCarriedTnt
      if (hydrated.type === 'ammunitionTruck' && gameState.ammoEconomy && gameState.ammoEconomy.legacyFreeResupply !== true) {
        ensureTruckCargo(hydrated)
      }
      ensureTypedAmmo(hydrated)
      if (typeof u.rocketAmmo === 'number') {
        hydrated.rocketAmmo = u.rocketAmmo
      } else if ((hydrated.type === 'apache' || hydrated.type === 'f35') && typeof hydrated.rocketAmmo !== 'number') {
        // Fallback for older saves - initialize airborne rocket-ammo units to full rocket ammo
        hydrated.rocketAmmo = hydrated.maxRocketAmmo || 38
      }
      if (typeof u.maxRocketAmmo === 'number') {
        hydrated.maxRocketAmmo = u.maxRocketAmmo
      }
      if (hydrated.type === 'f22Raptor') {
        hydrated.maxRocketAmmo = 8
        hydrated.rocketAmmo = Math.max(0, Math.min(typeof hydrated.rocketAmmo === 'number' ? hydrated.rocketAmmo : 8, 8))
      } else if (hydrated.type === 'f35') {
        hydrated.maxRocketAmmo = 6
        hydrated.rocketAmmo = Math.max(0, Math.min(typeof hydrated.rocketAmmo === 'number' ? hydrated.rocketAmmo : 6, 6))
      }
      if (typeof u.apacheAmmoEmpty === 'boolean') {
        hydrated.apacheAmmoEmpty = u.apacheAmmoEmpty
      } else if (hydrated.type === 'apache' || hydrated.type === 'f35') {
        // Fallback - assume not empty if not saved
        hydrated.apacheAmmoEmpty = false
      }
      if (hydrated.type === 'flareTank') {
        hydrated.canFire = true
        hydrated.isUtilityUnit = false
      } else if (typeof u.canFire === 'boolean') {
        hydrated.canFire = u.canFire
      } else if (hydrated.type === 'apache' || hydrated.type === 'f35') {
        // Fallback - assume can fire if not saved
        hydrated.canFire = true
      }
      Object.assign(hydrated, readCrewlessRetrofitState(u))
      if (hydrated.crewlessInstalled) hydrated.crew = null
      if (!hydrated.crewlessInstalled && u.crew && typeof u.crew === 'object') {
        const restoredCrew = {}
        for (const [role, status] of Object.entries(u.crew)) {
          restoredCrew[role] = Boolean(status)
        }
        if (hydrated.crew && typeof hydrated.crew === 'object') {
          hydrated.crew = { ...hydrated.crew, ...restoredCrew }
        } else {
          hydrated.crew = restoredCrew
        }
      }

      if (hydrated.type === 'apache' || hydrated.type === 'f35') {
        let legacyApacheHelipad = null
        if (hydrated.type === 'apache' && !u.flightState) {
          legacyApacheHelipad = (loaded.buildings || []).find(building => {
            if (building.type !== 'helipad' || building.owner !== hydrated.owner || building.health <= 0) return false
            const landingCenter = getHelipadLandingCenter(building)
            if (!landingCenter) return false
            return Math.hypot(
              hydrated.x + TILE_SIZE / 2 - landingCenter.x,
              hydrated.y + TILE_SIZE / 2 - landingCenter.y
            ) <= TILE_SIZE * 1.45
          }) || null
        }

        const legacyApacheFlightState = hydrated.type === 'apache'
          ? (legacyApacheHelipad ? 'grounded' : 'airborne')
          : 'grounded'
        hydrated.flightState = u.flightState || legacyApacheFlightState
        hydrated.altitude = typeof u.altitude === 'number' ? u.altitude : (hydrated.flightState === 'grounded' ? 0 : (hydrated.maxAltitude || 0))
        hydrated.airstripId = u.airstripId || null
        hydrated.airstripParkingSlotIndex = Number.isInteger(u.airstripParkingSlotIndex) ? u.airstripParkingSlotIndex : null
        hydrated.landedHelipadId = u.landedHelipadId || (legacyApacheHelipad ? getBuildingIdentifier(legacyApacheHelipad) : null)
        hydrated.helipadTargetId = u.helipadTargetId || hydrated.landedHelipadId || null
        hydrated.groundedOccupancyApplied = Boolean(u.groundedOccupancyApplied)
        hydrated.groundLandingRequested = Boolean(u.groundLandingRequested)
        hydrated.groundLandingTarget = u.groundLandingTarget || null
        hydrated.landedOnGround = Boolean(u.landedOnGround)
        hydrated.autoHoldAltitude = typeof u.autoHoldAltitude === 'boolean'
          ? u.autoHoldAltitude
          : hydrated.flightState !== 'grounded'
      }

      // Ensure path is always an array
      if (!Array.isArray(hydrated.path)) hydrated.path = []

      // Initialize/restore experience system for combat units
      if (hydrated.type !== 'harvester') {
        // Ensure experience properties exist
        hydrated.level = u.level || 0
        hydrated.experience = u.experience || 0
        hydrated.baseCost = u.baseCost || (function() {
          const costs = { tank: 1000, rocketTank: 2000, 'tank-v2': 2000, 'tank-v3': 3000, tank_v1: 1000, lightTank: 700 }
          return costs[hydrated.type] || 1000
        })()

        // Restore level bonuses if they exist
        if (u.rangeMultiplier) hydrated.rangeMultiplier = u.rangeMultiplier
        if (u.fireRateMultiplier) hydrated.fireRateMultiplier = u.fireRateMultiplier
        if (u.armor && u.armor > 1) hydrated.armor = u.armor
        if (u.selfRepair) hydrated.selfRepair = u.selfRepair

        window.logger(`🔄 Loaded ${hydrated.type}: Level ${hydrated.level}, Experience ${hydrated.experience}`)
      }

      if (hydrated.type === 'mineLayer') {
        if (typeof u.remainingMines === 'number') {
          hydrated.remainingMines = u.remainingMines
        }
        if (typeof u.mineCapacity === 'number') {
          hydrated.mineCapacity = u.mineCapacity
        }
        hydrated.deployTargetX = Number.isFinite(u.deployTargetX) ? u.deployTargetX : null
        hydrated.deployTargetY = Number.isFinite(u.deployTargetY) ? u.deployTargetY : null

        if (typeof u.mineDeployRemaining === 'number' && u.mineDeployRemaining > 0) {
          const remaining = Math.min(MINE_DEPLOY_STOP_TIME, u.mineDeployRemaining)
          hydrated.deployingMine = true
          hydrated.deployStartTime = simulationNowAfterLoad - (MINE_DEPLOY_STOP_TIME - remaining)
        } else {
          hydrated.deployingMine = false
          hydrated.deployStartTime = null
        }
      }

      delete hydrated.mineDeployRemaining

      if (hydrated.type === 'mineSweeper') {
        hydrated.sweeping = Boolean(u.sweeping)
      }

      // Restore harvester-specific properties and re-assign to refineries if needed
      if (hydrated.type === 'harvester') {
        hydrated.oreCarried = u.oreCarried || 0
        hydrated.level = Number.isFinite(u.level) ? Math.max(0, Math.min(3, Math.floor(u.level))) : 0
        hydrated.experience = hydrated.level >= 3
          ? 0
          : (Number.isFinite(u.experience) ? Math.max(0, u.experience) : 0)
        hydrated.totalMoneyEarned = Number.isFinite(u.totalMoneyEarned) ? Math.max(0, u.totalMoneyEarned) : 0
        hydrated.baseHarvesterSpeed = Number.isFinite(u.baseHarvesterSpeed) ? u.baseHarvesterSpeed : hydrated.speed
        hydrated.baseHarvesterArmor = Number.isFinite(u.baseHarvesterArmor) ? u.baseHarvesterArmor : hydrated.armor
        hydrated.cargoCapacity = Number.isFinite(u.cargoCapacity) ? u.cargoCapacity : (1000 * (1 + (hydrated.level * 0.5)))
        hydrated.oreField = u.oreField || null
        hydrated.pendingHarvesterAction = typeof u.pendingHarvesterAction === 'string' ? u.pendingHarvesterAction : null
        hydrated.pendingHarvesterActionAt = Number.isFinite(u.pendingHarvesterActionAt) ? u.pendingHarvesterActionAt : null

        // If harvester had an assigned refinery but it's lost during save/load, reassign
        if (u.assignedRefinery) {
          hydrated.assignedRefinery = u.assignedRefinery
        } else {
          // Re-assign harvester to optimal refinery after loading
          // This will be handled after all buildings are loaded
          hydrated.needsRefineryAssignment = true
        }
      }

      units.push(hydrated)
    })

    if (Array.isArray(gameState.unitWrecks) && gameState.unitWrecks.length > 0) {
      const validUnitIds = new Set(units.map(unit => unit.id))
      gameState.unitWrecks.forEach(wreck => {
        if (wreck.assignedTankId && !validUnitIds.has(wreck.assignedTankId)) {
          wreck.assignedTankId = null
        }
        if (wreck.towedBy && !validUnitIds.has(wreck.towedBy)) {
          wreck.towedBy = null
        }
      })
    }

    const restoredUnitsById = new Map(units.map(unit => [unit.id, unit]))
    for (const unit of units) {
      if (!unit.guardTargetIds?.length) continue
      unit.guardTargets = unit.guardTargetIds.map(id => restoredUnitsById.get(id)).filter(target => target?.health > 0)
      unit.guardTarget = unit.guardTargets[0] || null
      unit.guardMode = Boolean(unit.guardTarget)
      delete unit.guardTargetIds
    }

    // Restore target references after all units and buildings are loaded
    units.forEach(unit => {
      if (unit.targetId) {
        // Find target by ID in units or buildings
        let target = units.find(u => u.id === unit.targetId)
        if (!target) {
          target = gameState.buildings.find(b => b.id === unit.targetId)
        }
        if (!target) {
          target = findCityBuildingById(gameState.mapGrid, unit.targetId)
        }
        if (target) {
          unit.target = target
        }
        // Clean up temporary properties
        delete unit.targetId
        delete unit.targetType
      }
      if (unit.attackTargetId) {
        unit.attackTarget = units.find(candidate => candidate.id === unit.attackTargetId)
          || gameState.buildings.find(building => building.id === unit.attackTargetId)
          || null
        delete unit.attackTargetId
      }
      const restoreCommand = command => {
        if (!command || typeof command !== 'object') return command
        if (command.targetId) command.target = units.find(candidate => candidate.id === command.targetId) || gameState.buildings.find(building => building.id === command.targetId) || null
        if (Array.isArray(command.targetIds)) command.targets = command.targetIds.map(id => units.find(candidate => candidate.id === id) || gameState.buildings.find(building => building.id === id)).filter(Boolean)
        return command
      }
      unit.commandQueue = Array.isArray(unit.commandQueue) ? unit.commandQueue.map(restoreCommand) : []
      unit.currentCommand = restoreCommand(unit.currentCommand)
    })

    // Rebuild control groups based on restored units
    const kbHandler = getKeyboardHandler()
    if (kbHandler && typeof kbHandler.rebuildControlGroupsFromUnits === 'function') {
      kbHandler.rebuildControlGroupsFromUnits(units)
    }

    gameState.buildings.length = 0
    gameState.factories.length = 0
    factories.length = 0
    loaded.buildings.forEach(b => {
      // Rehydrate defensive buildings (turrets) so they work after loading
      const building = { ...b, power: restoredBuildingGridPower(b), constructionFinished: b.constructionFinished !== false }
      // Ensure we restore building flag so selection works correctly
      building.isBuilding = true

      // Ensure all buildings have maxHealth restored for proper health bar rendering
      const data = buildingData[building.type]
      if (data) {
        // Always restore maxHealth from building data to ensure consistency
        building.maxHealth = structureVariantMaxHealth(building, data.health)

        if (typeof data.maxFuel === 'number') {
          if (typeof building.maxFuel !== 'number' || building.maxFuel <= 0) {
            building.maxFuel = data.maxFuel
          }

          if (typeof building.fuel !== 'number') {
            building.fuel = building.maxFuel
          } else if (building.fuel > building.maxFuel) {
            building.fuel = building.maxFuel
          }

          if (typeof building.fuelReloadTime !== 'number' && typeof data.fuelReloadTime === 'number') {
            building.fuelReloadTime = data.fuelReloadTime
          }
        }
      }

      // Restore ammunition system properties for buildings
      if (typeof b.ammo === 'number') {
        building.ammo = b.ammo
      } else if ((building.type === 'helipad' || building.type === 'airstrip') && typeof building.ammo !== 'number') {
        // Fallback for older saves - initialize helipad ammo to full capacity
        building.ammo = building.maxAmmo || HELIPAD_AMMO_RESERVE
      }
      if (typeof b.maxAmmo === 'number') {
        building.maxAmmo = b.maxAmmo
      } else if ((building.type === 'helipad' || building.type === 'airstrip') && typeof building.maxAmmo !== 'number') {
        // Fallback for older saves - set max ammo for helipads
        building.maxAmmo = HELIPAD_AMMO_RESERVE
      }
      if (typeof b.ammoReloadTime === 'number') {
        building.ammoReloadTime = b.ammoReloadTime
      }
      if (typeof b.needsAmmo === 'boolean') {
        building.needsAmmo = b.needsAmmo
      } else if (building.type === 'helipad' || building.type === 'airstrip') {
        // Fallback - calculate needsAmmo based on current ammo level
        building.needsAmmo = building.ammo < (building.maxAmmo * 0.25)
      }
      if (b.landedUnitId) {
        building.landedUnitId = b.landedUnitId
      }
      if (building.type === 'sulfurSilo') {
        building.sulfurTnt = Number.isFinite(b.sulfurTnt) ? b.sulfurTnt : 0
        building.siloCapacityTnt = Number.isFinite(b.siloCapacityTnt) ? b.siloCapacityTnt : 4000
      }
      if (building.type === 'ammunitionDepot') {
        building.ammoStore = b.ammoStore && typeof b.ammoStore === 'object' ? { ...b.ammoStore } : {}
      }
      ensureTypedAmmo(building)

      // Defensive turrets: turretGunV1/V2/V3, rocketTurret, teslaCoil, artilleryTurret
      if (building.type && (building.type.startsWith('turretGun') || building.type === 'rocketTurret' || building.type === 'teslaCoil' || building.type === 'artilleryTurret')) {
        // Get config from buildingData
        const data = buildingData[building.type]
        // Set all runtime properties if missing
        building.fireRange = data.fireRange
        building.minFireRange = data.minFireRange || 0
        building.fireCooldown = data.fireCooldown
        building.damage = data.damage
        building.armor = Number.isFinite(b.armor) ? b.armor : (data.armor || 1)
        building.level = Number.isFinite(b.level) ? Math.max(0, Math.min(3, b.level)) : 0
        building.experience = building.level >= 3 ? 0 : (Number.isFinite(b.experience) ? Math.max(0, b.experience) : 0)
        building.baseCost = Number.isFinite(b.baseCost) ? b.baseCost : data.cost
        building.rangeMultiplier = Number.isFinite(b.rangeMultiplier) ? b.rangeMultiplier : 1
        building.fireRateMultiplier = Number.isFinite(b.fireRateMultiplier) ? b.fireRateMultiplier : 1
        building.selfRepair = Boolean(b.selfRepair)
        if (Number.isFinite(b.lastRepairTime)) building.lastRepairTime = b.lastRepairTime
        building.projectileType = data.projectileType
        building.projectileSpeed = data.projectileSpeed
        if (typeof building.lastShotTime !== 'number') building.lastShotTime = 0
        if (typeof building.turretDirection !== 'number') building.turretDirection = 0
        if (typeof building.targetDirection !== 'number') building.targetDirection = 0
        // Burst fire
        if (data.burstFire) {
          building.burstFire = true
          building.burstCount = data.burstCount || 3
          building.burstDelay = data.burstDelay || 150
          if (typeof building.currentBurst !== 'number') building.currentBurst = 0
          if (typeof building.lastBurstTime !== 'number') building.lastBurstTime = 0
        }
        // Tesla coil specific properties
        if (data.isTeslaCoil) {
          building.isTeslaCoil = true
        }
        // Artillery turret identifier
        if (building.type === 'artilleryTurret') {
          building.isArtillery = true
        }
      }

      if (building.type === 'vehicleFactory' || building.type === 'droneFactory') {
        building.rallyPoint ??= null
      }

      gameState.buildings.push(building)

      if (building.type === 'constructionYard') {
        // Ensure construction yards are treated as factories
        if (typeof building.productionCountdown !== 'number') {
          building.productionCountdown = 0
        }
        if (!('budget' in building)) {
          building.budget = 0
        }
        if (!('rallyPoint' in building)) {
          building.rallyPoint = null
        }
        factories.push(building)
        // Avoid double-push when gameState.factories is the same reference as factories
        if (gameState.factories !== factories) {
          gameState.factories.push(building)
        }
      }
    })

    // Perk listeners need the restored Command and Research Centers. Automation
    // source validation and building bindings need the ledger and restored entities.
    restorePerkState(loaded.perks || loaded.gameState?.perks)
    if (loaded.automationSession) restoreAutomationSession(loaded.automationSession, [...units, ...gameState.buildings, ...factories])

    // Restore factory rally points
    if (loaded.factoryRallyPoints) {
      loaded.factoryRallyPoints.forEach(factoryData => {
        const factory = factories.find(f => f.id === factoryData.id)
        if (factory && factoryData.rallyPoint) {
          factory.rallyPoint = factoryData.rallyPoint
        }
      })
    }

    if (pendingFactoryBudgets) {
      Object.entries(pendingFactoryBudgets).forEach(([playerId, budget]) => {
        const aiFactory = factories.find(f => f.owner === playerId || f.id === playerId)
        if (aiFactory && typeof budget === 'number') {
          aiFactory.budget = budget
        }
      })
    } else if (legacyEnemyMoney !== undefined) {
      const enemyFactory = factories.find(f => f.id === 'enemy')
      if (enemyFactory && typeof legacyEnemyMoney === 'number') {
        enemyFactory.budget = legacyEnemyMoney
      }
    }
    // Initialize mapGrid as 2D array if not already done
    const mapWidth = gameState.mapTilesX || 100
    const mapHeight = gameState.mapTilesY || 100
    const mapRestoreTransaction = beginMapMutationTransaction(
      { width: mapWidth, height: mapHeight },
      { replace: true }
    )
    try {
      const normalizedMapGrid = ensureMapGridMatchesDimensions(mapGrid, mapWidth, mapHeight)
      if (normalizedMapGrid !== mapGrid) {
        mapGrid.length = 0
        normalizedMapGrid.forEach((row, index) => {
          mapGrid[index] = row
        })
      }
      // Ensure gameState.mapGrid points at the canonical exported mapGrid (avoid destructive sync)
      if (gameState.mapGrid !== mapGrid) {
        gameState.mapGrid = mapGrid
      }
      // Initialize occupancyMap as 2D array
      if (!gameState.occupancyMap) {
        gameState.occupancyMap = []
      }
      gameState.occupancyMap.length = 0
      for (let y = 0; y < mapHeight; y++) {
        gameState.occupancyMap[y] = []
        for (let x = 0; x < mapWidth; x++) {
          gameState.occupancyMap[y][x] = 0
        }
      }
      // Clear stale building references before re-placing buildings from the save
      for (let y = 0; y < mapGrid.length; y++) {
        if (!mapGrid[y]) continue
        for (let x = 0; x < mapGrid[y].length; x++) {
          const tile = mapGrid[y][x]
          if (tile && tile.building) {
            delete tile.building
          }
          if (tile && tile.buildOnlyOccupied) {
            delete tile.buildOnlyOccupied
          }
          if (tile && tile.airstripStreet) {
            delete tile.airstripStreet
          }
          if (tile) {
            tile.noBuild = 0
          }
        }
      }

      restoreStaticMapTiles(loaded, mapGrid)
      restoreRiverRoute(mapGrid, loaded.riverRoute)
      restoreBridges(mapGrid, loaded.riverBridges)
      reconcileRelief(mapGrid)
      prepareRelief(mapGrid)
      setOilTrailLifetime(loaded.fireSettings?.oilLifetimeMs)
      if (loaded.fireSettings) { setFireSpreadProbability(loaded.fireSettings.spread); setFireDamagePerSecond(loaded.fireSettings.damage); if (Number.isFinite(loaded.fireSettings.windX)) setWindDirectionX(loaded.fireSettings.windX); if (Number.isFinite(loaded.fireSettings.windY)) setWindDirectionY(loaded.fireSettings.windY) }
      restoreFires(gameState, mapGrid, loaded.fires || [])
      restoreOilTrails(gameState, mapGrid, loaded.oilTrails)

      // Re-place all buildings through canonical placement logic so occupancy and passability
      // are restored exactly like a freshly built structure.
      gameState.buildings.forEach(building => {
        placeBuilding(building, mapGrid, gameState.occupancyMap, { recordTransition: false })
      })

      // Ensure no ore overlaps with buildings or factories after loading
      cleanupOreFromBuildings(mapGrid, gameState.buildings, factories)
    } finally {
      commitMapMutationTransaction(mapRestoreTransaction)
    }

    // Invalidate SOT (Smoothening Overlay Texture) mask to force recomputation
    // This ensures the map renders correctly after loading a new map
    const mapRenderer = getMapRenderer()
    if (mapRenderer) {
      mapRenderer.invalidateAllChunks()
    }
    const textureManager = getTextureManager()
    gameState.occupancyMap = initializeOccupancyMap(units, mapGrid, textureManager)
    restoreOrdinaryWorkshopServices(units, gameState.buildings, gameState)
    updatePowerSupply(gameState.buildings, gameState)
    updateDangerZoneMaps(gameState)

    restoreHarvesterRuntimeState({
      harvestedTiles: loaded.harvestedTiles,
      refineryQueues: loaded.refineryQueues,
      targetedOreTiles: loaded.targetedOreTiles
    }, gameState)

    // Restore milestone progress
    if (loaded.achievedMilestones && Array.isArray(loaded.achievedMilestones)) {
      // Use the new method to set milestones
      milestoneSystem.setAchievedMilestones(loaded.achievedMilestones)
    }

    // Restore Galaxy reservations before assigning fallback fighter parking.
    units.forEach(unit => {
      if (unit.type !== 'c5Galaxy' || unit.health <= 0) return
      const airstrip = gameState.buildings.find(building => building.type === 'airstrip' &&
        getBuildingIdentifier(building) === (unit.homeAirstripId ?? unit.airstripId))
      if (!airstrip) return
      if (unit.flightState === 'grounded' || unit.c5GroundOccupancy) setC5ParkingOccupant(airstrip, unit.id)
      else reserveC5ParkingSlots(airstrip, unit.id)
      unit.occupancyRemoved = true
    })

    // Restore F22/F35 airstrip state after all buildings are loaded
    units.forEach(unit => {
      if ((unit.type !== 'f22Raptor' && unit.type !== 'f35') || unit.aircraftDelivery) return

      // For old saves without airstripId, find airstrip by position
      if (!unit.airstripId) {
        const airstrip = gameState.buildings.find(b =>
          b.type === 'airstrip' && b.owner === unit.owner && b.health > 0 &&
          unit.tileX >= b.x && unit.tileX < b.x + b.width &&
          unit.tileY >= b.y && unit.tileY < b.y + b.height
        )
        if (airstrip) {
          unit.airstripId = getBuildingIdentifier(airstrip)
        }
      }

      // Restore runway points from airstrip
      const airstrip = gameState.buildings.find(b => getBuildingIdentifier(b) === unit.airstripId)
      if (airstrip) {
        ensureAirstripOperations(airstrip)
        if (unit.type === 'f22Raptor') {
          unit.runwayPoints = getAirstripRunwayPoints(airstrip)
        }

        // Restore parking slot occupancy and direction for parked airstrip units
        if ((unit.type === 'f22Raptor' && unit.f22State === 'parked') || (unit.type === 'f35' && unit.flightState === 'grounded')) {
          // For old saves without airstripParkingSlotIndex, find nearest parking spot
          if (typeof unit.airstripParkingSlotIndex !== 'number') {
            const spots = getAirstripParkingSpots(airstrip)
            let bestIdx = -1
            let bestDist = Infinity
            spots.forEach((spot, idx) => {
              if (airstrip.f22OccupiedSlotUnitIds[idx]) return
              const dist = Math.hypot(unit.x - spot.worldX, unit.y - spot.worldY)
              if (dist < bestDist) {
                bestDist = dist
                bestIdx = idx
              }
            })
            if (bestIdx >= 0) unit.airstripParkingSlotIndex = bestIdx
          }

          if (typeof unit.airstripParkingSlotIndex === 'number') {
            setAirstripSlotOccupant(airstrip, unit.airstripParkingSlotIndex, unit.id)
            const spots = getAirstripParkingSpots(airstrip)
            const spot = spots[unit.airstripParkingSlotIndex]
            if (spot) {
              unit.direction = spot.facing
              unit.rotation = spot.facing
              if (unit.type === 'f35') {
                unit.x = spot.worldX
                unit.y = spot.worldY
                unit.tileX = spot.x
                unit.tileY = spot.y
              }
            }
          }

          unit.landedHelipadId = unit.airstripId
          unit.helipadTargetId = unit.airstripId
          unit.flightState = 'grounded'
          unit.altitude = 0
          unit.groundedOccupancyApplied = true
          airstrip.landedUnitId = unit.id
        }
      }
    })

    // Re-assign harvesters to refineries after all buildings are loaded
    units.forEach(unit => {
      if (unit.type === 'harvester' && unit.needsRefineryAssignment) {
        // Filter buildings by owner for assignment
        const ownerGameState = {
          buildings: gameState.buildings.filter(b => b.owner === unit.owner)
        }
        assignHarvesterToOptimalRefinery(unit, ownerGameState)
        delete unit.needsRefineryAssignment
      }
    })

    // Sync tech tree with player's existing buildings to enable correct build options
    const gameInstance = getCurrentGame()
    if (gameInstance && gameInstance.productionController) {
      productionQueue.setProductionController(gameInstance.productionController)
      if (typeof gameInstance.productionController.setupAllProductionButtons === 'function') {
        gameInstance.productionController.setupAllProductionButtons()
      }
      gameInstance.productionController.syncTechTreeWithBuildings()
    }

    // Rebuild derived grid rates from the loaded world before restoring its queue clock.
    updatePowerSupply(gameState.buildings, gameState)
    productionQueue.restoreFromSerializableState(loaded.productionQueueState || null)

    prepareLoadedSaveGraphics(gameInstance?.gameLoop, mapRenderer, textureManager, loaded.gameState.mapTopologySheets, Boolean(resumeContext))

    // Auto-start the game after loading
    gameState.gamePaused = Boolean(resumeContext || window.__cfbUpdateHandoff || (saveObj === demoCheckpoint?.save && demoCheckpoint.paused))
    gameState.gameStarted = true

    if (gameInstance && gameInstance.gameLoop && typeof gameInstance.gameLoop.resumeFromPause === 'function') {
      if (!gameState.gamePaused) gameInstance.gameLoop.resumeFromPause()
    }

    // Update pause button to show pause icon since game is now running
    setGamePauseIcon(gameState.gamePaused)

    const speedSlider = document.getElementById('speedMultiplier')
    const speedSliderValue = document.getElementById('speedMultiplierValue')
    if (speedSlider) {
      speedSlider.value = String(gameState.speedMultiplier)
    }
    if (speedSliderValue) {
      speedSliderValue.textContent = `${gameState.speedMultiplier.toFixed(1)}x`
    }

    // Resume production after unpause
    if (!resumeContext) productionQueue.resumeProductionAfterUnpause()

    // Center camera on player's construction yard for missions
    if (key.startsWith(BUILTIN_SAVE_PREFIX)) {
      const gameInstance = getCurrentGame()
      if (gameInstance && typeof gameInstance.centerOnPlayerFactory === 'function') {
        gameInstance.centerOnPlayerFactory()
      }
    }

    if (resumeContext) {
      // This is the explicitly authorized paused restore path. Reconstruct the
      // host's reserved seats before any monitor can deliver remote traffic.
      gameState.partyStates = []
      gameState.multiplayerSession = { localRole: 'host', isRemote: false, alias: null, inviteToken: null, status: 'idle', connectedAt: null }
      const seats = ensureMultiplayerState()
      for (const reservation of resumeContext.seats) {
        if (reservation.released) continue
        const seat = seats.find(item => item.partyId === reservation.partyId)
        if (!seat) throw new Error('Reserved player is absent from the saved world')
        Object.assign(seat, { owner: reservation.partyId, aiActive: false, localAutomationEnabled: false, inviteToken: null, shortCode: null })
      }
      refreshSidebarMultiplayer()
    } else {
      // T017: Regenerate invite tokens and establish new host on save load
      // Stop any existing invite monitors before regenerating
      if (Array.isArray(gameState.partyStates)) {
        gameState.partyStates.forEach(party => {
          stopHostInvite(party.partyId)
        })
      }

      // Clear party states to force fresh regeneration
      gameState.partyStates = []

      // Regenerate all invite tokens - the loader becomes the new host
      regenerateAllInviteTokens().then(() => {
        // Refresh the sidebar UI after tokens are regenerated
        refreshSidebarMultiplayer()
      }).catch(err => {
        window.logger.warn('Failed to regenerate multiplayer tokens on load:', err)
      })

    }

    closeCampaign()
    if (campaign) {
      window.tutorialSystem?.stop?.()
      void waitForSavedGamePreparation().then(async() => {
        const { showLog } = await import('./ui/tideglass.js')
        showLog(startChapter)
      })
    } else if (typeof key === 'string' && key.startsWith(BUILTIN_SAVE_PREFIX)) {
      queueMissionIntro(getBuiltinMissionById(key.slice(BUILTIN_SAVE_PREFIX.length)))
    }

    const notifyLoaded = () => showNotification('Game loaded: ' + (saveObj.label || key) + (topologyMismatch
      ? '. This save uses a different sheet/tag configuration; its saved topology is preserved.'
      : ''))
    if (!resumeContext) {
      if (gameInstance?.gameLoop?.stop) void waitForSavedGamePreparation().then(notifyLoaded)
      else notifyLoaded()
    }
    return true
  }
}

function prepareLoadedSaveGraphics(loop, mapRenderer, textureManager, topologySheets, strict = false) {
  // Keep synchronous state restore for replay and live-update callers. The loop
  // and the loading screen must stay suspended while graphics catches up.
  const previous = saveGraphicsReady
  const ready = withPreparedRendering(async() => {
    await previous.catch(() => {})
    if (saveGraphicsReady !== ready) return
    if (textureManager?.setIntegratedSpriteSheetConfig && gameState.activeSpriteSheetSelections?.length) {
      const { applyIntegratedSpriteSheetRuntime } = await import('./ui/mapEditorControls.js')
      if (saveGraphicsReady !== ready) return
      await applyIntegratedSpriteSheetRuntime(null, { preserveTopology: true, sheetsOverride: topologySheets })
      if (saveGraphicsReady === ready) textureManager.ensureDecorationLayout?.(mapGrid)
    } else {
      await textureManager?.setIntegratedSpriteSheetConfig?.({
        enabled: Boolean(gameState.useIntegratedSpriteSheetMode),
        ...(gameState.activeSpriteSheetSelections?.length === 0 ? { sheets: [] } : {}),
        sheetPath: gameState.activeSpriteSheetPath,
        metadata: gameState.activeSpriteSheetMetadata,
        biomeTag: gameState.activeSpriteSheetBiomeTag
      })
      if (saveGraphicsReady !== ready) return
      mapRenderer?.invalidateAllChunks()
      await publishPreparedRuntimeMap(mapGrid)
    }
    if (saveGraphicsReady === ready) {
      gameState.occupancyMap = initializeOccupancyMap(units, mapGrid, textureManager)
      // Startup restores its map before creating the game loop and prepares the
      // satellite view independently of startup.
      if (loop) prepareSatelliteMinimap(mapGrid)
    }
  }, loop?.stop ? loop : null).catch(error => {
    if (strict) throw error
    window.logger.warn('Failed to prepare restored game graphics:', error)
  })
  saveGraphicsReady = ready
}

export function waitForSavedGamePreparation() {
  return saveGraphicsReady
}

// Dedicated prospective host adapter. It accepts a previously authenticated
// saved-world binding, verifies the normal local save bytes again, and never
// regenerates legacy invite tokens or starts a loaded match automatically.
export async function restoreAuthorizedMultiplayerHost(serializedSave, transfer, status) {
  const { manifest, world } = transfer || {}
  if (!manifest || status?.state !== 'waiting' || status.world !== world || !Array.isArray(status.seats) || await savedWorldFingerprint(serializedSave) !== manifest.saveHash) throw new Error('Invalid authorized host restore')
  const save = decodeSaveObject(serializedSave)
  const source = typeof save.state === 'string' ? JSON.parse(save.state) : save.state
  const playerCount = source?.gameState?.playerCount
  const validParties = new Set(Array.from({ length: Math.max(0, Math.min(4, Number(playerCount) || 0)) }, (_, index) => `player${index + 1}`))
  if (!validParties.has(status.hostParty) || status.seats.some(seat => !validParties.has(seat.partyId) || seat.partyId === status.hostParty) || new Set(status.seats.map(seat => seat.partyId)).size !== status.seats.length) throw new Error('Reserved participants do not match the saved world')
  if (!loadGameFromSaveObject(save, save.label || 'Resumed match', status)) throw new Error('Saved match could not be restored')
  await waitForSavedGamePreparation()
  const mapHash = await hashResumeMapData({ mapTileState: createMapTileStateSnapshot(mapGrid), riverRoute: saveRiverRoute(mapGrid), mapTopologySheets: getCheckpointConfiguration().mapTopologySheets })
  if (!gameState.gamePaused || mapHash !== manifest.mapHash || getSimulationTime(gameState) !== manifest.simulationTime || gameState.gameTime !== manifest.gameTime) throw new Error('Saved map or clock did not prepare exactly; match remains paused')
  return { prepared: true, world, mapHash, simulationTime: manifest.simulationTime, gameTime: manifest.gameTime }
}

// Apply only the authenticated host's verified static map onto a client that
// has already applied the matching paused authoritative snapshot. This does not
// deserialize a host's entire private save or change any combat logic.
export async function prepareAuthorizedMultiplayerGuestMap(verifiedTransfer, appliedSnapshot) {
  const { manifest, world, mapTileState, riverRoute, mapTopologySheets } = verifiedTransfer || {}
  const proof = appliedSnapshot?.resumeWorldProof
  if (!manifest || !proof || proof.world !== world || proof.mapHash !== manifest.mapHash || appliedSnapshot.gamePaused !== true || appliedSnapshot.simulationTime !== manifest.simulationTime || gameState.multiplayerSession?.localRole !== 'client' || !gameState.multiplayerSession.isRemote || !gameState.gamePaused || mapGrid.length !== manifest.height || mapGrid.some(row => row.length !== manifest.width)) throw new Error('No matching paused authorized client world')
  if (await hashResumeMapData({ mapTileState, riverRoute, mapTopologySheets }) !== manifest.mapHash) throw new Error('Authenticated map data changed before preparation')
  const loop = getCurrentGame()?.gameLoop
  await withPreparedRendering(async() => {
    const transaction = beginMapMutationTransaction({ width: manifest.width, height: manifest.height }, { replace: true })
    try {
      restoreStaticMapTiles({ mapTileState }, mapGrid)
      prepareRelief(mapGrid)
      restoreRiverRoute(mapGrid, riverRoute)
    } finally { commitMapMutationTransaction(transaction) }
    gameState.simulationTime = manifest.simulationTime
    gameState.gameTime = manifest.gameTime
    gameState.simulationAccumulator = 0
    prepareLoadedSaveGraphics(loop, getMapRenderer(), getTextureManager(), mapTopologySheets, true)
    await waitForSavedGamePreparation()
  }, loop?.stop ? loop : null)
  const mapHash = await hashResumeMapData({ mapTileState: createMapTileStateSnapshot(mapGrid), riverRoute: saveRiverRoute(mapGrid), mapTopologySheets: getCheckpointConfiguration().mapTopologySheets })
  if (!gameState.gamePaused || mapHash !== manifest.mapHash || getSimulationTime(gameState) !== manifest.simulationTime || gameState.gameTime !== manifest.gameTime) throw new Error('Client exact map or clock preparation did not match; match stays paused')
  return { prepared: true, world, mapHash, simulationTime: manifest.simulationTime, gameTime: manifest.gameTime }
}

export function loadGameFromState(state, label = 'Direct load') {
  if (loadGameFromSaveObject({ label, state }, label)) return waitForSavedGamePreparation()
}

function presentGameLoad(task, { builtin = false, label = '', kicker = null } = {}) {
  const name = String(label || '').replace(/\s+/g, ' ').trim()
  const prefix = builtin ? 'Starting' : 'Loading'
  const fallback = builtin ? 'Starting mission' : 'Loading saved game'
  const detailSource = name ? `${prefix} ${name}` : fallback
  const detail = detailSource.length > 64 ? `${detailSource.slice(0, 61)}...` : detailSource
  return runWithLoadingScreen(async() => {
    const result = await task()
    await waitForSavedGamePreparation()
    return result
  }, {
    phase: builtin ? 'mission' : 'save',
    kicker: kicker || (builtin ? 'MISSION' : 'SAVE FILE'),
    detail,
    progress: null
  }).finally(() => {
    void flushQueuedMissionIntro()
  })
}

// Keep the verified recovery slot intact even on pagehide during a demo.
export async function beginDemoCheckpoint(canStart) {
  if (!__LIVE_UPDATE__ || demoCheckpoint || !canStart()) throw new Error('Demo unavailable')
  const paused = gameState.gamePaused
  gameState.gamePaused = true
  try {
    if (!await prepareForLiveUpdateReload() || !canStart()) throw new Error('Checkpoint unavailable')
    const save = decodeSaveObject(getStoredItem(LAST_GAME_STORAGE_KEY))
    if (typeof save?.state !== 'string') throw new Error('Missing checkpoint')
    demoCheckpoint = { save, paused }
  } catch (error) {
    gameState.gamePaused = paused
    throw error
  }
}

export async function restoreDemoCheckpoint(canRestore) {
  if (!demoCheckpoint) return
  await presentGameLoad(() => {
    if (!canRestore()) throw new Error('Network game active')
    if (!loadGameFromSaveObject(demoCheckpoint.save, LAST_GAME_STORAGE_KEY)) throw new Error('Checkpoint unavailable')
    return waitForSavedGamePreparation()
  }, { label: 'Your game' })
  gameState.gamePaused = demoCheckpoint.paused
  lastPauseState = gameState.gamePaused
  if (!lastPauseState) clearLastGameResumePending()
  demoCheckpoint = null
}

// Direct synthetic scenario load uses the normal save loading screen without
// inserting a named save into the player's save list.
export function loadDevTestScenario(save, canLoad = () => !demoCheckpoint) {
  if (!(import.meta.env.DEV || (typeof __LIVE_UPDATE__ !== 'undefined' && __LIVE_UPDATE__))) return
  if (gameState.multiplayerSession?.isRemote || gameState.partyStates?.some(party => party.partyId !== gameState.humanPlayer && party.owner !== 'AI' && party.lastConnectedAt)) {
    throw new Error('Leave the active multiplayer session before loading a test scenario')
  }
  if (!save || typeof save.label !== 'string' || typeof save.state !== 'string') throw new Error('Invalid scenario save')
  return presentGameLoad(() => {
    if (!canLoad()) throw new Error('Scenario unavailable')
    const preparation = loadGameFromState(save.state, save.label)
    if (!preparation) throw new Error('Scenario save could not be restored')
    return preparation
  }, { label: save.label, kicker: 'TEST SCENARIO' })
}

export function loadGame(key) {
  if (demoCheckpoint) return false
  let saveObj = null

  if (key.startsWith(BUILTIN_SAVE_PREFIX)) {
    const missionId = key.slice(BUILTIN_SAVE_PREFIX.length)
    const mission = getBuiltinMissionById(missionId)
    if (!mission) {
      window.logger.warn('Built-in mission not found:', missionId)
      return
    }
    saveObj = {
      label: mission.label,
      state: mission.state
    }
  } else {
    if (!isGameStorageAvailable()) {
      window.logger.warn('IndexedDB storage is not available, unable to load save:', key)
      return
    }
    const raw = getStoredItem(key)
    if (!raw) {
      window.logger.warn('Save game not found:', key)
      return
    }
    try {
      saveObj = isCompactSave(raw) ? raw : JSON.parse(raw)
    } catch (err) {
      window.logger.warn('Failed to parse saved game metadata:', err)
      return
    }
  }

  if (resumableFeatureEnabled() && !key.startsWith(BUILTIN_SAVE_PREFIX) && key !== LAST_GAME_STORAGE_KEY) {
    const metadata = isCompactSave(saveObj) ? getCompactSaveMetadata(saveObj) : saveObj
    const roster = readSavedMultiplayerRoster(key, metadata?.time)
    if (!confirmFreshLoadForSavedRoster(roster, message => window.confirm(message))) return false
  }
  return loadGameFromSaveObject(saveObj, key)
}

export function deleteGame(key) {
  if (demoCheckpoint) return false
  if (key.startsWith(BUILTIN_SAVE_PREFIX)) {
    window.logger.warn('Built-in missions cannot be deleted:', key)
    return
  }
  if (isGameStorageAvailable()) {
    clearSavedMultiplayerRoster(key)
    void invalidateResumableSaveBinding(key).catch(() => {})
    removeStoredItem(key)
    void refreshStorageEstimateCache()
  }
}

function sanitizeFileSegment(value, fallback) {
  const cleaned = String(value || '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
  return cleaned || fallback
}

function buildExportFilename(label, time, extension = 'json') {
  const safeLabel = sanitizeFileSegment(label, 'save')
  const safeDate = Number.isFinite(time)
    ? new Date(time).toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', 'Z')
    : 'unknown-date'
  return `${safeDate}_${safeLabel}.${extension}`
}

export function exportSaveGame(key) {
  if (!isGameStorageAvailable()) return

  const rawSave = getStoredItem(key)
  if (!rawSave) {
    window.logger.warn('No save found to export for key:', key)
    return
  }

  let saveObj = null
  try {
    saveObj = isCompactSave(rawSave) ? rawSave : JSON.parse(rawSave)
  } catch (err) {
    window.logger.warn('Failed to parse save data for export:', err)
    return
  }

  return downloadSaveObject(saveObj, rawSave)
}

export async function importSaveGameFromFile(file) {
  const importedEntry = await importSaveDataFromFile(file, { persistToIndexedDb: true, includeReplayPayload: true })
  return importedEntry?.type === 'save' ? importedEntry : null
}

function isImportedReplayPayload(importedObj) {
  return Boolean(importedObj)
    && typeof importedObj === 'object'
    && typeof importedObj.baselineState !== 'undefined'
    && Array.isArray(importedObj.commands)
}

function validateImport(input) {
  const state = validateSaveState(input)
  // Run historical migrations before any named save or resume binding changes.
  // Persist the original version so loading still owns the actual migration.
  migrateLiveState(state, state.schemaVersion ?? 1, GAME_STATE_SCHEMA_VERSION)
}

async function importSaveDataFromFile(file, options = {}) {
  const {
    persistToIndexedDb = true,
    includeReplayPayload = true
  } = options
  if (!file || (persistToIndexedDb && !isGameStorageAvailable())) return null

  let importedObj
  let normalizedSave
  let serialized
  try {
    const text = await readSaveText(file)
    const compactText = isCompactSave(text)
    importedObj = compactText ? text : JSON.parse(text)
    if (!compactText && typeof importedObj === 'string') throw new Error('Invalid save root')
    if (isImportedReplayPayload(importedObj)) {
      validateImport(importedObj.baselineState)
    } else {
      if (!isCompactSave(importedObj) && !importedObj?.state) throw new Error('Missing save state')
      normalizedSave = decodeSaveObject(importedObj)
      validateImport(normalizedSave.state)
      const { label, time } = normalizedSave
      if (typeof label !== 'string' || !label.trim() || !Number.isFinite(time)) {
        normalizedSave.label = typeof label === 'string' && label.trim() ? label : `Imported Save ${new Date().toLocaleString()}`
        normalizedSave.time = Number.isFinite(time) ? time : Date.now()
        serialized = JSON.stringify(normalizedSave)
      } else {
        serialized = text
      }
    }
  } catch (err) {
    window.logger.warn('Failed to parse imported file:', err)
    showNotification('Import failed: invalid or unsupported save or replay')
    return null
  }

  if (isImportedReplayPayload(importedObj)) {
    if (!includeReplayPayload) {
      showNotification('Dropped replay files are ignored on map drag/drop. Use Import for replay persistence.')
      return null
    }
    const { importReplayFromObject } = await import('./replaySystem.js')
    const importedReplay = importReplayFromObject(importedObj)
    return importedReplay
      ? { ...importedReplay, type: 'replay' }
      : null
  }

  const saveKey = `${SAVE_STORAGE_KEY_PREFIX}${normalizedSave.label}`
  if (persistToIndexedDb) {
    clearSavedMultiplayerRoster(saveKey)
    await invalidateResumableSaveBinding(saveKey)
    setStoredItem(saveKey, serialized)
    saveQuotaExceeded = false
  }

  return {
    key: saveKey,
    label: normalizedSave.label,
    type: 'save',
    state: normalizedSave.state,
    persisted: persistToIndexedDb
  }
}

export async function importSaveGamesFromFiles(fileList) {
  const files = Array.from(fileList || [])
  if (files.length === 0) return

  const importedEntries = []
  for (const file of files) {
    const importedEntry = await importSaveDataFromFile(file, { persistToIndexedDb: true, includeReplayPayload: true })
    if (importedEntry) {
      importedEntries.push(importedEntry)
    }
  }

  if (importedEntries.length === 0) return

  const importedSaves = importedEntries.filter(entry => entry.type === 'save')
  const importedReplays = importedEntries.filter(entry => entry.type === 'replay')

  if (importedSaves.length > 0) {
    await refreshStorageEstimateCache()
    updateSaveGamesList()
  }

  if (importedReplays.length > 0) {
    const { updateReplayList } = await import('./replaySystem.js')
    updateReplayList()
  }

  if (importedEntries.length === 1) {
    const [singleEntry] = importedEntries
    showNotification(`Imported ${singleEntry.type}: ${singleEntry.label}`)
    if (singleEntry.type === 'replay') {
      const { loadReplay } = await import('./replaySystem.js')
      await presentGameLoad(() => loadReplay(singleEntry.key), {
        label: singleEntry.label,
        kicker: 'REPLAY'
      })
      return
    }

    await presentGameLoad(() => loadGame(singleEntry.key), {
      builtin: String(singleEntry.key || '').startsWith(BUILTIN_SAVE_PREFIX),
      label: singleEntry.label
    })
    return
  }

  const importSummary = []
  if (importedSaves.length > 0) {
    importSummary.push(`${importedSaves.length} save game${importedSaves.length === 1 ? '' : 's'}`)
  }
  if (importedReplays.length > 0) {
    importSummary.push(`${importedReplays.length} replay${importedReplays.length === 1 ? '' : 's'}`)
  }
  showNotification(`Imported ${importSummary.join(' and ')}`)
}

async function loadDroppedFilesWithoutPersisting(fileList) {
  const files = Array.from(fileList || [])
  if (files.length === 0) return

  const loadedSaveEntries = []
  for (const file of files) {
    const importedEntry = await importSaveDataFromFile(file, { persistToIndexedDb: false, includeReplayPayload: false })
    if (importedEntry?.type === 'save' && typeof importedEntry.state === 'string') {
      loadedSaveEntries.push(importedEntry)
    }
  }

  if (loadedSaveEntries.length === 0) return

  const [firstSave] = loadedSaveEntries
  await presentGameLoad(() => {
    loadGameFromState(firstSave.state, firstSave.label)
  }, { label: firstSave.label })

  if (loadedSaveEntries.length === 1) {
    showNotification(`Loaded dropped save without browser storage import: ${firstSave.label}`)
    return
  }

  showNotification(`Loaded ${loadedSaveEntries.length} dropped saves without browser storage import (opened ${firstSave.label})`)
}

export function updateSaveGamesList() {
  const list = document.getElementById('saveGamesList')
  if (!list) return // Early return if element doesn't exist

  hideSaveOverview()
  list.innerHTML = ''
  refreshSaveStoragePendingStatus()
  const saves = getSaveGames()
  const quota = storageEstimateCache || { usage: 0, quota: FALLBACK_STORAGE_QUOTA_BYTES }
  const freeBytes = Math.max(0, (quota.quota || 0) - (quota.usage || 0))
  if (saveQuotaExceeded && canWriteToIndexedDbStorage()) {
    saveQuotaExceeded = false
  }
  const quotaExceededTooltip = 'Save disabled: browser storage quota exceeded. Delete old saves or use direct download.'
  const saveGameBtn = document.getElementById('saveGameBtn')
  if (saveGameBtn) {
    saveGameBtn.disabled = saveQuotaExceeded
    if (saveQuotaExceeded) {
      saveGameBtn.title = quotaExceededTooltip
      saveGameBtn.setAttribute('aria-label', quotaExceededTooltip)
    } else {
      saveGameBtn.title = 'Save Game'
      saveGameBtn.setAttribute('aria-label', 'Save game')
    }
  }

  saves.forEach(save => {
    const li = document.createElement('li')
    li.style.display = 'flex'
    li.style.justifyContent = 'space-between'
    li.style.alignItems = 'center'
    li.style.padding = '2px 0'
    const label = document.createElement('button')
    label.type = 'button'
    label.classList.add('save-game-label-button')
    const subtitleText = save.builtin
      ? ''
      : new Date(save.time).toLocaleString()
    label.textContent = save.label
    if (save.builtin) {
      const badge = document.createElement('span')
      badge.className = 'save-mission-badge'
      badge.textContent = 'MISSION'
      label.appendChild(badge)
    }
    if (subtitleText) {
      const subtitle = document.createElement('small')
      subtitle.textContent = subtitleText
      label.appendChild(subtitle)
    }
    label.style.flex = '1'
    label.title = `Load ${save.label}`
    label.onclick = () => {
      void presentGameLoad(() => loadGame(save.key), {
        builtin: !!save.builtin,
        label: save.label
      })
    }
    li.appendChild(label)
    const detailsButton = document.createElement('button')
    detailsButton.type = 'button'
    detailsButton.className = 'save-overview-button'
    detailsButton.textContent = 'ⓘ'
    detailsButton.setAttribute('aria-label', `Save details: ${save.label}`)
    detailsButton.setAttribute('aria-expanded', 'false')
    li.appendChild(detailsButton)
    attachSaveOverview({
      row: li, label, button: detailsButton, save,
      readSnapshot: () => save.builtin
        ? getBuiltinMissionById(save.key.slice(BUILTIN_SAVE_PREFIX.length))
        : getStoredItem(save.key),
      readStoredSize: save.builtin ? null : async() => {
        await flushGameStorageWrites()
        return getStoredItemSize(save.key)
      },
      compressed: getSelectedExportFormat() === 'compressed',
      freeBytes
    })
    if (!save.builtin) {
      if (resumableFeatureEnabled()) {
        const resumeButton = document.createElement('button')
        resumeButton.type = 'button'
        resumeButton.textContent = 'Resume multiplayer'
        resumeButton.addEventListener('click', async() => {
          resumeButton.disabled = true
          try {
            const raw = getStoredItem(save.key)
            if (!raw) throw new Error('Saved match is unavailable')
            try {
              await presentGameLoad(() => beginResumableHostFromSave(save.key, raw), { label: save.label })
            } catch (error) {
              if (!String(error?.message).includes('no authorized resume binding') && !String(error?.message).includes('(401)')) throw error
              const previous = readSavedMultiplayerRoster(save.key, save.time)
              const selected = window.prompt('No prior secure invitation can be reused. Create new invitations for these guest parties (comma-separated), or cancel:', previous?.seats.map(seat => seat.partyId).join(',') || 'player2')
              if (selected === null) return
              const seats = selected.split(',').map(party => party.trim()).filter(Boolean)
              await presentGameLoad(() => beginResumableHostFromSave(save.key, raw, seats), { label: save.label })
            }
          } catch { showNotification('Could not securely resume the saved multiplayer match. No prior invitation was reactivated.') }
          finally { resumeButton.disabled = false }
        })
        li.appendChild(resumeButton)
      }

      const exportBtn = document.createElement('button')
      const exportFormat = getSelectedExportFormat()
      const name = exportFormat === 'json' ? 'legacy JSON' : exportFormat === 'compact' ? COMPACT_SAVE_FORMAT : 'CFBZ'
      exportBtn.title = `Export save game as ${name}`
      exportBtn.setAttribute('aria-label', 'Export save game')
      exportBtn.classList.add('action-button', 'icon-button')
      exportBtn.style.marginLeft = '6px'
      exportBtn.innerHTML = '<img src="/icons/export.svg" alt="Export" class="button-icon white-icon">'
      exportBtn.onclick = () => exportSaveGame(save.key)?.catch(reportDownloadError)
      li.appendChild(exportBtn)

      const delBtn = document.createElement('button')
      delBtn.textContent = '✗'
      delBtn.title = 'Delete save'
      delBtn.setAttribute('aria-label', 'Delete save game')
      delBtn.classList.add('action-button', 'icon-button')
      delBtn.style.marginLeft = '5px'
      delBtn.onclick = () => { deleteGame(save.key); updateSaveGamesList() }
      li.appendChild(delBtn)
    }
    list.appendChild(li)
  })
}

// Add initialization function to set up event listeners
export function closeCampaign() {
  const dock = document.getElementById('tideglassDock')
  if (dock && !dock.hidden) {
    dock.hidden = true
    if (!window.tutorialSystem?.active) window.tutorialSystem?.clearHighlight?.()
  }
  document.getElementById('tideglass')?.close?.()
}

export async function startChapter(index) {
  if (gameState.multiplayerSession?.isRemote || gameState.partyStates?.some(p => p.partyId !== gameState.humanPlayer && p.owner !== 'AI' && p.lastConnectedAt)) {
    showNotification('Leave multiplayer before starting Tideglass.')
    return
  }
  closeCampaign()
  const chapter = chapters[index]
  try {
    await presentGameLoad(async() => {
      const { readChapter } = await import('./missions/tideglassAssets.js')
      if (!loadGameFromSaveObject(readChapter(chapter.id), BUILTIN_SAVE_PREFIX + chapter.id)) throw new Error('Chapter could not load')
    }, { builtin: true, label: chapter.title })
  } catch (error) {
    window.logger.warn(error)
    showNotification('Unable to open chapter. Retry from Save/Load.')
  }
}

export function initMapSaveFileDropHandlers() {
  const gameCanvas = document.getElementById('gameCanvas')
  if (!gameCanvas || mapFileDropListenersAttached) return

  mapFileDropListenersAttached = true

  const isFileDragEvent = (event) => {
    const transferTypes = event?.dataTransfer?.types
    if (!transferTypes) return false
    return Array.from(transferTypes).includes('Files')
  }

  const isPointInsideCanvas = (event) => {
    if (!gameCanvas) return false
    const rect = gameCanvas.getBoundingClientRect()
    const clientX = Number.isFinite(event?.clientX) ? event.clientX : -1
    const clientY = Number.isFinite(event?.clientY) ? event.clientY : -1
    return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
  }

  document.addEventListener('dragover', (event) => {
    if (!isFileDragEvent(event)) return
    if (!isPointInsideCanvas(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }, true)

  document.addEventListener('drop', async(event) => {
    if (!isFileDragEvent(event)) return
    if (!isPointInsideCanvas(event)) return
    event.preventDefault()
    event.stopPropagation()
    const files = Array.from(event.dataTransfer?.files || [])
    if (files.length === 0) return
    await loadDroppedFilesWithoutPersisting(files)
  }, true)

  gameCanvas.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.files?.length) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  })

  gameCanvas.addEventListener('drop', async(event) => {
    if (!event.dataTransfer?.files?.length) return
    event.preventDefault()
    event.stopPropagation()
    const files = Array.from(event.dataTransfer.files)
    await loadDroppedFilesWithoutPersisting(files)
  })
}

export function initSaveGameSystem() {
  const campaignButton = document.getElementById('tideglassOpen')
  if (campaignButton) campaignButton.onclick = async() => {
    if (document.getElementById('mobileSidebarModal')?.getAttribute('aria-hidden') === 'false') document.getElementById('mobileSidebarModalClose')?.click()
    const { showChapters } = await import('./ui/tideglass.js')
    showChapters(startChapter)
  }
  const saveGameBtn = document.getElementById('saveGameBtn')
  const downloadSaveBtn = document.getElementById('downloadSaveBtn')
  const importSaveBtn = document.getElementById('importSaveBtn')
  const importSaveInput = document.getElementById('importSaveInput')
  const saveLabelInput = document.getElementById('saveLabelInput')
  const saveFileFormatSelect = document.getElementById('saveFileFormatSelect')

  if (saveFileFormatSelect) {
    saveFileFormatSelect.value = getStoredItem(SAVE_EXPORT_FORMAT_STORAGE_KEY) || 'compressed'
    saveFileFormatSelect.addEventListener('change', () => {
      setStoredItem(SAVE_EXPORT_FORMAT_STORAGE_KEY, saveFileFormatSelect.value)
      updateSaveGamesList()
    })
  }
  initSaveGameEditor({ onSaved: updateSaveGamesList })

  // Helper to perform the save action
  const performSave = async() => {
    if (saveQuotaExceeded) {
      showNotification('Save blocked: browser storage quota is exceeded. Delete a save or use direct download/export.')
      return
    }

    const label = document.getElementById('saveLabelInput').value.trim()
    try {
      await saveGame(label)
      if (resumableFeatureEnabled()) await waitForResumableSaveBinding()
      await refreshStorageEstimateCache()
      updateSaveGamesList()
      showNotification('Game saved as: ' + (label || 'Unnamed'))
    } catch (err) {
      if (isQuotaExceededError(err)) {
        saveQuotaExceeded = true
        await refreshStorageEstimateCache()
        updateSaveGamesList()
        showNotification('Save failed: browser storage is full. Use Download Save, or export/delete saves then drag save files onto the map to load.', 7000)
        return
      }
      throw err
    }
  }

  if (saveGameBtn) {
    saveGameBtn.addEventListener('click', () => {
      void performSave()
    })
  }

  if (downloadSaveBtn) {
    downloadSaveBtn.addEventListener('click', async() => {
      const label = document.getElementById('saveLabelInput').value.trim()
      try {
        await exportCurrentGameToFile(label || 'Unnamed')
        showNotification('Save download requested. If blocked, choose legacy JSON and retry.')
      } catch (error) {
        reportDownloadError(error)
      }
    })
  }

  if (importSaveBtn && importSaveInput) {
    importSaveBtn.addEventListener('click', () => {
      importSaveInput.click()
    })
    importSaveInput.addEventListener('change', async() => {
      const files = Array.from(importSaveInput.files || [])
      importSaveInput.value = ''
      await importSaveGamesFromFiles(files)
    })
  }

  initMapSaveFileDropHandlers()

  // Allow saving by pressing Enter in the input field
  if (saveLabelInput) {
    saveLabelInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        void performSave()
      }
    })
  }

  // Initial population of save games list
  void refreshStorageEstimateCache().then(() => {
    saveQuotaExceeded = false
    updateSaveGamesList()
  })
}

export function initLastGameRecovery() {
  void preparePeriodicCheckpointMap()
  startLastGameAutoSaveLoop()
  startPauseWatcher()
  setupLifecycleSaves()
}

export function finishLiveUpdateRecovery() {
  clearLastGameResumePending()
}

export function maybeResumeLastPausedGame() {
  if (!isGameStorageAvailable()) return false

  let shouldResume = false

  try {
    shouldResume = getStoredItem(LAST_GAME_RESUME_FLAG_KEY) === 'true'
  } catch (err) {
    window.logger.warn('Failed to read auto-resume flag for last game:', err)
    return false
  }

  let hasLastGame = false
  try {
    hasLastGame = hasStoredItem(LAST_GAME_STORAGE_KEY)
  } catch (err) {
    window.logger.warn('Failed to read last game checkpoint:', err)
    return false
  }

  if (shouldResume && hasLastGame) {
    // Check if the saved game was already over (don't auto-resume finished games)
    try {
      const raw = getStoredItem(LAST_GAME_STORAGE_KEY)
      if (raw) {
        const saveObj = decodeSaveObject(raw)
        if (saveObj?.state) {
          const stateString = typeof saveObj.state === 'string' ? saveObj.state : JSON.stringify(saveObj.state)
          const loaded = JSON.parse(stateString)
          if (loaded?.gameState?.gameOver) {
            window.logger('Not auto-resuming - saved game was already finished')
            clearLastGameResumePending()
            return false
          }
        }
      }
    } catch (err) {
      window.logger.warn('Failed to check saved game state:', err)
    }

    if (loadGame(LAST_GAME_STORAGE_KEY) !== true) return false
    if (!window.__cfbUpdateHandoff) clearLastGameResumePending()
    showNotification('Resumed your last paused game automatically')
    return true
  }

  if (shouldResume && !hasLastGame) {
    clearLastGameResumePending()
  }

  return false
}

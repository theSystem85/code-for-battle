import { setGamePauseIcon } from '../ui/pauseButtonIcon.js'
import { newMapFlattening, flattening, landLevelBound } from './landRelief.js'
import { createScopedProductionLedger } from './scopedProductionLedger.js'
import { createCivilianOrbitalHoldings } from './civilianOrbitalPayloads.js'
import { resetOrbitalPurchaseRuntime } from './orbitalPurchaseRuntime.js'
import { getResumableHostProof } from '../network/resumableContext.js'
import { canHostProposeRound, runHostRoundChange } from '../network/roundTransition.js'
import { createDiplomacy } from './diplomacy.js'
import { showUpdateRecovery } from '../pwa/updateRecovery.js'
import { preloadRemainingPreparedSprites } from '../rendering/prepared/preparedSpritePipeline.js'
import { clearPathCache } from './pathCache.js'
import { clearFlowFields } from './flowField.js'
import { computeMapTopologyFingerprint, topologyChangesAllowed } from './mapTopology.js'
import { setTopologyRegenerator } from '../ui/mapEditorControls.js'
import { DECORATION_SETTINGS, normalizeDecorationSettings } from './decorationSettings.js'
import { bindDecorationCountInputs } from '../ui/decorationCountSync.js'
// Core game orchestration extracted from main.js
import { setupInputHandlers, setRenderScheduler, selectedUnits } from '../inputHandler.js'
import { unitCosts, initializeOccupancyMap, rebuildOccupancyMapWithTextures } from '../units.js'
import { gameState, STARTING_BUILDING_TYPES } from '../gameState.js'
import { buildingData } from '../data/buildingData.js'
import { initializeNewMatchAmmoEconomy } from './ammoProduction/simulation.js'
import { updatePowerSupply } from '../buildings.js'
import { productionQueue } from '../productionQueue.js'
// FEAT-dacf90eb0ea04068ba06db44f771563c: inject the local production queue into the
// display-only own-party JEV economy info panel (kept outside that module to avoid
// a selectionManager → productionQueue → main → inputHandler import cycle).
import { hideJevEconomyInfoPanel, setJevEconomyProductionSource } from '../ui/jevEconomyInfoPanel.js'
import {
  TILE_SIZE,
  MAP_TILES_X,
  MAP_TILES_Y,
  MIN_MAP_TILES,
  DEFAULT_MAP_TILES_X,
  DEFAULT_MAP_TILES_Y,
  ORE_SPREAD_INTERVAL,
  ORE_SPREAD_ENABLED,
  setOreSpreadInterval,
  setOreSpreadEnabled,
  DESKTOP_EDGE_AUTOSCROLL_ENABLED,
  setDesktopEdgeAutoscrollEnabled,
  setMapDimensions
} from '../config.js'
import { initSettingsModal, openSettingsModal } from '../ui/settingsModal.js'
import { initSidebarMultiplayer, refreshSidebarMultiplayer } from '../ui/sidebarMultiplayer.js'
import { initAiPartySync } from '../network/aiPartySync.js'
import { setProductionControllerRef } from '../network/gameCommandSync.js'
import { initFactories } from '../factories.js'
import { initializeGameAssets, generateMap as generateMapFromSetup, cleanupOreFromBuildings } from '../gameSetup.js'
import { chapterIndex } from '../missions/tideglass.js'
import { startChapter, closeCampaign, initMapSaveFileDropHandlers, initSaveGameSystem, initLastGameRecovery, maybeResumeLastPausedGame, finishLiveUpdateRecovery, persistLastGameCheckpoint, waitForSavedGamePreparation } from '../saveGame.js'
import { initReplaySystem } from '../replaySystem.js'
import { showNotification } from '../ui/notifications.js'
import { resetAttackDirections } from '../ai/enemyStrategies.js'
import { getTextureManager, preloadTileTextures, getMapRenderer, publishPreparedRuntimeMap, prepareSatelliteMinimap, setSatelliteMinimapEnabled } from '../rendering.js'
import { withPreparedRendering } from '../rendering/prepared/runtimeGraphicsPreparation.js'
import { milestoneSystem } from '../game/milestoneSystem.js'
import { updateDangerZoneMaps } from '../game/dangerZoneMap.js'
import { APP_VERSION } from '../version.js'
import versionInfo from '../version.json' with { type: 'json' }
import { initializeShadowOfWar, updateShadowOfWar } from '../game/shadowOfWar.js'
import { initSpatialQuadtree } from '../game/spatialQuadtree.js'
import { setMapEditorRenderScheduler, setMapEditorProductionController, deactivateMapEditMode } from '../mapEditor.js'
import { attachBenchmarkButton } from '../benchmark/benchmarkRunner.js'
import { getPlayableViewportWidth, getPlayableViewportHeight } from '../utils/layoutMetrics.js'
import { initMapEditorControls } from '../ui/mapEditorControls.js'
import { bindSidebarAccordions } from '../ui/sidebarAccordion.js'
import { bindBuildGridResize } from '../ui/buildGridResize.js'
import { initializeSessionRNG } from '../network/deterministicRandom.js'
import { resetHarvesterRuntimeState } from './harvesterLogic.js'
import { clearTransientMapTraces } from './mapTraceReset.js'
import { explosions as hostExplosions } from '../logic.js'


const TILE_LENGTH_METERS = 10

function formatMapKilometers(tiles) {
  const km = (sanitizeMapDimension(tiles, DEFAULT_MAP_TILES_X) * TILE_LENGTH_METERS) / 1000
  return `${Number.isInteger(km) ? km.toFixed(0) : km.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}km`
}

function estimateMinimumSaveBytes(widthTiles, heightTiles) {
  const width = sanitizeMapDimension(widthTiles, DEFAULT_MAP_TILES_X)
  const height = sanitizeMapDimension(heightTiles, DEFAULT_MAP_TILES_Y)
  const tileCount = width * height
  const mapGridTypes = Array.from({ length: height }, () => Array.from({ length: width }, () => 'land'))
  return new TextEncoder().encode(JSON.stringify({
    gameState: { mapTilesX: width, mapTilesY: height },
    units: [],
    buildings: [],
    mapGridTypes,
    mapTileState: [],
    orePositions: []
  })).length + Math.ceil(tileCount * 0.15)
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

function updateMapDimensionLabelsAndSaveEstimate() {
  const widthInput = document.getElementById('mapWidthTiles')
  const heightInput = document.getElementById('mapHeightTiles')
  const widthLabel = document.querySelector('label[for="mapWidthTiles"]')
  const heightLabel = document.querySelector('label[for="mapHeightTiles"]')
  const saveEstimate = document.getElementById('mapSaveMinimumEstimate')
  const width = widthInput ? sanitizeMapDimension(widthInput.value, DEFAULT_MAP_TILES_X) : DEFAULT_MAP_TILES_X
  const height = heightInput ? sanitizeMapDimension(heightInput.value, DEFAULT_MAP_TILES_Y) : DEFAULT_MAP_TILES_Y
  if (widthLabel) widthLabel.textContent = `Width (${formatMapKilometers(width)})`
  if (heightLabel) heightLabel.textContent = `Height (${formatMapKilometers(height)})`
  if (saveEstimate) {
    saveEstimate.textContent = `Minimum save memory for ${width}×${height}: ${formatBytes(estimateMinimumSaveBytes(width, height))} without units and decals.`
  }
}

function initializeDeterministicGameSession(seed, state = gameState) {
  const sessionSeed = [
    seed || state.mapSeed || '1',
    state.mapTilesX || DEFAULT_MAP_TILES_X,
    state.mapTilesY || DEFAULT_MAP_TILES_Y,
    state.playerCount || 2,
    Number.isFinite(state.mapOreFieldCount) ? state.mapOreFieldCount : 8,
    Number.isFinite(state.mapOreTotalValue) ? state.mapOreTotalValue : 64000
  ].join(':') + sulfurSessionSeedSuffix(state)

  initializeSessionRNG(sessionSeed, true)
}
import { sanitizeSeed } from '../utils/seedUtils.js'
import { initTutorialSystem } from '../ui/tutorialSystem.js'
import { initUserDocs } from '../ui/userDocs.js'
import { initReleaseNotes } from '../ui/releaseNotes.js'
import { CanvasManager } from '../rendering/canvasManager.js'
import { ProductionController } from '../ui/productionController.js'
import { EventHandlers } from '../ui/eventHandlers.js'
import { GameLoop } from '../game/gameLoop.js'
import { setupMinimapHandlers } from '../ui/minimap.js'
import { addPowerIndicator } from '../ui/energyBar.js'
import { addMoneyIndicator } from '../ui/moneyBar.js'
import { initPerkStarChip } from '../ui/perks/perkStarChip.js'
import { getAutomationPerkMode, resetPerkState } from '../perks/perkState.js'
import { closeMobileSidebarModal, isMobileSidebarModalVisible } from '../ui/mobileLayout.js'
import { resetLlmUsage } from '../ai/llmUsage.js'
import { terminateAllSounds } from '../sound.js'
import { runMeasuredTask, scheduleAfterNextPaint, scheduleIdleTask } from '../startupScheduler.js'
import { bootMark } from '../ui/bootTiming.js'
import { beginBootProgress, getBootProgress, waitForBootPhase } from '../ui/bootProgress.js'
import { stopBootProgressPaint } from '../ui/loadingScreen.js'
import {
  hideLoadingScreen,
  runWithLoadingScreen,
  showLoadingScreen,
  updateLoadingScreen,
  waitForLoadingPaint
} from '../ui/loadingScreen.js'
import { UnitRenderer } from '../rendering/unitRenderer.js'
import { preloadRocketTankImage } from '../rendering/rocketTankImageRenderer.js'
import { getStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'
import { createMapSettingsApplyController } from '../ui/mapSettingsApply.js'
import { sanitizeSulfurSeedCount, sanitizeSulfurDepositQuantity, sulfurSessionSeedSuffix } from './ammoProduction/sulfur.js'
import {
  beginMapMutationTransaction,
  commitMapMutationTransaction
} from '../rendering/prepared/mapMutationNotifier.js'

export const MAP_SEED_STORAGE_KEY = 'rts-map-seed'
export const PLAYER_COUNT_STORAGE_KEY = 'rts-player-count'
export const ORE_FIELD_COUNT_STORAGE_KEY = 'rts-ore-field-count'
export const ORE_TOTAL_VALUE_STORAGE_KEY = 'rts-ore-total-value'
export const SULFUR_SEED_COUNT_STORAGE_KEY = 'rts-sulfur-seed-count'
export const SULFUR_DEPOSIT_QUANTITY_STORAGE_KEY = 'rts-sulfur-deposit-quantity'
export const ORE_SPREAD_INTERVAL_STORAGE_KEY = 'rts-ore-spread-interval-ms'
export const START_MONEY_STORAGE_KEY = 'rts-start-money'
const MAP_WATER_PERCENT_STORAGE_KEY = 'rts-map-water-percent'
const MAP_ROCK_PERCENT_STORAGE_KEY = 'rts-map-rock-percent'
const MAP_SHORE_NORTH_STORAGE_KEY = 'rts-map-shore-north'
const MAP_SHORE_WEST_STORAGE_KEY = 'rts-map-shore-west'
const MAP_SHORE_EAST_STORAGE_KEY = 'rts-map-shore-east'
const MAP_SHORE_SOUTH_STORAGE_KEY = 'rts-map-shore-south'
const MAP_CENTER_LAKE_STORAGE_KEY = 'rts-map-center-lake'
const MAP_RIVER_STORAGE_KEY = 'rts-map-river'
const MAP_LAND_MAX_LEVEL_STORAGE_KEY = 'rts-map-land-max-level'
const MAP_LAND_DEEP_LEVEL_STORAGE_KEY = 'rts-map-land-deep-level'
const MAP_BIOME_STORAGE_KEY = 'rts-integrated-spritesheet-biome'
const MAP_BIOME_REGION_COUNT_STORAGE_KEY = 'rts-map-biome-region-count'
const MAP_BIOME_DISTRIBUTION_STORAGE_KEY = 'rts-map-biome-distribution'
const MAP_BIOME_WEIGHTS_STORAGE_KEY = 'rts-map-biome-weights'
const MAP_SHORELINE_WIDTH_STORAGE_KEY = 'rts-map-shoreline-width'
const MAP_BIOME_TRANSITION_PIXELS_STORAGE_KEY = 'rts-map-biome-transition-pixels'
const MAP_SNOW_ON_PLATEAUS_STORAGE_KEY = 'rts-map-snow-on-plateaus'
export const MAP_WIDTH_TILES_STORAGE_KEY = 'rts-map-width-tiles'
export const MAP_HEIGHT_TILES_STORAGE_KEY = 'rts-map-height-tiles'
const SHADOW_OF_WAR_STORAGE_KEY = 'rts-shadow-of-war-enabled'
const DESKTOP_EDGE_AUTOSCROLL_STORAGE_KEY = 'rts-desktop-edge-autoscroll-enabled'
const SELECTION_HUD_MODE_STORAGE_KEY = 'rts-selection-hud-mode'
const SELECTION_HUD_BAR_THICKNESS_STORAGE_KEY = 'rts-selection-hud-bar-thickness'
const SPEED_MULTIPLIER_STORAGE_KEY = 'rts-game-speed-multiplier'

function persistSetting(key, value, label) {
  try {
    setStoredItem(key, value.toString())
  } catch (error) {
    window.logger.warn(`Failed to save ${label} to IndexedDB:`, error)
  }
}

function sanitizeMapDimension(value, fallback) {
  const parsed = parseInt(value, 10)
  if (Number.isFinite(parsed)) {
    return Math.max(MIN_MAP_TILES, parsed)
  }
  return Math.max(MIN_MAP_TILES, Number.isFinite(fallback) ? Math.floor(fallback) : MIN_MAP_TILES)
}

function sanitizeOreFieldCount(value) {
  const parsed = parseInt(value, 10)
  if (Number.isFinite(parsed)) {
    return Math.max(0, Math.min(24, parsed))
  }
  const fallback = Number.isFinite(gameState.mapOreFieldCount) ? gameState.mapOreFieldCount : 8
  return Math.max(0, Math.min(24, Math.floor(fallback)))
}

function sanitizeStartMoney(value) {
  const parsed = parseInt(value, 10)
  const step = 1000
  if (Number.isFinite(parsed)) {
    return Math.floor(Math.max(0, Math.min(5000000, parsed)) / step) * step
  }
  const fallback = Number.isFinite(gameState.startMoney) ? gameState.startMoney : 20000
  return Math.floor(Math.max(0, Math.min(5000000, fallback)) / step) * step
}

function sanitizeOreTotalValue(value) {
  const parsed = parseInt(value, 10)
  const step = 1000
  if (Number.isFinite(parsed)) {
    return Math.floor(Math.max(0, Math.min(5000000, parsed)) / step) * step
  }
  const fallback = Number.isFinite(gameState.mapOreTotalValue) ? gameState.mapOreTotalValue : 64000
  return Math.floor(Math.max(0, Math.min(5000000, fallback)) / step) * step
}

function sulfurInputValue(value) {
  return value === null || value === undefined ? '' : String(value)
}

function readSulfurSettingsFromInputs() {
  const seedInput = document.getElementById('mapSulfurSeedCount')
  const quantityInput = document.getElementById('mapSulfurDepositQuantity')
  return {
    seedCount: seedInput ? sanitizeSulfurSeedCount(seedInput.value) : sanitizeSulfurSeedCount(gameState.mapSulfurSeedCount),
    depositQuantity: quantityInput ? sanitizeSulfurDepositQuantity(quantityInput.value) : sanitizeSulfurDepositQuantity(gameState.mapSulfurDepositQuantity)
  }
}

function writeSulfurSettingsToInputs(seedCount, depositQuantity) {
  const seedInput = document.getElementById('mapSulfurSeedCount')
  const quantityInput = document.getElementById('mapSulfurDepositQuantity')
  if (seedInput) seedInput.value = sulfurInputValue(sanitizeSulfurSeedCount(seedCount))
  if (quantityInput) quantityInput.value = sulfurInputValue(sanitizeSulfurDepositQuantity(depositQuantity))
}

function sanitizeOreSpreadIntervalMs(value, fallback = ORE_SPREAD_INTERVAL) {
  const parsed = parseInt(value, 10)
  if (Number.isFinite(parsed)) {
    return Math.max(1000, Math.min(3600000, parsed))
  }

  const safeFallback = Number.isFinite(fallback) ? Math.floor(fallback) : ORE_SPREAD_INTERVAL
  return Math.max(1000, Math.min(3600000, safeFallback))
}

function sanitizeOreSpreadIntervalSeconds(value, fallbackMs = ORE_SPREAD_INTERVAL) {
  const parsed = parseInt(value, 10)
  if (Number.isFinite(parsed)) {
    return Math.max(1, Math.min(3600, parsed))
  }

  return Math.max(1, Math.min(3600, Math.round(sanitizeOreSpreadIntervalMs(fallbackMs) / 1000)))
}

function sanitizeTerrainPercent(value, fallback) {
  const parsed = parseInt(value, 10)
  if (Number.isFinite(parsed)) {
    return Math.max(0, Math.min(50, parsed))
  }
  return Math.max(0, Math.min(50, Number.isFinite(fallback) ? Math.floor(fallback) : 10))
}

function sanitizeBiomeWeight(value, fallback = 25) {
  const parsed = parseInt(value, 10)
  return Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : Math.max(0, Math.min(100, fallback))
}

function sanitizeBiomeRegionCount(value, fallback = 4) {
  const parsed = parseInt(value, 10)
  return Number.isFinite(parsed) ? Math.max(1, Math.min(64, parsed)) : Math.max(1, Math.min(64, fallback))
}

function sanitizeShorelineWidth(value, fallback = 2) {
  const parsed = parseInt(value, 10)
  return Number.isFinite(parsed) ? Math.max(0, Math.min(12, parsed)) : Math.max(0, Math.min(12, fallback))
}
function sanitizeTransitionPixels(value, fallback = 8) {
  const parsed = parseInt(value, 10)
  return Number.isFinite(parsed) ? Math.max(1, Math.min(64, parsed)) : Math.max(1, Math.min(64, fallback))
}

function sanitizeBiomeDistribution(value) {
  return ['vertical', 'horizontal', 'corners', 'random'].includes(value) ? value : 'random'
}

function parseStoredBoolean(value, fallback = false) {
  if (value === 'true') return true
  if (value === 'false') return false
  return fallback
}

function normalizeTerrainPercents(waterPercent, rockPercent, changedField = null) {
  let nextWater = sanitizeTerrainPercent(waterPercent, 10)
  let nextRock = sanitizeTerrainPercent(rockPercent, 10)

  if (nextWater + nextRock <= 50) {
    return { waterPercent: nextWater, rockPercent: nextRock }
  }

  if (changedField === 'water') {
    nextRock = Math.max(0, 50 - nextWater)
    return { waterPercent: nextWater, rockPercent: nextRock }
  }
  if (changedField === 'rock') {
    nextWater = Math.max(0, 50 - nextRock)
    return { waterPercent: nextWater, rockPercent: nextRock }
  }

  // Fallback for restored values: preserve relative split while honoring 50% cap.
  const total = nextWater + nextRock
  if (total <= 0) {
    return { waterPercent: 0, rockPercent: 0 }
  }
  nextWater = Math.round((nextWater / total) * 50)
  nextRock = 50 - nextWater
  return { waterPercent: nextWater, rockPercent: nextRock }
}

function sanitizeSelectionHudBarThickness(value, fallback = 4) {
  const parsed = parseInt(value, 10)
  if (Number.isFinite(parsed)) {
    return Math.max(1, Math.min(8, parsed))
  }

  const safeFallback = Number.isFinite(fallback) ? Math.floor(fallback) : 4
  return Math.max(1, Math.min(8, safeFallback))
}

function sanitizeSpeedMultiplier(value, fallback = 1) {
  const parsed = Number.parseFloat(value)
  if (Number.isFinite(parsed)) {
    return Math.max(0.5, Math.min(5, parsed))
  }

  return Number.isFinite(fallback) ? Math.max(0.5, Math.min(5, fallback)) : 1
}

function parseStartupMapOverrides() {
  if (typeof window === 'undefined') {
    return null
  }

  const params = new URLSearchParams(window.location.search || '')
  const rawSeed = params.get('seed')
  const rawSize = params.get('size') || params.get('mapSize')
  const rawWidth = params.get('width') || params.get('mapWidth')
  const rawHeight = params.get('height') || params.get('mapHeight')
  const rawPlayers = params.get('players') || params.get('playerCount')
  const rawOreFields = params.get('oreFields') || params.get('oreFieldCount')
  const rawSulfurSeeds = params.get('sulfurSeeds') || params.get('sulfurSeedCount')
  const rawSulfurQuantity = params.get('sulfurQuantity') || params.get('sulfurDepositQuantity')

  const hasAnyOverride = rawSeed !== null || rawSize !== null || rawWidth !== null || rawHeight !== null || rawPlayers !== null || rawOreFields !== null || rawSulfurSeeds !== null || rawSulfurQuantity !== null
  if (!hasAnyOverride) {
    return null
  }

  let width = null
  let height = null
  if (rawSize !== null) {
    const size = sanitizeMapDimension(rawSize, DEFAULT_MAP_TILES_X)
    width = size
    height = size
  }

  if (rawWidth !== null) {
    width = sanitizeMapDimension(rawWidth, width ?? DEFAULT_MAP_TILES_X)
  }

  if (rawHeight !== null) {
    height = sanitizeMapDimension(rawHeight, height ?? DEFAULT_MAP_TILES_Y)
  }

  let playerCount = null
  if (rawPlayers !== null) {
    const parsedPlayers = parseInt(rawPlayers, 10)
    if (Number.isFinite(parsedPlayers) && parsedPlayers >= 2 && parsedPlayers <= 4) {
      playerCount = parsedPlayers
    }
  }

  let oreFieldCount = null
  if (rawOreFields !== null) {
    const parsedOreFields = parseInt(rawOreFields, 10)
    if (Number.isFinite(parsedOreFields)) {
      oreFieldCount = Math.max(0, Math.min(24, parsedOreFields))
    }
  }

  return {
    seed: rawSeed !== null ? resolveMapSeed(rawSeed) : null,
    width,
    height,
    playerCount,
    oreFieldCount,
    sulfurSeedCount: rawSulfurSeeds !== null ? sanitizeSulfurSeedCount(rawSulfurSeeds) : undefined,
    sulfurDepositQuantity: rawSulfurQuantity !== null ? sanitizeSulfurDepositQuantity(rawSulfurQuantity) : undefined
  }
}

const startupMapOverrides = parseStartupMapOverrides()

function loadPersistedSettings() {
  const decorationParams = new URLSearchParams(window.location.search)
  const decorationValues = {}
  for (const key of Object.keys(DECORATION_SETTINGS)) {
    decorationValues[key] = decorationParams.get(key) ?? getStoredItem(`rts-${key}`) ?? gameState[key]
  }
  Object.assign(gameState, normalizeDecorationSettings(decorationValues))
  for (const key of Object.keys(DECORATION_SETTINGS)) {
    const input = document.getElementById(key)
    if (input) input.value = gameState[key]
  }
  const mapOverrides = startupMapOverrides
  try {
    const seedInput = document.getElementById('mapSeed')
    const storedSeed = getStoredItem(MAP_SEED_STORAGE_KEY)
    if (seedInput && mapOverrides?.seed) {
      seedInput.value = mapOverrides.seed
    } else if (seedInput && storedSeed !== null) {
      seedInput.value = storedSeed
    }
  } catch (e) {
    window.logger.warn('Failed to load map seed from IndexedDB:', e)
  }

  const widthInput = document.getElementById('mapWidthTiles')
  const heightInput = document.getElementById('mapHeightTiles')
  let widthTiles = DEFAULT_MAP_TILES_X
  let heightTiles = DEFAULT_MAP_TILES_Y

  try {
    const storedWidth = getStoredItem(MAP_WIDTH_TILES_STORAGE_KEY)
    if (storedWidth !== null) {
      widthTiles = sanitizeMapDimension(storedWidth, DEFAULT_MAP_TILES_X)
    }
  } catch (e) {
    window.logger.warn('Failed to load map width from IndexedDB:', e)
  }

  try {
    const storedHeight = getStoredItem(MAP_HEIGHT_TILES_STORAGE_KEY)
    if (storedHeight !== null) {
      heightTiles = sanitizeMapDimension(storedHeight, DEFAULT_MAP_TILES_Y)
    }
  } catch (e) {
    window.logger.warn('Failed to load map height from IndexedDB:', e)
  }

  if (widthInput) {
    widthInput.value = widthTiles
  }
  if (heightInput) {
    heightInput.value = heightTiles
  }

  if (mapOverrides?.width !== null && mapOverrides?.width !== undefined) {
    widthTiles = mapOverrides.width
    if (widthInput) {
      widthInput.value = widthTiles
    }
  }

  if (mapOverrides?.height !== null && mapOverrides?.height !== undefined) {
    heightTiles = mapOverrides.height
    if (heightInput) {
      heightInput.value = heightTiles
    }
  }
  updateMapDimensionLabelsAndSaveEstimate()

  const { width, height } = setMapDimensions(widthTiles, heightTiles)
  gameState.mapTilesX = width
  gameState.mapTilesY = height

  if (!mapOverrides?.width && !mapOverrides?.height) {
    persistSetting(MAP_WIDTH_TILES_STORAGE_KEY, width, 'map width')
    persistSetting(MAP_HEIGHT_TILES_STORAGE_KEY, height, 'map height')
  }

  try {
    const playerInput = document.getElementById('playerCount')
    const storedCount = getStoredItem(PLAYER_COUNT_STORAGE_KEY)
    if (playerInput && mapOverrides?.playerCount) {
      playerInput.value = mapOverrides.playerCount
      gameState.playerCount = mapOverrides.playerCount
    } else if (playerInput && storedCount !== null) {
      const parsed = parseInt(storedCount)
      if (!isNaN(parsed) && parsed >= 2 && parsed <= 4) {
        playerInput.value = parsed
        gameState.playerCount = parsed
      }
    }
  } catch (e) {
    window.logger.warn('Failed to load player count from IndexedDB:', e)
  }

  try {
    const oreFieldInput = document.getElementById('mapOreFieldCount')
    const oreTotalValueInput = document.getElementById('mapOreTotalValue')
    const oreSpreadIntervalInput = document.getElementById('mapOreSpreadIntervalSeconds')
    const startMoneyInput = document.getElementById('startMoney')
    const storedStartMoney = getStoredItem(START_MONEY_STORAGE_KEY)
    if (startMoneyInput && storedStartMoney !== null) {
      gameState.startMoney = sanitizeStartMoney(storedStartMoney)
      startMoneyInput.value = gameState.startMoney
      gameState.money = gameState.startMoney
    } else if (startMoneyInput) {
      gameState.startMoney = sanitizeStartMoney(gameState.startMoney)
      startMoneyInput.value = gameState.startMoney
    }
    const storedOreFields = getStoredItem(ORE_FIELD_COUNT_STORAGE_KEY)
    const storedOreTotalValue = getStoredItem(ORE_TOTAL_VALUE_STORAGE_KEY)
    const storedOreSpreadInterval = getStoredItem(ORE_SPREAD_INTERVAL_STORAGE_KEY)
    const storedSulfurSeeds = mapOverrides && mapOverrides.sulfurSeedCount !== undefined
      ? mapOverrides.sulfurSeedCount
      : getStoredItem(SULFUR_SEED_COUNT_STORAGE_KEY)
    const storedSulfurQuantity = mapOverrides && mapOverrides.sulfurDepositQuantity !== undefined
      ? mapOverrides.sulfurDepositQuantity
      : getStoredItem(SULFUR_DEPOSIT_QUANTITY_STORAGE_KEY)
    gameState.mapSulfurSeedCount = storedSulfurSeeds === null ? null : sanitizeSulfurSeedCount(storedSulfurSeeds)
    gameState.mapSulfurDepositQuantity = storedSulfurQuantity === null ? null : sanitizeSulfurDepositQuantity(storedSulfurQuantity)
    writeSulfurSettingsToInputs(gameState.mapSulfurSeedCount, gameState.mapSulfurDepositQuantity)

    // TEST-8c8ccd970e6349d5a15baa4288fece14: a URL may explicitly request zero fields.
    if (oreFieldInput && Number.isInteger(mapOverrides?.oreFieldCount)) {
      const sanitized = sanitizeOreFieldCount(mapOverrides.oreFieldCount)
      oreFieldInput.value = sanitized
      gameState.mapOreFieldCount = sanitized
    } else if (oreFieldInput && storedOreFields !== null) {
      const sanitized = sanitizeOreFieldCount(storedOreFields)
      oreFieldInput.value = sanitized
      gameState.mapOreFieldCount = sanitized
    } else if (oreFieldInput) {
      const sanitized = sanitizeOreFieldCount(gameState.mapOreFieldCount)
      oreFieldInput.value = sanitized
      gameState.mapOreFieldCount = sanitized
    }

    if (oreTotalValueInput && storedOreTotalValue !== null) {
      const sanitizedTotal = sanitizeOreTotalValue(storedOreTotalValue)
      oreTotalValueInput.value = sanitizedTotal
      gameState.mapOreTotalValue = sanitizedTotal
    } else if (oreTotalValueInput) {
      const sanitizedTotal = sanitizeOreTotalValue(gameState.mapOreTotalValue)
      oreTotalValueInput.value = sanitizedTotal
      gameState.mapOreTotalValue = sanitizedTotal
    }

    if (storedOreSpreadInterval !== null) {
      setOreSpreadInterval(sanitizeOreSpreadIntervalMs(storedOreSpreadInterval))
    }
    if (oreSpreadIntervalInput) {
      oreSpreadIntervalInput.min = 1
      oreSpreadIntervalInput.max = 3600
      oreSpreadIntervalInput.step = 1
      oreSpreadIntervalInput.value = sanitizeOreSpreadIntervalSeconds(oreSpreadIntervalInput.value || null, ORE_SPREAD_INTERVAL)
    }
  } catch (e) {
    window.logger.warn('Failed to load ore map settings from IndexedDB:', e)
  }

  try {
    const waterInput = document.getElementById('mapWaterPercent')
    const rockInput = document.getElementById('mapRockPercent')
    const shoreNorthCheckbox = document.getElementById('mapShoreNorthCheckbox')
    const shoreWestCheckbox = document.getElementById('mapShoreWestCheckbox')
    const shoreEastCheckbox = document.getElementById('mapShoreEastCheckbox')
    const shoreSouthCheckbox = document.getElementById('mapShoreSouthCheckbox')
    const centerLakeCheckbox = document.getElementById('mapCenterLakeCheckbox')
    const riverCheckbox = document.getElementById('mapRiverCheckbox')
    const flatInput = document.getElementById('mapLandFlattening')
    gameState.mapLandFlattening = newMapFlattening(getStoredItem('mapLandFlattening'))
    if (flatInput) flatInput.value = gameState.mapLandFlattening
    gameState.mapLandMaxLevel = landLevelBound(getStoredItem(MAP_LAND_MAX_LEVEL_STORAGE_KEY))
    gameState.mapLandDeepLevel = landLevelBound(getStoredItem(MAP_LAND_DEEP_LEVEL_STORAGE_KEY))
    const maxLevelInput = document.getElementById('mapLandMaxLevel')
    const deepLevelInput = document.getElementById('mapLandDeepLevel')
    if (maxLevelInput) maxLevelInput.value = gameState.mapLandMaxLevel
    if (deepLevelInput) deepLevelInput.value = gameState.mapLandDeepLevel
    const storedWater = getStoredItem(MAP_WATER_PERCENT_STORAGE_KEY)
    const storedRock = getStoredItem(MAP_ROCK_PERCENT_STORAGE_KEY)
    const storedShoreNorth = getStoredItem(MAP_SHORE_NORTH_STORAGE_KEY)
    const storedShoreWest = getStoredItem(MAP_SHORE_WEST_STORAGE_KEY)
    const storedShoreEast = getStoredItem(MAP_SHORE_EAST_STORAGE_KEY)
    const storedShoreSouth = getStoredItem(MAP_SHORE_SOUTH_STORAGE_KEY)
    const storedCenterLake = getStoredItem(MAP_CENTER_LAKE_STORAGE_KEY)
    const storedRiver = getStoredItem(MAP_RIVER_STORAGE_KEY)

    const normalizedTerrain = normalizeTerrainPercents(
      sanitizeTerrainPercent(storedWater, gameState.mapWaterPercent),
      sanitizeTerrainPercent(storedRock, gameState.mapRockPercent)
    )
    const waterPercent = normalizedTerrain.waterPercent
    const rockPercent = normalizedTerrain.rockPercent
    gameState.mapWaterPercent = waterPercent
    gameState.mapRockPercent = rockPercent
    gameState.mapShoreNorth = parseStoredBoolean(storedShoreNorth, gameState.mapShoreNorth)
    gameState.mapShoreWest = parseStoredBoolean(storedShoreWest, gameState.mapShoreWest)
    gameState.mapShoreEast = parseStoredBoolean(storedShoreEast, gameState.mapShoreEast)
    gameState.mapShoreSouth = parseStoredBoolean(storedShoreSouth, gameState.mapShoreSouth)
    gameState.mapCenterLake = parseStoredBoolean(storedCenterLake, gameState.mapCenterLake)
    gameState.mapRiver = parseStoredBoolean(storedRiver, gameState.mapRiver)

    if (waterInput) waterInput.value = waterPercent
    if (rockInput) rockInput.value = rockPercent
    if (shoreNorthCheckbox) shoreNorthCheckbox.checked = gameState.mapShoreNorth
    if (shoreWestCheckbox) shoreWestCheckbox.checked = gameState.mapShoreWest
    if (shoreEastCheckbox) shoreEastCheckbox.checked = gameState.mapShoreEast
    if (shoreSouthCheckbox) shoreSouthCheckbox.checked = gameState.mapShoreSouth
    if (centerLakeCheckbox) centerLakeCheckbox.checked = gameState.mapCenterLake
    if (riverCheckbox) riverCheckbox.checked = gameState.mapRiver
  } catch (e) {
    window.logger.warn('Failed to load terrain map settings from IndexedDB:', e)
  }

  try {
    const biomeSelect = document.getElementById('integratedSpriteSheetBiomeSelect')
    const regionCountInput = document.getElementById('mapBiomeRegionCount')
    const distributionSelect = document.getElementById('mapBiomeDistribution')
    const snowOnPlateausCheckbox = document.getElementById('mapSnowOnPlateausCheckbox')
    const storedBiome = getStoredItem(MAP_BIOME_STORAGE_KEY)
    const storedRegionCount = getStoredItem(MAP_BIOME_REGION_COUNT_STORAGE_KEY)
    const storedDistribution = getStoredItem(MAP_BIOME_DISTRIBUTION_STORAGE_KEY)
    const storedWeights = getStoredItem(MAP_BIOME_WEIGHTS_STORAGE_KEY)
    const storedShorelineWidth = getStoredItem(MAP_SHORELINE_WIDTH_STORAGE_KEY)
    const storedTransitionPixels = getStoredItem(MAP_BIOME_TRANSITION_PIXELS_STORAGE_KEY)
    const storedSnowOnPlateaus = getStoredItem(MAP_SNOW_ON_PLATEAUS_STORAGE_KEY)
    const validBiomes = ['soil', 'sand', 'grass', 'snow', 'mixed']
    gameState.activeSpriteSheetBiomeTag = validBiomes.includes(storedBiome) ? storedBiome : (validBiomes.includes(gameState.activeSpriteSheetBiomeTag) ? gameState.activeSpriteSheetBiomeTag : 'grass')
    gameState.mapBiomeRegionCount = sanitizeBiomeRegionCount(storedRegionCount, gameState.mapBiomeRegionCount)
    gameState.mapBiomeDistribution = sanitizeBiomeDistribution(storedDistribution || gameState.mapBiomeDistribution)
    gameState.mapShorelineWidth = sanitizeShorelineWidth(storedShorelineWidth, gameState.mapShorelineWidth)
    gameState.mapBiomeTransitionPixels = sanitizeTransitionPixels(storedTransitionPixels, gameState.mapBiomeTransitionPixels)
    try {
      const parsedWeights = storedWeights ? JSON.parse(storedWeights) : gameState.mapBiomeWeights
      gameState.mapBiomeWeights = Object.fromEntries(['grass', 'soil', 'sand', 'snow'].map(biome => [biome, sanitizeBiomeWeight(parsedWeights?.[biome], gameState.mapBiomeWeights?.[biome])]))
    } catch {
      gameState.mapBiomeWeights = { grass: 25, soil: 25, sand: 25, snow: 25 }
    }
    gameState.mapSnowOnPlateaus = parseStoredBoolean(storedSnowOnPlateaus, gameState.mapSnowOnPlateaus)
    if (biomeSelect) biomeSelect.value = gameState.activeSpriteSheetBiomeTag
    if (regionCountInput) regionCountInput.value = gameState.mapBiomeRegionCount
    if (distributionSelect) distributionSelect.value = gameState.mapBiomeDistribution
    const shorelineWidthInput = document.getElementById('mapShorelineWidth')
    if (shorelineWidthInput) shorelineWidthInput.value = gameState.mapShorelineWidth
    const transitionPixelsInput = document.getElementById('mapBiomeTransitionPixels')
    if (transitionPixelsInput) transitionPixelsInput.value = gameState.mapBiomeTransitionPixels
    if (snowOnPlateausCheckbox) snowOnPlateausCheckbox.checked = gameState.mapSnowOnPlateaus
    for (const biome of ['grass', 'soil', 'sand', 'snow']) {
      const input = document.getElementById(`mapBiome${biome[0].toUpperCase()}${biome.slice(1)}Weight`)
      if (input) input.value = gameState.mapBiomeWeights[biome]
    }
  } catch (e) {
    window.logger.warn('Failed to load biome map settings from IndexedDB:', e)
  }

  try {
    const storedShadowSetting = getStoredItem(SHADOW_OF_WAR_STORAGE_KEY)
    if (storedShadowSetting !== null) {
      gameState.shadowOfWarEnabled = storedShadowSetting === 'true'
    } else {
      gameState.shadowOfWarEnabled = false
    }
  } catch (e) {
    window.logger.warn('Failed to load shadow of war setting from IndexedDB:', e)
  }

  try {
    const storedEdgeScrollSetting = getStoredItem(DESKTOP_EDGE_AUTOSCROLL_STORAGE_KEY)
    if (storedEdgeScrollSetting !== null) {
      setDesktopEdgeAutoscrollEnabled(storedEdgeScrollSetting === 'true')
    }
  } catch (e) {
    window.logger.warn('Failed to load desktop edge auto-scroll setting from IndexedDB:', e)
  }

  try {
    const storedSelectionHudMode = getStoredItem(SELECTION_HUD_MODE_STORAGE_KEY)
    if (storedSelectionHudMode === 'legacy' || storedSelectionHudMode === 'modern' || storedSelectionHudMode === 'modern-no-border' || storedSelectionHudMode === 'modern-donut') {
      gameState.selectionHudMode = storedSelectionHudMode
    }
  } catch (e) {
    window.logger.warn('Failed to load selection HUD mode from IndexedDB:', e)
  }

  try {
    const storedSelectionHudBarThickness = getStoredItem(SELECTION_HUD_BAR_THICKNESS_STORAGE_KEY)
    if (storedSelectionHudBarThickness !== null) {
      gameState.selectionHudBarThickness = sanitizeSelectionHudBarThickness(storedSelectionHudBarThickness, gameState.selectionHudBarThickness)
    }
  } catch (e) {
    window.logger.warn('Failed to load selection HUD bar thickness from IndexedDB:', e)
  }

  try {
    const storedSpeedMultiplier = getStoredItem(SPEED_MULTIPLIER_STORAGE_KEY)
    if (storedSpeedMultiplier !== null) {
      gameState.speedMultiplier = sanitizeSpeedMultiplier(storedSpeedMultiplier, gameState.speedMultiplier)
    } else {
      gameState.speedMultiplier = sanitizeSpeedMultiplier(gameState.speedMultiplier, 1)
    }
  } catch (e) {
    window.logger.warn('Failed to load game speed from IndexedDB:', e)
  }
}

function resolveMapSeed(rawSeed) {
  const { value } = sanitizeSeed(rawSeed, { allowRandomKeyword: true })
  return value.toString()
}

let allAssetsLoaded = false
let gameInstance = null

function getCurrentGame() {
  return gameInstance
}

class Game {
  constructor() {
    this.canvasManager = new CanvasManager()
    this.productionController = new ProductionController()

    setProductionControllerRef(this.productionController)

    gameInstance = this

    // Expose gameState to window for E2E testing
    window.gameState = gameState

    this.startupReady = this.initializeGame()
  }

  async initializeGame() {
    if (!getBootProgress()) beginBootProgress()
    const boot = getBootProgress()
    const session = showLoadingScreen({
      phase: boot?.phaseId || 'boot',
      kicker: 'Patrick Beyer Software',
      detail: boot?.detail || 'Initializing systems',
      progress: boot?.sample() ?? 0.04
    })

    try {
      await runMeasuredTask('startup:initialize-game', async() => {
        bootMark('assets-start')
        boot?.start('assets')
        await this.loadAssets()
        boot?.finish('assets')
        bootMark('assets-end')

        // Apply persisted sheets before world generation; the first fingerprint
        // records the initial configuration without regenerating a running map.
        await initMapEditorControls()

        boot?.start('map')
        await waitForLoadingPaint()
        bootMark('map-start')
        const terrainPromise = this.setupGameWorld()
        // Rendering before the prepared generation finishes can invalidate its
        // in-flight pages and silently leave the streaming path active.
        await terrainPromise
        bootMark('map-end')
        boot?.finish('map')

        boot?.start('systems')
        await waitForLoadingPaint()
        bootMark('systems-start')
        this.setupUI()
        try {
          await this.setupAutoSaveResume()
        } catch (error) {
          if (window.__cfbUpdateHandoff) throw error
          window.logger.warn('Failed to restore the saved battle during startup', error)
        }
        bootMark('systems-end')
        boot?.finish('systems')

        boot?.start('present')
        await waitForLoadingPaint()
        this.startGameLoop()
        await waitForBootPhase('present')

        stopBootProgressPaint()
        prepareSatelliteMinimap(mapGrid)
        boot?.finishAll()
        updateLoadingScreen({
          phase: 'ready',
          detail: 'Forces deployed',
          progress: 1
        }, session)
        await waitForLoadingPaint()
        bootMark('loading-screen-ready')
      })
      hideLoadingScreen(session)
      if (window.__cfbUpdateHandoff) {
        // The restored battle has rendered while paused; reveal it and resume
        // only after boot has prepared its assets and GPU resources.
        finishLiveUpdateRecovery()
        window.__cfbUpdateHandoff = false
        document.getElementById('gameUpdateFrame')?.remove()
        gameState.gamePaused = Boolean(this.keepPausedAfterUpdate)
        if (!gameState.gamePaused) this.gameLoop?.resumeFromPause()
      }
      scheduleIdleTask('startup:offline-assets', () => window.dispatchEvent(new CustomEvent('game-playable')))
      preloadRemainingPreparedSprites([...gameState.availableUnitTypes, 'harvester', 'lightTank', 'tankV1'])
      import('../story/storyIntroBoot.js').then(({ mountStoryIntroReplay, maybeAutoPlayStoryIntro }) => {
        mountStoryIntroReplay()
        maybeAutoPlayStoryIntro()
      }).catch(error => window.logger?.warn?.('Story intro unavailable', error))
      this.setupDeferredStartupTasks()
    } catch (error) {
      if (!showUpdateRecovery(error)) window.__cfbUpdateHandoff = false
      stopBootProgressPaint()
      updateLoadingScreen({
        phase: 'error',
        detail: 'Startup failed. Reload the page to try again.',
        progress: null
      }, session)
      console.error('Game startup failed', error)
      throw error
    }
  }

  async loadAssets(onProgress) {
    return new Promise((resolve, reject) => {
      initializeGameAssets((error) => {
        if (error) {
          reject(error)
          return
        }
        allAssetsLoaded = true

        preloadTileTextures(() => {
          window.logger('Textures loaded, rebuilding occupancy map...')
          const newOccupancyMap = rebuildOccupancyMapWithTextures(units, mapGrid, getTextureManager())
          if (newOccupancyMap) {
            gameState.occupancyMap = newOccupancyMap
            window.logger('Occupancy map updated with impassable grass tiles')
          }
        })

        resolve()
      }, (fraction) => {
        if (typeof onProgress === 'function') onProgress(fraction)
      })
    })
  }

  setupGameWorld() {
    hideJevEconomyInfoPanel()
    initializeNewMatchAmmoEconomy(gameState)
    gameState.scopedProductionLedger = createScopedProductionLedger(gameState.humanPlayer)
    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
    // fresh civilian orbital owned-counts ledger for this match.
    gameState.civilianOrbitalHoldings = createCivilianOrbitalHoldings(gameState.humanPlayer)
    resetOrbitalPurchaseRuntime(gameState)
    deactivateMapEditMode()
    gameState.gameStarted = true

    const mapOverrides = startupMapOverrides
    const seedInput = document.getElementById('mapSeed')
    const seed = resolveMapSeed(mapOverrides?.seed || (seedInput ? seedInput.value : gameState.mapSeed || '4'))

    if (seedInput && mapOverrides?.seed) {
      seedInput.value = seed
    }

    if (mapOverrides?.width || mapOverrides?.height) {
      const resolvedWidth = mapOverrides?.width || gameState.mapTilesX || MAP_TILES_X
      const resolvedHeight = mapOverrides?.height || gameState.mapTilesY || MAP_TILES_Y
      setMapDimensions(resolvedWidth, resolvedHeight)
      gameState.mapTilesX = resolvedWidth
      gameState.mapTilesY = resolvedHeight
    }

    if (mapOverrides?.playerCount) {
      gameState.playerCount = mapOverrides.playerCount
      const playerCountInput = document.getElementById('playerCount')
      if (playerCountInput) {
        playerCountInput.value = mapOverrides.playerCount
      }
    }

    gameState.mapSeed = seed
    const mapLifecycleTransaction = beginMapMutationTransaction(
      { width: MAP_TILES_X, height: MAP_TILES_Y },
      { replace: true }
    )
    try {
      generateMapFromSetup(seed, mapGrid, MAP_TILES_X, MAP_TILES_Y)
      initializeDeterministicGameSession(seed)

      gameState.mapTilesX = MAP_TILES_X
      gameState.mapTilesY = MAP_TILES_Y
      gameState.lastOreUpdate = 0

      initFactories(factories, mapGrid)
      gameState.buildings.push(...factories)

      initializeShadowOfWar(gameState, mapGrid)
      updateShadowOfWar(gameState, units, mapGrid, factories)

      cleanupOreFromBuildings(mapGrid, gameState.buildings, factories)
    } finally {
      commitMapMutationTransaction(mapLifecycleTransaction)
    }
    const terrainPromise = publishPreparedRuntimeMap(mapGrid)
    updatePowerSupply(gameState.buildings, gameState)

    factories.forEach(factory => {
      factory.rallyPoint = null
      factory.selected = false
    })

    gameState.buildings.forEach(building => {
      if (building.type === 'vehicleFactory') {
        building.rallyPoint = null
      }
    })

    resetAttackDirections()

    this.centerOnPlayerFactory()

    setupInputHandlers(units, factories, mapGrid)
    setJevEconomyProductionSource(() => productionQueue)

    units.forEach(unit => {
      if (unit.type !== 'harvester') {
        unit.level = unit.level || 0
        unit.experience = unit.experience || 0
        unit.baseCost = unit.baseCost || unitCosts[unit.type] || 1000
      }
    })

    gameState.occupancyMap = initializeOccupancyMap(units, mapGrid, getTextureManager())

    initSpatialQuadtree(MAP_TILES_X * TILE_SIZE, MAP_TILES_Y * TILE_SIZE)

    // IMP-e4bb4bd188af45a6bcf46e104bb52804 Build each player’s initial danger map once.
    updateDangerZoneMaps(gameState)
    updateShadowOfWar(gameState, units, mapGrid, factories)
    return terrainPromise
  }

  centerOnPlayerFactory() {
    const humanPlayer = gameState.humanPlayer || 'player1'
    const playerFactory = factories.find(f => f.id === humanPlayer) || factories.find(f => f.id === 'player')
    if (playerFactory) {
      const factoryPixelX = playerFactory.x * TILE_SIZE
      const factoryPixelY = playerFactory.y * TILE_SIZE

      const gameCanvas = this.canvasManager.getGameCanvas()
      const logicalCanvasWidth = getPlayableViewportWidth(gameCanvas)
      const logicalCanvasHeight = getPlayableViewportHeight(gameCanvas)

      gameState.scrollOffset.x = Math.max(0, Math.min(
        factoryPixelX - logicalCanvasWidth / 2,
        MAP_TILES_X * TILE_SIZE - logicalCanvasWidth
      ))
      gameState.scrollOffset.y = Math.max(0, Math.min(
        factoryPixelY - logicalCanvasHeight / 2,
        MAP_TILES_Y * TILE_SIZE - logicalCanvasHeight
      ))
    }
  }

  setupUI() {
    const moneyEl = document.getElementById('money')
    document.getElementById('gameTime')
    document.getElementById('wins')
    document.getElementById('losses')
    const sidebar = document.getElementById('sidebar')

    const startBtn = document.getElementById('startBtn')
    if (startBtn) {
      startBtn.style.display = 'none'
    }
    sidebar.style.backgroundColor = '#333'
    sidebar.style.color = '#fff'

    addPowerIndicator()
    addMoneyIndicator()
    initPerkStarChip()

    this.setupSpeedControl()
    this.setupMapShuffle()
    this.setupMapSettings()
    this.productionController.initProductionTabs()
    this.productionController.setupAllProductionButtons()

    this.eventHandlers = new EventHandlers(
      this.canvasManager,
      factories,
      units,
      mapGrid,
      moneyEl,
      this
    )
    this.eventHandlers.setProductionController(this.productionController)

    setupMinimapHandlers(this.canvasManager.getGameCanvas(), enabled => {
      setSatelliteMinimapEnabled(enabled)
      this.gameLoop?.requestRender()
    })

    gameState.gamePaused = false

    setGamePauseIcon(false)
    initMapSaveFileDropHandlers()
  }


  setupDeferredStartupTasks() {
    scheduleAfterNextPaint('startup:after-paint-ui', () => {
      initTutorialSystem()
      initUserDocs()
      initReleaseNotes({ onVisibilityChange: visible => {
        this.releaseNotesVisible = visible
        this.gameLoop?.setBattlefieldCovered(visible)
      } })
      initSidebarMultiplayer()
      initAiPartySync()
    })

    scheduleIdleTask('startup:idle-settings-and-save', () => {
      initSettingsModal()
      attachBenchmarkButton()
      initSaveGameSystem()
      initReplaySystem()
    })
  }

  async setupAutoSaveResume() {
    initLastGameRecovery()
    const resumed = maybeResumeLastPausedGame()
    if (window.__cfbUpdateHandoff && !resumed) throw new Error('The update could not restore the saved game')
    if (resumed) {
      await waitForSavedGamePreparation()
      // Only a completed checkpoint restore can confirm a live update.
      this.restoredCheckpoint = true
      try {
        const handoff = JSON.parse(window.sessionStorage.getItem('cfb-live-update-applied') || 'null')
        this.keepPausedAfterUpdate = handoff?.commit === versionInfo.commit && handoff.wasPaused
        if (this.keepPausedAfterUpdate) gameState.gamePaused = true
      } catch { /* Session metadata is optional. */ }
    }
  }

  setupSpeedControl() {
    const speedMultiplier = document.getElementById('speedMultiplier')
    const speedMultiplierValue = document.getElementById('speedMultiplierValue')
    if (speedMultiplier) {
      const syncSpeedUi = (value) => {
        speedMultiplier.value = String(value)
        if (speedMultiplierValue) {
          speedMultiplierValue.textContent = `${value.toFixed(1)}x`
        }
      }

      syncSpeedUi(gameState.speedMultiplier)
      const applySpeed = (e) => {
        const value = parseFloat(e.target.value)
        if (value >= 0.5 && value <= 5) {
          gameState.speedMultiplier = value
          syncSpeedUi(value)
          persistSetting(SPEED_MULTIPLIER_STORAGE_KEY, value, 'game speed')
          persistLastGameCheckpoint('speed-change')
        } else {
          syncSpeedUi(gameState.speedMultiplier)
        }
      }
      speedMultiplier.addEventListener('change', applySpeed)
      speedMultiplier.addEventListener('input', applySpeed)
    }
  }

  setupPlayerCountControl() {
    const playerCountInput = document.getElementById('playerCount')
    if (playerCountInput) {
      playerCountInput.value = gameState.playerCount || 2
      playerCountInput.addEventListener('change', (e) => {
        if (getResumableHostProof() || canHostProposeRound()) {
          e.target.value = gameState.playerCount || 2
          showNotification('Keep the same player count while clients are connected.')
          return
        }
        const value = parseInt(e.target.value)
        if (value >= 2 && value <= 4) {
          gameState.playerCount = value
          persistSetting(PLAYER_COUNT_STORAGE_KEY, value, 'player count')
          const oreFieldInput = document.getElementById('mapOreFieldCount')
          if (oreFieldInput) {
            oreFieldInput.min = 0
            const sanitizedOreCount = sanitizeOreFieldCount(oreFieldInput.value)
            oreFieldInput.value = sanitizedOreCount
            gameState.mapOreFieldCount = sanitizedOreCount
            persistSetting(ORE_FIELD_COUNT_STORAGE_KEY, sanitizedOreCount, 'ore field count')
          }
          refreshSidebarMultiplayer()
        } else {
          e.target.value = gameState.playerCount || 2
        }
      })
    }
  }

  setupMapShuffle() {
    setTopologyRegenerator(async() => {
      const wasStarted = gameState.gameStarted
      const wasPaused = gameState.gamePaused
      // The sheet-change lifecycle owns the loading screen and loop suspension.
      await this.resetGameWithNewMap(gameState.mapSeed, { preserveCamera: true })
      if (!wasStarted) {
        gameState.gameStarted = false
        gameState.gamePaused = true
      } else {
        gameState.gamePaused = wasPaused
      }
      refreshSidebarMultiplayer()
    })
    const seedInput = document.getElementById('mapSeed')
    const playerCountInput = document.getElementById('playerCount')
    const mapWidthInput = document.getElementById('mapWidthTiles')
    const mapHeightInput = document.getElementById('mapHeightTiles')
    const oreFieldInput = document.getElementById('mapOreFieldCount')
    const oreTotalValueInput = document.getElementById('mapOreTotalValue')
    const oreSpreadIntervalInput = document.getElementById('mapOreSpreadIntervalSeconds')
    const startMoneyInput = document.getElementById('startMoney')
    const waterPercentInput = document.getElementById('mapWaterPercent')
    const flatInput = document.getElementById('mapLandFlattening')
    const maxLevelInput = document.getElementById('mapLandMaxLevel')
    const deepLevelInput = document.getElementById('mapLandDeepLevel')
    const flatValue = document.getElementById('landFlatValue')
    const showFlat = () => {
      if (flatInput && flatValue) flatValue.textContent = flatInput.value + '%'
    }
    flatInput?.addEventListener('input', showFlat)
    showFlat()
    const rockPercentInput = document.getElementById('mapRockPercent')
    const shoreNorthCheckbox = document.getElementById('mapShoreNorthCheckbox')
    const shoreWestCheckbox = document.getElementById('mapShoreWestCheckbox')
    const shoreEastCheckbox = document.getElementById('mapShoreEastCheckbox')
    const shoreSouthCheckbox = document.getElementById('mapShoreSouthCheckbox')
    const centerLakeCheckbox = document.getElementById('mapCenterLakeCheckbox')
    const riverCheckbox = document.getElementById('mapRiverCheckbox')
    const biomeSelect = document.getElementById('integratedSpriteSheetBiomeSelect')
    const biomeRegionCountInput = document.getElementById('mapBiomeRegionCount')
    const biomeDistributionSelect = document.getElementById('mapBiomeDistribution')
    const shorelineWidthInput = document.getElementById('mapShorelineWidth')
    const transitionPixelsInput = document.getElementById('mapBiomeTransitionPixels')
    const snowOnPlateausCheckbox = document.getElementById('mapSnowOnPlateausCheckbox')
    const biomeWeightInputs = Object.fromEntries(['grass', 'soil', 'sand', 'snow'].map(biome => [
      biome,
      document.getElementById(`mapBiome${biome[0].toUpperCase()}${biome.slice(1)}Weight`)
    ]))

    const applyMapSettingsAndRegenerate = async(changedField = null, rematch = false) => {
      if (getResumableHostProof()) { showNotification('Save this match and use the explicit saved-match resume controls.'); return false }
      if (!rematch && canHostProposeRound()) return runHostRoundChange(() => applyMapSettingsAndRegenerate(changedField, true))
      if (!rematch && !topologyChangesAllowed(gameState)) {
        showNotification('Map settings are controlled by the host before the match starts.')
        return false
      }
      const values = {}
      for (const key of Object.keys(DECORATION_SETTINGS)) values[key] = document.getElementById(key)?.value ?? gameState[key]
      Object.assign(gameState, normalizeDecorationSettings(values))
      for (const key of Object.keys(DECORATION_SETTINGS)) {
        const input = document.getElementById(key)
        if (input) input.value = gameState[key]
        persistSetting(`rts-${key}`, gameState[key], key)
      }
      const seed = seedInput ? seedInput.value || '1' : '1'
      const widthTiles = mapWidthInput ? sanitizeMapDimension(mapWidthInput.value, MAP_TILES_X) : MAP_TILES_X
      const heightTiles = mapHeightInput ? sanitizeMapDimension(mapHeightInput.value, MAP_TILES_Y) : MAP_TILES_Y
      const playerCount = playerCountInput ? parseInt(playerCountInput.value, 10) : (gameState.playerCount || 2)
      const oreFieldCount = oreFieldInput
        ? sanitizeOreFieldCount(oreFieldInput.value)
        : sanitizeOreFieldCount(gameState.mapOreFieldCount)
      const oreTotalValue = oreTotalValueInput
        ? sanitizeOreTotalValue(oreTotalValueInput.value)
        : sanitizeOreTotalValue(gameState.mapOreTotalValue)
      const startMoney = startMoneyInput ? sanitizeStartMoney(startMoneyInput.value) : sanitizeStartMoney(gameState.startMoney)
      const sulfurSettings = readSulfurSettingsFromInputs()
      const rawWaterPercent = waterPercentInput
        ? sanitizeTerrainPercent(waterPercentInput.value, gameState.mapWaterPercent)
        : sanitizeTerrainPercent(gameState.mapWaterPercent, 10)
      const rawRockPercent = rockPercentInput
        ? sanitizeTerrainPercent(rockPercentInput.value, gameState.mapRockPercent)
        : sanitizeTerrainPercent(gameState.mapRockPercent, 10)
      const normalizedTerrain = normalizeTerrainPercents(rawWaterPercent, rawRockPercent, changedField)
      const waterPercent = normalizedTerrain.waterPercent
      const rockPercent = normalizedTerrain.rockPercent
      const shoreNorth = !!shoreNorthCheckbox?.checked
      const shoreWest = !!shoreWestCheckbox?.checked
      const shoreEast = !!shoreEastCheckbox?.checked
      const shoreSouth = !!shoreSouthCheckbox?.checked
      const centerLake = !!centerLakeCheckbox?.checked
      const river = !!riverCheckbox?.checked
      const biome = ['soil', 'sand', 'grass', 'snow', 'mixed'].includes(biomeSelect?.value) ? biomeSelect.value : 'grass'
      const biomeRegionCount = sanitizeBiomeRegionCount(biomeRegionCountInput?.value, gameState.mapBiomeRegionCount)
      const biomeDistribution = sanitizeBiomeDistribution(biomeDistributionSelect?.value)
      const shorelineWidth = sanitizeShorelineWidth(shorelineWidthInput?.value, gameState.mapShorelineWidth)
      const transitionPixels = sanitizeTransitionPixels(transitionPixelsInput?.value, gameState.mapBiomeTransitionPixels)
      const biomeWeights = Object.fromEntries(Object.entries(biomeWeightInputs).map(([name, input]) => [
        name,
        sanitizeBiomeWeight(input?.value, gameState.mapBiomeWeights?.[name])
      ]))
      if (!Object.values(biomeWeights).some(weight => weight > 0)) biomeWeights.grass = 100
      const snowOnPlateaus = snowOnPlateausCheckbox?.checked ?? gameState.mapSnowOnPlateaus

      if (mapWidthInput) mapWidthInput.value = widthTiles
      if (mapHeightInput) mapHeightInput.value = heightTiles
      updateMapDimensionLabelsAndSaveEstimate()
      if (playerCountInput) playerCountInput.value = Number.isFinite(playerCount) ? Math.max(2, Math.min(4, playerCount)) : (gameState.playerCount || 2)
      if (oreFieldInput) {
        oreFieldInput.min = 0
        oreFieldInput.max = 24
        oreFieldInput.value = oreFieldCount
      }
      if (oreTotalValueInput) {
        oreTotalValueInput.min = 0
        oreTotalValueInput.step = 1000
        oreTotalValueInput.max = 5000000
        oreTotalValueInput.value = oreTotalValue
      }
      if (startMoneyInput) {
        startMoneyInput.min = 0
        startMoneyInput.step = 1000
        startMoneyInput.max = 5000000
        startMoneyInput.value = startMoney
      }
      if (waterPercentInput) {
        waterPercentInput.min = 0
        waterPercentInput.max = 50
        waterPercentInput.value = waterPercent
      }
      if (rockPercentInput) {
        rockPercentInput.min = 0
        rockPercentInput.max = 50
        rockPercentInput.value = rockPercent
      }

      gameState.playerCount = Number.isFinite(playerCount) ? Math.max(2, Math.min(4, playerCount)) : (gameState.playerCount || 2)
      gameState.mapOreFieldCount = oreFieldCount
      gameState.mapOreTotalValue = oreTotalValue
      gameState.mapSulfurSeedCount = sulfurSettings.seedCount
      gameState.mapSulfurDepositQuantity = sulfurSettings.depositQuantity
      writeSulfurSettingsToInputs(sulfurSettings.seedCount, sulfurSettings.depositQuantity)
      gameState.startMoney = startMoney
      gameState.money = startMoney
      gameState.factories?.forEach(factory => { factory.budget = startMoney })
      gameState.mapWaterPercent = waterPercent
      gameState.mapRockPercent = rockPercent
      gameState.mapShoreNorth = shoreNorth
      gameState.mapShoreWest = shoreWest
      gameState.mapShoreEast = shoreEast
      gameState.mapShoreSouth = shoreSouth
      gameState.mapCenterLake = centerLake
      gameState.mapLandFlattening = flattening(flatInput?.value)
      if (flatInput) flatInput.value = gameState.mapLandFlattening
      persistSetting('mapLandFlattening', gameState.mapLandFlattening, 'land flattening')
      gameState.mapLandMaxLevel = landLevelBound(maxLevelInput?.value)
      gameState.mapLandDeepLevel = landLevelBound(deepLevelInput?.value)
      if (maxLevelInput) maxLevelInput.value = gameState.mapLandMaxLevel
      if (deepLevelInput) deepLevelInput.value = gameState.mapLandDeepLevel
      persistSetting(MAP_LAND_MAX_LEVEL_STORAGE_KEY, gameState.mapLandMaxLevel, 'highest land level')
      persistSetting(MAP_LAND_DEEP_LEVEL_STORAGE_KEY, gameState.mapLandDeepLevel, 'deepest land level')
      gameState.mapRiver = river
      gameState.activeSpriteSheetBiomeTag = biome
      gameState.mapBiomeRegionCount = biomeRegionCount
      gameState.mapBiomeDistribution = biomeDistribution
      gameState.mapShorelineWidth = shorelineWidth
      gameState.mapBiomeTransitionPixels = transitionPixels
      gameState.mapBiomeWeights = biomeWeights
      gameState.mapSnowOnPlateaus = snowOnPlateaus

      persistSetting(MAP_SEED_STORAGE_KEY, seed, 'map seed')
      persistSetting(MAP_WIDTH_TILES_STORAGE_KEY, widthTiles, 'map width')
      persistSetting(MAP_HEIGHT_TILES_STORAGE_KEY, heightTiles, 'map height')
      persistSetting(PLAYER_COUNT_STORAGE_KEY, gameState.playerCount, 'player count')
      persistSetting(ORE_FIELD_COUNT_STORAGE_KEY, oreFieldCount, 'ore field count')
      persistSetting(ORE_TOTAL_VALUE_STORAGE_KEY, oreTotalValue, 'ore total value')
      persistSetting(SULFUR_SEED_COUNT_STORAGE_KEY, sulfurInputValue(sulfurSettings.seedCount), 'sulfur crystal seeds')
      persistSetting(SULFUR_DEPOSIT_QUANTITY_STORAGE_KEY, sulfurInputValue(sulfurSettings.depositQuantity), 'sulfur deposit quantity')
      persistSetting(START_MONEY_STORAGE_KEY, startMoney, 'start money')
      persistSetting(MAP_WATER_PERCENT_STORAGE_KEY, waterPercent, 'map water percent')
      persistSetting(MAP_ROCK_PERCENT_STORAGE_KEY, rockPercent, 'map rock percent')
      persistSetting(MAP_SHORE_NORTH_STORAGE_KEY, shoreNorth, 'north shore setting')
      persistSetting(MAP_SHORE_WEST_STORAGE_KEY, shoreWest, 'west shore setting')
      persistSetting(MAP_SHORE_EAST_STORAGE_KEY, shoreEast, 'east shore setting')
      persistSetting(MAP_SHORE_SOUTH_STORAGE_KEY, shoreSouth, 'south shore setting')
      persistSetting(MAP_CENTER_LAKE_STORAGE_KEY, centerLake, 'center lake setting')
      persistSetting(MAP_RIVER_STORAGE_KEY, river, 'river setting')
      persistSetting(MAP_BIOME_STORAGE_KEY, biome, 'map biome')
      persistSetting(MAP_BIOME_REGION_COUNT_STORAGE_KEY, biomeRegionCount, 'biome region count')
      persistSetting(MAP_BIOME_DISTRIBUTION_STORAGE_KEY, biomeDistribution, 'biome distribution')
      persistSetting(MAP_SHORELINE_WIDTH_STORAGE_KEY, shorelineWidth, 'shoreline width')
      persistSetting(MAP_BIOME_TRANSITION_PIXELS_STORAGE_KEY, transitionPixels, 'biome transition pixels')
      persistSetting(MAP_BIOME_WEIGHTS_STORAGE_KEY, JSON.stringify(biomeWeights), 'biome size weights')
      persistSetting(MAP_SNOW_ON_PLATEAUS_STORAGE_KEY, snowOnPlateaus, 'plateau snow setting')

      const { width, height } = setMapDimensions(widthTiles, heightTiles)
      gameState.mapTilesX = width
      gameState.mapTilesY = height

      try {
        await runWithLoadingScreen(() => withPreparedRendering(
          () => this.resetGameWithNewMap(seed, { preserveCamera: !rematch, paused: rematch }), this.gameLoop
        ), {
          phase: 'map',
          kicker: 'MAP CONTROL',
          detail: 'Generating the map',
          progress: null
        })
      } catch (error) {
        console.error('Map regeneration failed', error)
        return false
      }
      refreshSidebarMultiplayer()
      this.mapSettingsApply?.resync()
      return true
    }

    const persistDimension = (input, storageKey) => {
      if (!input) return
      input.addEventListener('change', () => {
        const fallback = storageKey === MAP_WIDTH_TILES_STORAGE_KEY ? MAP_TILES_X : MAP_TILES_Y
        const sanitized = sanitizeMapDimension(input.value, fallback)
        input.value = sanitized
        updateMapDimensionLabelsAndSaveEstimate()
      })
    }

    persistDimension(mapWidthInput, MAP_WIDTH_TILES_STORAGE_KEY)
    persistDimension(mapHeightInput, MAP_HEIGHT_TILES_STORAGE_KEY)
    ;[mapWidthInput, mapHeightInput].forEach(input => {
      if (input) input.addEventListener('input', updateMapDimensionLabelsAndSaveEstimate)
    })
    updateMapDimensionLabelsAndSaveEstimate()

    // Players live in the multiplayer section and still regenerate at once.
    if (playerCountInput) {
      playerCountInput.addEventListener('change', () => applyMapSettingsAndRegenerate())
    }

    if (oreFieldInput) {
      oreFieldInput.min = 0
      oreFieldInput.max = 24
      oreFieldInput.value = sanitizeOreFieldCount(oreFieldInput.value || gameState.mapOreFieldCount)
      oreFieldInput.addEventListener('change', () => {
        oreFieldInput.value = sanitizeOreFieldCount(oreFieldInput.value)
      })
    }
    if (oreTotalValueInput) {
      oreTotalValueInput.min = 0
      oreTotalValueInput.step = 1000
      oreTotalValueInput.max = 5000000
      oreTotalValueInput.value = sanitizeOreTotalValue(oreTotalValueInput.value || gameState.mapOreTotalValue)
      oreTotalValueInput.addEventListener('change', () => {
        oreTotalValueInput.value = sanitizeOreTotalValue(oreTotalValueInput.value)
      })
    }

    if (startMoneyInput) {
      startMoneyInput.min = 0
      startMoneyInput.step = 1000
      startMoneyInput.max = 5000000
      startMoneyInput.value = sanitizeStartMoney(startMoneyInput.value || gameState.startMoney)
      startMoneyInput.addEventListener('change', () => {
        startMoneyInput.value = sanitizeStartMoney(startMoneyInput.value)
      })
    }

    if (oreSpreadIntervalInput) {
      oreSpreadIntervalInput.min = 1
      oreSpreadIntervalInput.max = 3600
      oreSpreadIntervalInput.step = 1
      oreSpreadIntervalInput.value = sanitizeOreSpreadIntervalSeconds(oreSpreadIntervalInput.value || null, ORE_SPREAD_INTERVAL)
      oreSpreadIntervalInput.addEventListener('change', () => {
        const seconds = sanitizeOreSpreadIntervalSeconds(oreSpreadIntervalInput.value, ORE_SPREAD_INTERVAL)
        const intervalMs = seconds * 1000
        oreSpreadIntervalInput.value = seconds
        setOreSpreadInterval(intervalMs)
        persistSetting(ORE_SPREAD_INTERVAL_STORAGE_KEY, intervalMs, 'ore spread interval')
      })
    }

    if (waterPercentInput) {
      waterPercentInput.min = 0
      waterPercentInput.max = 50
      waterPercentInput.value = sanitizeTerrainPercent(waterPercentInput.value || gameState.mapWaterPercent, 10)
      waterPercentInput.addEventListener('change', () => {
        waterPercentInput.value = sanitizeTerrainPercent(waterPercentInput.value, gameState.mapWaterPercent)
      })
    }

    if (rockPercentInput) {
      rockPercentInput.min = 0
      rockPercentInput.max = 50
      rockPercentInput.value = sanitizeTerrainPercent(rockPercentInput.value || gameState.mapRockPercent, 10)
      rockPercentInput.addEventListener('change', () => {
        rockPercentInput.value = sanitizeTerrainPercent(rockPercentInput.value, gameState.mapRockPercent)
      })
    }

    if (shorelineWidthInput) {
      shorelineWidthInput.min = 0
      shorelineWidthInput.max = 12
      shorelineWidthInput.value = sanitizeShorelineWidth(shorelineWidthInput.value, gameState.mapShorelineWidth)
      shorelineWidthInput.addEventListener('change', () => {
        shorelineWidthInput.value = sanitizeShorelineWidth(shorelineWidthInput.value, gameState.mapShorelineWidth)
      })
    }
    if (transitionPixelsInput) {
      transitionPixelsInput.min = 1
      transitionPixelsInput.max = 64
      transitionPixelsInput.value = sanitizeTransitionPixels(transitionPixelsInput.value, gameState.mapBiomeTransitionPixels)
    }

    // Sidebar map settings only regenerate the map when Apply is clicked.
    // The button stays disabled until a watched value differs from the last
    // applied snapshot. SSE sheet toggles keep their own regeneration path.
    bindDecorationCountInputs(document)
    const mapSettingInputs = [
      seedInput, mapWidthInput, mapHeightInput, oreFieldInput, oreTotalValueInput, startMoneyInput,
      document.getElementById('mapSulfurSeedCount'), document.getElementById('mapSulfurDepositQuantity'),
      flatInput, maxLevelInput, deepLevelInput, waterPercentInput, rockPercentInput, shoreNorthCheckbox, shoreWestCheckbox, shoreEastCheckbox,
      shoreSouthCheckbox, centerLakeCheckbox, riverCheckbox, biomeSelect, biomeRegionCountInput, biomeDistributionSelect,
      shorelineWidthInput, transitionPixelsInput, snowOnPlateausCheckbox, ...Object.values(biomeWeightInputs),
      ...Object.keys(DECORATION_SETTINGS).map(key => document.getElementById(key))
    ]
    this.mapSettingsApply = createMapSettingsApplyController({
      inputs: mapSettingInputs,
      button: document.getElementById('mapSettingsApplyBtn'),
      fieldOf: input => (input === waterPercentInput ? 'water' : input === rockPercentInput ? 'rock' : null),
      onApply: changedField => applyMapSettingsAndRegenerate(changedField)
    })
  }

  setupMapSettings() {
    const settingsBtn = document.getElementById('mapSettingsBtn')
    const oreCheckbox = document.getElementById('oreSpreadCheckbox')
    const oreSpreadIntervalInput = document.getElementById('mapOreSpreadIntervalSeconds')
    const shadowCheckbox = document.getElementById('shadowOfWarCheckbox')
    const edgeAutoscrollCheckbox = document.getElementById('desktopEdgeAutoscrollToggle')
    const selectionHudModeSelect = document.getElementById('selectionHudModeSelect')
    const selectionHudBarThicknessInput = document.getElementById('selectionHudBarThicknessInput')
    const selectionHudPreviewCanvas = document.getElementById('selectionHudPreviewCanvas')
    const versionElement = document.getElementById('appVersion')
    const commitMessageElement = document.getElementById('appCommitMessage')
    const cheatMenuBtn = document.getElementById('cheatMenuBtn')
    const previewRenderer = new UnitRenderer()

    const renderSelectionHudPreview = () => {
      if (!selectionHudPreviewCanvas) return

      const ctx = selectionHudPreviewCanvas.getContext('2d')
      if (!ctx) return

      const mode = selectionHudModeSelect?.value || gameState.selectionHudMode || 'modern-donut'
      const barThickness = sanitizeSelectionHudBarThickness(
        selectionHudBarThicknessInput?.value,
        gameState.selectionHudBarThickness
      )
      gameState.selectionHudMode = mode
      gameState.selectionHudBarThickness = barThickness

      const canvasWidth = selectionHudPreviewCanvas.width
      const canvasHeight = selectionHudPreviewCanvas.height
      const centerX = Math.floor(canvasWidth / 2)
      const centerY = Math.floor((canvasHeight / 2) + 8)

      ctx.clearRect(0, 0, canvasWidth, canvasHeight)
      ctx.fillStyle = '#0F131A'
      ctx.fillRect(0, 0, canvasWidth, canvasHeight)

      const previewUnit = {
        id: 'settings-hud-preview-rocket',
        owner: 'player',
        type: 'rocketTank',
        selected: true,
        x: centerX - (TILE_SIZE / 2),
        y: centerY - (TILE_SIZE / 2),
        direction: -Math.PI / 3,
        health: 70,
        maxHealth: 100,
        gas: 60,
        maxGas: 100,
        ammunition: 7,
        maxAmmunition: 10,
        level: 2,
        experience: 1200,
        baseCost: 2000,
        crew: {
          driver: true,
          gunner: true,
          loader: true,
          commander: true
        }
      }

      const previewScrollOffset = { x: 0, y: 0 }
      previewRenderer.renderUnitBase(ctx, previewUnit, previewScrollOffset, canvasWidth, canvasHeight)
      previewRenderer.renderUnitOverlay(ctx, previewUnit, previewScrollOffset, canvasWidth, canvasHeight)
    }

    preloadRocketTankImage(() => {
      renderSelectionHudPreview()
    })

    bindSidebarAccordions()
    bindBuildGridResize()

    if (!settingsBtn) return

    if (versionElement) {
      const commitHash = versionInfo?.commit || 'unknown'
      versionElement.textContent = `${APP_VERSION} (${commitHash})`
    }

    if (commitMessageElement) {
      commitMessageElement.textContent = versionInfo?.message || ''
      commitMessageElement.style.display = commitMessageElement.textContent ? 'block' : 'none'
    }

    if (oreCheckbox) {
      oreCheckbox.checked = ORE_SPREAD_ENABLED
    }

    if (oreSpreadIntervalInput) {
      oreSpreadIntervalInput.min = 1
      oreSpreadIntervalInput.max = 3600
      oreSpreadIntervalInput.step = 1
      oreSpreadIntervalInput.value = sanitizeOreSpreadIntervalSeconds(ORE_SPREAD_INTERVAL, ORE_SPREAD_INTERVAL)
    }

    if (shadowCheckbox) {
      shadowCheckbox.checked = !!gameState.shadowOfWarEnabled
    }

    if (edgeAutoscrollCheckbox) {
      edgeAutoscrollCheckbox.checked = DESKTOP_EDGE_AUTOSCROLL_ENABLED
    }

    if (selectionHudModeSelect) {
      selectionHudModeSelect.value = gameState.selectionHudMode || 'modern-donut'
    }

    if (selectionHudBarThicknessInput) {
      selectionHudBarThicknessInput.value = sanitizeSelectionHudBarThickness(gameState.selectionHudBarThickness, 4)
    }

    renderSelectionHudPreview()

    const showEnemyResourcesCheckbox = document.getElementById('showEnemyResourcesCheckbox')
    if (showEnemyResourcesCheckbox) {
      showEnemyResourcesCheckbox.checked = !!gameState.showEnemyResources
      showEnemyResourcesCheckbox.addEventListener('change', (e) => {
        gameState.showEnemyResources = e.target.checked
      })
    }

    settingsBtn.addEventListener('click', () => {
      openSettingsModal('runtime')
    })

    if (oreCheckbox) {
      oreCheckbox.addEventListener('change', (e) => {
        setOreSpreadEnabled(e.target.checked)
      })
    }

    if (shadowCheckbox) {
      shadowCheckbox.addEventListener('change', (e) => {
        const enabled = e.target.checked
        gameState.shadowOfWarEnabled = enabled
        persistSetting(SHADOW_OF_WAR_STORAGE_KEY, enabled, 'shadow of war setting')
        updateShadowOfWar(gameState, units, gameState.mapGrid, gameState.factories)
      })
    }

    if (edgeAutoscrollCheckbox) {
      edgeAutoscrollCheckbox.addEventListener('change', (e) => {
        const enabled = e.target.checked
        setDesktopEdgeAutoscrollEnabled(enabled)
        persistSetting(DESKTOP_EDGE_AUTOSCROLL_STORAGE_KEY, enabled, 'desktop edge auto-scroll setting')
      })
    }

    if (selectionHudModeSelect) {
      selectionHudModeSelect.addEventListener('change', (e) => {
        const nextMode = e.target.value
        if (nextMode !== 'legacy' && nextMode !== 'modern' && nextMode !== 'modern-no-border' && nextMode !== 'modern-donut') {
          return
        }
        gameState.selectionHudMode = nextMode
        persistSetting(SELECTION_HUD_MODE_STORAGE_KEY, nextMode, 'selection HUD mode')
        renderSelectionHudPreview()
      })
    }

    if (selectionHudBarThicknessInput) {
      const applyHudBarThickness = () => {
        const nextThickness = sanitizeSelectionHudBarThickness(
          selectionHudBarThicknessInput.value,
          gameState.selectionHudBarThickness
        )
        selectionHudBarThicknessInput.value = nextThickness
        gameState.selectionHudBarThickness = nextThickness
        persistSetting(SELECTION_HUD_BAR_THICKNESS_STORAGE_KEY, nextThickness, 'selection HUD bar thickness')
        renderSelectionHudPreview()
      }

      selectionHudBarThicknessInput.addEventListener('input', applyHudBarThickness)
      selectionHudBarThicknessInput.addEventListener('change', applyHudBarThickness)
    }

    if (cheatMenuBtn) {
      cheatMenuBtn.addEventListener('click', () => {
        if (isMobileSidebarModalVisible()) {
          closeMobileSidebarModal()
        }

        if (window.cheatSystem && typeof window.cheatSystem.openDialog === 'function') {
          window.cheatSystem.openDialog()
        }
      })
    }
  }

  async resetGameWithNewMap(seed, options = {}) {
    closeCampaign()
    clearPathCache()
    clearFlowFields()
    const textures = getTextureManager()
    textures?.invalidateDecorationLayout()
    gameState.mapTopologyFingerprint = computeMapTopologyFingerprint({
      ...gameState, enabled: textures?.integratedSpriteSheetMode, sheets: textures?.integratedSpriteSheets || []
    })
    deactivateMapEditMode()
    const preserveCamera = !!options.preserveCamera
    const previousScrollOffset = {
      x: gameState.scrollOffset?.x || 0,
      y: gameState.scrollOffset?.y || 0
    }
    const normalizedSeed = resolveMapSeed(seed || '1')
    resetHarvesterRuntimeState(gameState)
    gameState.buildings.length = 0
    gameState.powerSupply = 0
    gameState.playerPowerSupply = 0
    gameState.playerTotalPowerProduction = 0
    gameState.playerPowerConsumption = 0
    gameState.enemyPowerSupply = 0
    gameState.enemyTotalPowerProduction = 0
    gameState.enemyPowerConsumption = 0
    gameState.buildingPlacementMode = false
    gameState.currentBuildingType = null
    gameState.repairMode = false
    gameState.draggedBuildingType = null
    gameState.draggedBuildingButton = null
    gameState.draggedUnitType = null
    gameState.draggedUnitButton = null
    gameState.blueprints = []
    gameState.chainBuildPrimed = false
    gameState.chainBuildMode = false
    gameState.chainStartX = 0
    gameState.chainStartY = 0
    gameState.chainBuildingType = null
    gameState.chainBuildingButton = null
    gameState.mobileBuildPaintMode = false
    gameState.mobileBuildPaintType = null
    gameState.mobileBuildPaintButton = null
    gameState.mobileBuildPaintTiles = []
    gameState.mineDeploymentPreview = null
    gameState.sweepAreaPreview = null
    gameState.attackGroupMode = false
    gameState.attackGroupStart = { x: 0, y: 0 }
    gameState.attackGroupEnd = { x: 0, y: 0 }
    gameState.attackGroupTargets = []
    gameState.unitWrecks = []
    gameState.selectedWreckId = null
    clearTransientMapTraces(gameState, { explosionLists: [hostExplosions] })
    selectedUnits.length = 0
    gameState.remoteControl = {
      forward: 0,
      backward: 0,
      turnLeft: 0,
      turnRight: 0,
      turretLeft: 0,
      turretRight: 0,
      fire: 0
    }
    gameState.remoteControlSources = {
      forward: {},
      backward: {},
      turnLeft: {},
      turnRight: {},
      turretLeft: {},
      turretRight: {},
      fire: {}
    }

    const mapRenderer = getMapRenderer()
    if (mapRenderer) {
      mapRenderer.invalidateAllChunks()
    }

    gameState.mapSeed = normalizedSeed
    const mapLifecycleTransaction = beginMapMutationTransaction(
      { width: MAP_TILES_X, height: MAP_TILES_Y },
      { replace: true }
    )
    try {
      generateMapFromSetup(normalizedSeed, mapGrid, MAP_TILES_X, MAP_TILES_Y)
      initializeDeterministicGameSession(normalizedSeed)

      gameState.mapTilesX = MAP_TILES_X
      gameState.mapTilesY = MAP_TILES_Y
      gameState.lastOreUpdate = 0

      factories.length = 0
      initFactories(factories, mapGrid)
      gameState.buildings.push(...factories)

      cleanupOreFromBuildings(mapGrid, gameState.buildings, factories)
    } finally {
      commitMapMutationTransaction(mapLifecycleTransaction)
    }
    const terrainPreparation = publishPreparedRuntimeMap(mapGrid)
    updatePowerSupply(gameState.buildings, gameState)

    units.length = 0
    bullets.length = 0

    gameState.occupancyMap = initializeOccupancyMap(units, mapGrid, getTextureManager())
    updateDangerZoneMaps(gameState)

    initializeShadowOfWar(gameState, mapGrid)
    updateShadowOfWar(gameState, units, mapGrid, factories)

    if (preserveCamera) {
      const maxScrollX = Math.max(0, (MAP_TILES_X * TILE_SIZE) - getPlayableViewportWidth(this.canvasManager.getGameCanvas()))
      const maxScrollY = Math.max(0, (MAP_TILES_Y * TILE_SIZE) - getPlayableViewportHeight(this.canvasManager.getGameCanvas()))
      gameState.scrollOffset.x = Math.max(0, Math.min(previousScrollOffset.x, maxScrollX))
      gameState.scrollOffset.y = Math.max(0, Math.min(previousScrollOffset.y, maxScrollY))
    } else {
      this.centerOnPlayerFactory()
    }

    gameState.gameTime = 0
    gameState.gameOver = false
    gameState.gameStarted = true
    gameState.gamePaused = options.paused === true

    this.resetMatchProgression()

    gameState.occupancyMap = initializeOccupancyMap(units, mapGrid, getTextureManager())
    updateDangerZoneMaps(gameState)
    const prepared = await terrainPreparation
    prepareSatelliteMinimap(mapGrid)
    return prepared
  }

  async resetGame(rematch = false) {
    if (getResumableHostProof()) { showNotification('Save this match and use the explicit saved-match resume controls.'); return false }
    if (gameState.multiplayerSession?.isRemote && gameState.multiplayerSession.localRole === 'client') return false
    if (!rematch && canHostProposeRound()) return runHostRoundChange(() => this.resetGame(true))
    const chapter = chapterIndex(gameState)
    if (chapter >= 0) return startChapter(chapter)
    window.logger('Resetting game...')
    terminateAllSounds()

    deactivateMapEditMode()

    const mapRenderer = getMapRenderer()
    if (mapRenderer) {
      mapRenderer.invalidateAllChunks()
    }

    if (this.gameLoop) {
      if (typeof this.gameLoop.stop === 'function') {
        this.gameLoop.stop()
      }
      this.gameLoop = null
    }

    const preservedWins = gameState.wins
    const preservedLosses = gameState.losses

    gameState.money = sanitizeStartMoney(gameState.startMoney)
    gameState.gameTime = 0
    gameState.frameCount = 0
    gameState.gameStarted = true
    gameState.gamePaused = rematch
    gameState.gameOver = false
    gameState.gameOverMessage = null
    gameState.gameResult = null
    gameState.playerUnitsDestroyed = 0
    gameState.enemyUnitsDestroyed = 0
    gameState.playerBuildingsDestroyed = 0
    gameState.enemyBuildingsDestroyed = 0
    gameState.totalMoneyEarned = 0
    resetLlmUsage()
    gameState.llmStrategic = null
    gameState.llmCommentary = null

    gameState.buildings = []
    gameState.powerSupply = 0
    gameState.playerPowerSupply = 0
    gameState.playerTotalPowerProduction = 0
    gameState.playerPowerConsumption = 0
    gameState.enemyPowerSupply = 0
    gameState.enemyTotalPowerProduction = 0
    gameState.enemyPowerConsumption = 0
    gameState.buildingPlacementMode = false
    gameState.currentBuildingType = null
    gameState.repairMode = false
    gameState.draggedBuildingType = null
    gameState.draggedBuildingButton = null
    gameState.draggedUnitType = null
    gameState.draggedUnitButton = null
    gameState.blueprints = []
    gameState.chainBuildPrimed = false
    gameState.chainBuildMode = false
    gameState.chainStartX = 0
    gameState.chainStartY = 0
    gameState.chainBuildingType = null
    gameState.chainBuildingButton = null
    gameState.mobileBuildPaintMode = false
    gameState.mobileBuildPaintType = null
    gameState.mobileBuildPaintButton = null
    gameState.mobileBuildPaintTiles = []
    gameState.mineDeploymentPreview = null
    gameState.sweepAreaPreview = null
    gameState.attackGroupMode = false
    gameState.attackGroupStart = { x: 0, y: 0 }
    gameState.attackGroupEnd = { x: 0, y: 0 }
    gameState.attackGroupTargets = []
    gameState.radarActive = false
    gameState.targetedOreTiles = {}
    gameState.refineryStatus = {}
    gameState.defeatedPlayers = new Set()
    gameState.unitWrecks = []
    gameState.selectedWreckId = null
    clearTransientMapTraces(gameState, { explosionLists: [hostExplosions] })
    selectedUnits.length = 0
    gameState.remoteControl = {
      forward: 0,
      backward: 0,
      turnLeft: 0,
      turnRight: 0,
      turretLeft: 0,
      turretRight: 0,
      fire: 0
    }
    gameState.remoteControlSources = {
      forward: {},
      backward: {},
      turnLeft: {},
      turnRight: {},
      turretLeft: {},
      turretRight: {},
      fire: {}
    }
    gameState._defeatSoundPlayed = false
    gameState.localPlayerDefeated = false
    gameState.isSpectator = false

    gameState.wins = preservedWins
    gameState.losses = preservedLosses

    const seedInput = document.getElementById('mapSeed')
    const seed = resolveMapSeed(gameState.mapSeed || seedInput?.value || '4')
    gameState.mapSeed = seed
    const mapLifecycleTransaction = beginMapMutationTransaction(
      { width: MAP_TILES_X, height: MAP_TILES_Y },
      { replace: true }
    )
    try {
      generateMapFromSetup(seed, mapGrid, MAP_TILES_X, MAP_TILES_Y)

      gameState.mapTilesX = MAP_TILES_X
      gameState.mapTilesY = MAP_TILES_Y

      factories.length = 0
      initFactories(factories, mapGrid)
      gameState.buildings.push(...factories)

      cleanupOreFromBuildings(mapGrid, gameState.buildings, factories)
    } finally {
      commitMapMutationTransaction(mapLifecycleTransaction)
    }
    const terrainPreparation = publishPreparedRuntimeMap(mapGrid)
    updatePowerSupply(gameState.buildings, gameState)

    units.length = 0
    bullets.length = 0

    gameState.occupancyMap = initializeOccupancyMap(units, mapGrid, getTextureManager())

    initializeShadowOfWar(gameState, mapGrid)
    updateShadowOfWar(gameState, units, mapGrid, factories)

    this.resetMatchProgression()
    this.centerOnPlayerFactory()
    this.updateStatsDisplay()

    await terrainPreparation
    prepareSatelliteMinimap(mapGrid)
    this.startGameLoop()
    window.logger('Game reset complete!')
  }

  resetMatchProgression() {
    gameState.scopedProductionLedger = createScopedProductionLedger(gameState.humanPlayer)
    gameState.civilianOrbitalHoldings = createCivilianOrbitalHoldings(gameState.humanPlayer)
    resetOrbitalPurchaseRuntime(gameState)
    gameState.diplomacy = createDiplomacy(gameState.diplomacy?.settings)
    productionQueue.restoreFromSerializableState(null)
    milestoneSystem.reset()
    gameState.availableUnitTypes.clear()
    gameState.availableBuildingTypes = new Set(STARTING_BUILDING_TYPES)
    initializeNewMatchAmmoEconomy(gameState)
    gameState.newUnitTypes.clear()
    gameState.newBuildingTypes.clear()

    document.querySelectorAll('.production-button').forEach(button => {
      button.classList.toggle('unlocked', gameState.availableBuildingTypes.has(button.dataset.buildingType))
      const label = button.querySelector('.new-label')
      if (label) label.style.display = 'none'
    })

    resetPerkState(getAutomationPerkMode())
    this.productionController?.syncTechTreeWithBuildings()

    setGamePauseIcon(false)
  }

  updateStatsDisplay() {
    const winsEl = document.getElementById('wins')
    const lossesEl = document.getElementById('losses')

    if (winsEl) {
      winsEl.textContent = gameState.wins
    }

    if (lossesEl) {
      lossesEl.textContent = gameState.losses
    }
  }

  startGameLoop() {
    if (this.gameLoop) {
      if (typeof this.gameLoop.stop === 'function') {
        this.gameLoop.stop()
      }
      this.gameLoop = null
    }

    this.gameLoop = new GameLoop(
      this.canvasManager,
      this.productionController,
      mapGrid,
      factories,
      units,
      bullets,
      productionQueue,
      document.getElementById('money'),
      document.getElementById('gameTime')
    )
    this.gameLoop.setBattlefieldCovered(this.releaseNotesVisible === true)

    setRenderScheduler(() => this.gameLoop.requestRender())
    setMapEditorRenderScheduler(() => this.gameLoop.requestRender())
    setMapEditorProductionController(this.productionController)

    this.gameLoop.setAssetsLoaded(allAssetsLoaded)
    this.gameLoop.start()
  }
}

export const mapGrid = []
export const factories = []
export const units = []
export const bullets = []

gameState.mapGrid = mapGrid
gameState.units = units
gameState.factories = factories

function regenerateMapForClient(seed, widthTiles, heightTiles, playerCount, mapOreFieldCount, mapOreTotalValue, terrainSettings = null) {
  window.logger('[Main] Regenerating map for client with seed:', seed, 'dimensions:', widthTiles, 'x', heightTiles, 'playerCount:', playerCount, 'mapOreFieldCount:', mapOreFieldCount, 'mapOreTotalValue:', mapOreTotalValue, 'terrainSettings:', terrainSettings)
  deactivateMapEditMode()
  const { value: clientSeed } = sanitizeSeed(seed)
  const normalizedSeed = clientSeed.toString()

  setMapDimensions(widthTiles, heightTiles)

  gameState.mapSeed = normalizedSeed
  gameState.mapTilesX = widthTiles
  gameState.mapTilesY = heightTiles
  if (playerCount) {
    gameState.playerCount = playerCount
  }
  if (Number.isFinite(mapOreFieldCount)) {
    gameState.mapOreFieldCount = sanitizeOreFieldCount(mapOreFieldCount)
  }
  if (Number.isFinite(mapOreTotalValue)) {
    gameState.mapOreTotalValue = sanitizeOreTotalValue(mapOreTotalValue)
  }
  if (terrainSettings && typeof terrainSettings === 'object' && 'mapSulfurSeedCount' in terrainSettings) {
    gameState.mapSulfurSeedCount = sanitizeSulfurSeedCount(terrainSettings.mapSulfurSeedCount)
  }
  if (terrainSettings && typeof terrainSettings === 'object' && 'mapSulfurDepositQuantity' in terrainSettings) {
    gameState.mapSulfurDepositQuantity = sanitizeSulfurDepositQuantity(terrainSettings.mapSulfurDepositQuantity)
  }
  if (terrainSettings && typeof terrainSettings === 'object') {
    Object.assign(gameState, normalizeDecorationSettings(terrainSettings))
    gameState.mapWaterPercent = sanitizeTerrainPercent(terrainSettings.mapWaterPercent, gameState.mapWaterPercent)
    gameState.mapRockPercent = sanitizeTerrainPercent(terrainSettings.mapRockPercent, gameState.mapRockPercent)
    gameState.mapShoreNorth = !!terrainSettings.mapShoreNorth
    gameState.mapShoreWest = !!terrainSettings.mapShoreWest
    gameState.mapShoreEast = !!terrainSettings.mapShoreEast
    gameState.mapShoreSouth = !!terrainSettings.mapShoreSouth
    gameState.mapCenterLake = !!terrainSettings.mapCenterLake
    gameState.mapLandFlattening = flattening(terrainSettings.mapLandFlattening)
    gameState.mapLandMaxLevel = landLevelBound(terrainSettings.mapLandMaxLevel)
    gameState.mapLandDeepLevel = landLevelBound(terrainSettings.mapLandDeepLevel)
    gameState.mapRiver = !!terrainSettings.mapRiver
    gameState.activeSpriteSheetBiomeTag = ['soil', 'sand', 'grass', 'snow', 'mixed'].includes(terrainSettings.activeSpriteSheetBiomeTag) ? terrainSettings.activeSpriteSheetBiomeTag : 'grass'
    gameState.mapBiomeRegionCount = sanitizeBiomeRegionCount(terrainSettings.mapBiomeRegionCount, gameState.mapBiomeRegionCount)
    gameState.mapBiomeDistribution = sanitizeBiomeDistribution(terrainSettings.mapBiomeDistribution)
    gameState.mapBiomeWeights = terrainSettings.mapBiomeWeights || gameState.mapBiomeWeights
    gameState.mapShorelineWidth = sanitizeShorelineWidth(terrainSettings.mapShorelineWidth, gameState.mapShorelineWidth)
    gameState.mapBiomeTransitionPixels = sanitizeTransitionPixels(terrainSettings.mapBiomeTransitionPixels, gameState.mapBiomeTransitionPixels)
    gameState.mapSnowOnPlateaus = terrainSettings.mapSnowOnPlateaus !== false
  }

  gameState.unitWrecks = []

  const mapLifecycleTransaction = beginMapMutationTransaction(
    { width: widthTiles, height: heightTiles },
    { replace: true }
  )
  try {
    mapGrid.length = 0
    generateMapFromSetup(normalizedSeed, mapGrid, widthTiles, heightTiles)
    initializeDeterministicGameSession(normalizedSeed)
    gameState.lastOreUpdate = 0
  } finally {
    commitMapMutationTransaction(mapLifecycleTransaction)
  }
  gameState.occupancyMap = []
  for (let y = 0; y < heightTiles; y++) {
    gameState.occupancyMap[y] = []
    for (let x = 0; x < widthTiles; x++) {
      gameState.occupancyMap[y][x] = 0
    }
  }

  initializeShadowOfWar(gameState, mapGrid)

  const mapRenderer = getMapRenderer()
  if (mapRenderer) {
    mapRenderer.invalidateAllChunks()
  }

  window.logger('[Main] Client map regeneration complete')
}

const buildingCosts = {}
for (const [type, data] of Object.entries(buildingData)) {
  buildingCosts[type] = data.cost
}

buildingCosts['factory'] = 5000

function updateVehicleButtonStates() {
  window.logger.warn('updateVehicleButtonStates called from main.js - should use ProductionController instead')
}

function updateBuildingButtonStates() {
  window.logger.warn('updateBuildingButtonStates called from main.js - should use ProductionController instead')
}

export {
  buildingCosts,
  unitCosts,
  showNotification,
  sanitizeMapDimension,
  resolveMapSeed,
  loadPersistedSettings,
  getCurrentGame,
  Game,
  regenerateMapForClient,
  updateVehicleButtonStates,
  updateBuildingButtonStates
}

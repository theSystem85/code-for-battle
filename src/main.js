// main.js
// Entry point orchestrating high-level wiring after code-splitting

import { startNativeShell } from './nativeShell.js'
import './utils/debugLogger.js'
import { buildingData } from './buildings.js'
import { registerMapEditorRendering } from './mapEditor.js'
import { getGameRenderer, getTextureManager, notifyTileMutation } from './rendering.js'
import { initializeMobileViewportLock } from './ui/mobileViewportLock.js'
import { scheduleAfterNextPaint, scheduleIdleTask } from './startupScheduler.js'
import { trackBootProgress } from './ui/loadingScreen.js'
import { bootMark } from './ui/bootTiming.js'
import { beginBootProgress, getBootProgress } from './ui/bootProgress.js'
import { initializeZenMode } from './ui/zenMode.js'
import { initializeGameStorage } from './storage/indexedDbStorage.js'
import { initializeGatewayKeyStorage } from './ai/localModelEndpoint.js'
import { loadContrailTrailSettings } from './rendering/contrailTrails.js'
import { UNIT_COSTS, RENDERER_BACKEND, loadMapActionLongPressSetting, loadUnitPickerSettings, loadSwipeMiniListSettings, loadGraphicsSettingsFromIndexedDb, resolveRendererBackendAvailability } from './config.js'
import './ui/mobileJoysticks.js'
import './ui/mobileControlGroups.js'
import {
  initDeviceLifecycle,
  updateTouchClass,
  updateStandaloneClass,
  setupDoubleTapPrevention,
  updateMobileLayoutClasses
} from './ui/deviceLifecycle.js'
import { setMobileLayoutGameAccessor } from './ui/mobileLayout.js'
import { initRemoteInviteLanding } from './ui/remoteInviteLanding.js'
import { initNotificationHistory } from './ui/notificationHistory.js'
import { startOrdinaryOilStatusNotifications } from './ui/ordinaryOilStatusNotifications.js'
import { initDebugUnitCommandOverlay } from './ui/debugUnitCommandOverlay.js'
import { initializePerformanceMonitor } from './performance/performanceMonitor.js'
import { selectedUnits } from './inputHandler.js'
import {
  resumeAllSounds,
  reloadMasterVolumeFromStorage,
  testNarratedSounds,
  playSound,
  getSoundCacheStatus,
  clearSoundCache
} from './sound.js'
import { startOfflineMode } from './pwa/offlineController.js'
import { initializeMacPwaFullscreen } from './pwa/macFullscreen.js'
import './pwa/macFullscreen.css'
import { isGraphicsTunerFrame } from './benchmark/graphicsTunerFrame.js'
import {
  Game,
  getCurrentGame,
  mapGrid,
  factories,
  units,
  bullets,
  buildingCosts,
  unitCosts,
  showNotification,
  sanitizeMapDimension,
  resolveMapSeed,
  loadPersistedSettings,
  regenerateMapForClient,
  updateVehicleButtonStates,
  updateBuildingButtonStates,
  MAP_SEED_STORAGE_KEY,
  PLAYER_COUNT_STORAGE_KEY,
  ORE_FIELD_COUNT_STORAGE_KEY,
  ORE_TOTAL_VALUE_STORAGE_KEY,
  MAP_WIDTH_TILES_STORAGE_KEY,
  MAP_HEIGHT_TILES_STORAGE_KEY
} from './game/gameOrchestrator.js'

function requestRenderAfterResize() {
  const game = getCurrentGame()
  if (game && game.gameLoop && typeof game.gameLoop.requestRender === 'function') {
    game.gameLoop.requestRender()
  }
}

if (!isGraphicsTunerFrame()) {
  if (import.meta.env.CFB_BUNDLED) startNativeShell(window)
  else startOfflineMode()
  initializeMacPwaFullscreen()
  initializeMobileViewportLock()
  registerMapEditorRendering(getTextureManager, notifyTileMutation)
  setMobileLayoutGameAccessor(() => getCurrentGame())
  initDeviceLifecycle({
    getGameInstanceAccessor: getCurrentGame,
    requestRender: requestRenderAfterResize
  })
}

function setupAudioUnlock() {
  const unlock = () => {
    resumeAllSounds()
    window.removeEventListener('pointerdown', unlock)
    window.removeEventListener('keydown', unlock)
    window.removeEventListener('touchstart', unlock)
  }
  window.addEventListener('pointerdown', unlock, { once: true })
  window.addEventListener('keydown', unlock, { once: true })
  window.addEventListener('touchstart', unlock, { once: true })
}

export async function initializeApp() {
  for (const [type, cost] of Object.entries(UNIT_COSTS)) {
    const label = document.querySelector(`.production-button[data-unit-type="${type}"] .unit-cost`)
    if (label) label.textContent = `$${cost}`
  }
  for (const [type, data] of Object.entries(buildingData)) {
    const button = document.querySelector(`.production-button[data-building-type="${type}"]`)
    const cost = button?.querySelector('.building-cost')
    const power = button?.querySelector('.building-power')
    if (cost) cost.textContent = `$${data.cost}`
    if (power) power.textContent = `${data.power > 0 ? '+' : ''}${data.power} MW`
  }
  bootMark('dom-content-loaded')
  const boot = beginBootProgress()
  trackBootProgress()
  boot.start('storage')
  await Promise.all([initializeGameStorage(), initializeGatewayKeyStorage()])
  boot.finish('storage')
  bootMark('storage-ready')
  initializeZenMode()
  loadGraphicsSettingsFromIndexedDb()
  // FEAT-9477cb920f3d4ce88a415cbda99849ca: decorative jet contrail preference
  // applies from the first rendered frame after a reload.
  loadContrailTrailSettings()
  loadMapActionLongPressSetting()
  loadUnitPickerSettings()
  loadSwipeMiniListSettings()
  boot.start('backend')
  await resolveRendererBackendAvailability()
  if (RENDERER_BACKEND !== 'webgpu') getBootProgress()?.applyWebGLProfile()
  getBootProgress()?.finish('backend')
  bootMark('renderer-backend-ready')
  reloadMasterVolumeFromStorage()
  updateTouchClass()
  updateMobileLayoutClasses()
  setupDoubleTapPrevention()
  loadPersistedSettings()
  setupAudioUnlock()

  scheduleAfterNextPaint('startup:remote-invite-landing', () => {
    initRemoteInviteLanding()
  })

  scheduleIdleTask('startup:notification-history', () => {
    initNotificationHistory()
    startOrdinaryOilStatusNotifications()
  })

  scheduleIdleTask('startup:debug-unit-command-overlay', () => {
    initDebugUnitCommandOverlay()
  })

  bootMark('game-construct')
  const gameInstance = new Game()
  window.gameInstance = gameInstance
  window.gameInstance.units = units
  window.gameInstance.renderer = getGameRenderer()
  initializePerformanceMonitor()
}

window.debugGetSelectedUnits = () => selectedUnits

window.testNarratedSounds = testNarratedSounds
window.debugPlaySound = playSound
window.getSoundCacheStatus = getSoundCacheStatus
window.clearSoundCache = clearSoundCache


export {
  mapGrid,
  factories,
  units,
  bullets,
  buildingCosts,
  unitCosts,
  showNotification,
  sanitizeMapDimension,
  resolveMapSeed,
  loadPersistedSettings,
  regenerateMapForClient,
  getCurrentGame,
  MAP_SEED_STORAGE_KEY,
  PLAYER_COUNT_STORAGE_KEY,
  ORE_FIELD_COUNT_STORAGE_KEY,
  ORE_TOTAL_VALUE_STORAGE_KEY,
  MAP_WIDTH_TILES_STORAGE_KEY,
  MAP_HEIGHT_TILES_STORAGE_KEY,
  updateTouchClass,
  updateStandaloneClass,
  updateVehicleButtonStates,
  updateBuildingButtonStates
}

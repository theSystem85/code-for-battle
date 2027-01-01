import { fetchAssetJson } from './utils/assetLoading.js'
import { getStoredItem, initializeGameStorage, removeStoredItem, setStoredItem } from './storage/indexedDbStorage.js'
import { resolveUiLocale, uiText } from './ui/uiText.js'
import {
  describeRendererBackendStatus,
  getRendererFrameReport,
  migrateRendererBackendChoice,
  normalizeRendererBackendChoice,
  probeWebGPUAvailability,
  recordRendererFrame,
  resetRendererFrameReport,
  resolveRequestedRendererBackend } from './rendering/rendererBackendSelection.js'

const configRegistry = new Map()
const activeOverrides = new Map()

export const CONFIG_OVERRIDE_FILENAME = 'config-overrides.json'

const CONFIG_OVERRIDE_STORAGE_KEY = 'rts-config-overrides'
const EXTERNAL_OVERRIDE_PATH = `/${CONFIG_OVERRIDE_FILENAME}`

let overridesLoaded = false
let overridesLoadPromise = null

function _registerConfigVariable(name) {
  const defaultValue = eval(name)
  configRegistry.set(name, {
    name,
    get value() {
      return eval(name)
    },
    type: typeof defaultValue,
    defaultValue
  })
}

function getConfigEntry(name) {
  const entry = configRegistry.get(name)
  if (!entry) {
    throw new Error(`Unknown config value: ${name}`)
  }
  return entry
}

function assertNumericEntry(entry) {
  if (entry.type !== 'number') {
    throw new Error(`Config value ${entry.name} is not numeric and cannot be updated`)
  }
}

function serializeForEval(value) {
  if (typeof value === 'number') {
    if (Object.is(value, -0)) {
      return '-0'
    }
    return String(value)
  }
  return JSON.stringify(value)
}

function assignConfigValue(name, value) {
  const serialized = serializeForEval(value)
  eval(`${name} = ${serialized}`)
}

function setNumericConfigValue(entry, numericValue, { persistLocal = false } = {}) {
  assertNumericEntry(entry)

  if (!Number.isFinite(numericValue)) {
    throw new Error(`Value for ${entry.name} must be a finite number`)
  }

  assignConfigValue(entry.name, numericValue)

  const updatedValue = entry.value
  if (Object.is(updatedValue, entry.defaultValue)) {
    activeOverrides.delete(entry.name)
  } else {
    activeOverrides.set(entry.name, updatedValue)
  }

  if (persistLocal) {
    saveOverridesToIndexedDb()
  }

  return updatedValue
}

export function listConfigVariables() {
  return Array.from(configRegistry.values()).map((entry) => ({
    name: entry.name,
    type: entry.type,
    value: entry.value,
    defaultValue: entry.defaultValue,
    editable: entry.type === 'number',
    overridden: entry.type === 'number' && activeOverrides.has(entry.name)
  }))
}

export function getConfigValue(name) {
  return getConfigEntry(name).value
}

export function updateConfigValue(name, rawValue) {
  const entry = getConfigEntry(name)
  const numericValue = Number(rawValue)
  return setNumericConfigValue(entry, numericValue, { persistLocal: true })
}

export function isConfigValueOverridden(name) {
  const entry = getConfigEntry(name)
  return entry.type === 'number' && activeOverrides.has(entry.name)
}

export function getConfigOverrides() {
  const overrides = {}
  activeOverrides.forEach((value, key) => {
    const entry = configRegistry.get(key)
    if (!entry || entry.type !== 'number') {
      activeOverrides.delete(key)
      return
    }

    const currentValue = entry.value
    if (Object.is(currentValue, entry.defaultValue)) {
      activeOverrides.delete(key)
      return
    }

    overrides[key] = currentValue

    if (!Object.is(currentValue, value)) {
      activeOverrides.set(key, currentValue)
    }
  })
  return overrides
}

export async function ensureConfigOverridesLoaded() {
  if (overridesLoaded) {
    return
  }

  if (!overridesLoadPromise) {
    overridesLoadPromise = (async() => {
      await initializeGameStorage()
      await loadOverridesFromFile()
      loadOverridesFromIndexedDb()
      overridesLoaded = true
    })()
  }

  return overridesLoadPromise
}

function applyOverridesFromObject(overrides, { persistLocal = false } = {}) {
  if (!overrides || typeof overrides !== 'object') {
    return
  }

  Object.entries(overrides).forEach(([name, value]) => {
    if (!configRegistry.has(name)) {
      window.logger.warn(`Ignoring unknown config override: ${name}`)
      return
    }

    const entry = configRegistry.get(name)
    if (entry.type !== 'number') {
      window.logger.warn(`Ignoring override for non-numeric config value: ${name}`)
      return
    }

    const numericValue = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(numericValue)) {
      window.logger.warn(`Ignoring non-finite override for ${name}`)
      return
    }

    setNumericConfigValue(entry, numericValue, { persistLocal })
  })
}

function saveOverridesToIndexedDb() {
  try {
    if (activeOverrides.size === 0) {
      removeStoredItem(CONFIG_OVERRIDE_STORAGE_KEY)
      return
    }

    setStoredItem(
      CONFIG_OVERRIDE_STORAGE_KEY,
      JSON.stringify(getConfigOverrides())
    )
  } catch (err) {
    window.logger.warn('Failed to persist config overrides to IndexedDB:', err)
  }
}

function loadOverridesFromIndexedDb() {
  let raw
  try {
    raw = getStoredItem(CONFIG_OVERRIDE_STORAGE_KEY)
  } catch (err) {
    window.logger.warn('Failed to read config overrides from IndexedDB:', err)
    return
  }

  if (!raw) {
    return
  }

  try {
    const parsed = JSON.parse(raw)
    applyOverridesFromObject(parsed)
  } catch (err) {
    window.logger.warn('Failed to parse config overrides from IndexedDB:', err)
  }
}

async function loadOverridesFromFile() {
  if (typeof fetch !== 'function') {
    return
  }

  try {
    const data = await fetchAssetJson(EXTERNAL_OVERRIDE_PATH)
    applyOverridesFromObject(data)
  } catch (err) {
    window.logger.warn('Failed to load config overrides file:', err)
  }
}

// Experience system multiplier (adjusts how quickly units gain XP)
export let XP_MULTIPLIER = 3
export let BUILDING_KILL_XP_FACTOR = 1.0

export function setXpMultiplier(value) {
  XP_MULTIPLIER = value
}

export function setBuildingKillXpFactor(value) {
  BUILDING_KILL_XP_FACTOR = value
}

// config.js
export const TILE_SIZE = 32
export const MIN_MAP_TILES = 25
export const DEFAULT_MAP_TILES_X = 200
export const DEFAULT_MAP_TILES_Y = 200
export let MAP_TILES_X = DEFAULT_MAP_TILES_X
export let MAP_TILES_Y = DEFAULT_MAP_TILES_Y

export function setMapDimensions(widthTiles, heightTiles) {
  const normalizedWidth = Number.isFinite(widthTiles) ? Math.floor(widthTiles) : DEFAULT_MAP_TILES_X
  const normalizedHeight = Number.isFinite(heightTiles) ? Math.floor(heightTiles) : DEFAULT_MAP_TILES_Y

  MAP_TILES_X = Math.max(MIN_MAP_TILES, normalizedWidth)
  MAP_TILES_Y = Math.max(MIN_MAP_TILES, normalizedHeight)

  return { width: MAP_TILES_X, height: MAP_TILES_Y }
}

export function getMapDimensions() {
  return { width: MAP_TILES_X, height: MAP_TILES_Y }
}

export function getMapWidth() {
  return MAP_TILES_X * TILE_SIZE
}

export function getMapHeight() {
  return MAP_TILES_Y * TILE_SIZE
}
// Approximate real world length of one tile in meters (for speed calculations)
export const TILE_LENGTH_METERS = 1000

// Cursor range display: 10 meters per tile for attack range visualization
export const CURSOR_METERS_PER_TILE = 10
export const SAFE_RANGE_ENABLED = false
export let CREW_KILL_CHANCE = 0.25 // 25% chance to kill a crew member on hit

export function setCrewKillChance(value) {
  CREW_KILL_CHANCE = value
}

// Toggle to allow selecting enemy units to view their HUD only
export let ENABLE_ENEMY_SELECTION = true

export function setEnemySelectionEnabled(value) {
  ENABLE_ENEMY_SELECTION = value
}

// Toggle to allow issuing commands to enemy units when selected
export let ENABLE_ENEMY_CONTROL = false

export function setEnemyControlEnabled(value) {
  ENABLE_ENEMY_CONTROL = value
}

// Sound configuration
export const MASTER_VOLUME = 0.25  // Default to 50% volume

// Targeting spread for tanks and turrets (in pixels, about 3/4 of a tile for more noticeable inaccuracy)
export let TARGETING_SPREAD = TILE_SIZE * 0.75

export function setTargetingSpread(value) {
  TARGETING_SPREAD = value
}

// HARVESTER_CAPPACITY is now 1 (so a harvester unloads as soon as it harvests one unit)
export let HARVESTER_CAPPACITY = 1

export function setHarvesterCapacity(value) {
  HARVESTER_CAPPACITY = value
}

// Harvester unload time (in milliseconds)
export let HARVESTER_UNLOAD_TIME = 5000  // 5 seconds (2x faster than before)

// Harvester XP uses full-unload equivalents so each star takes 10 full unloads.
export const HARVESTER_XP_FULL_UNLOADS_PER_STAR = 10

export function setHarvesterUnloadTime(value) {
  HARVESTER_UNLOAD_TIME = value
}

// Capacity of tanker truck supply tank
export let TANKER_SUPPLY_CAPACITY = 40000

export function setTankerSupplyCapacity(value) {
  TANKER_SUPPLY_CAPACITY = value
}

// Fallback colors for tiles when images aren't available
export const TILE_COLORS = {
  land: '#A0522D',
  water: '#1E90FF',
  rock: '#808080',
  street: '#D3D3D3',
  ore: '#FFD700',
  seedCrystal: '#FF5555',
  sulfur: '#F4E04D',
  building: 'transparent' // Buildings should be transparent so background shows through
}

export const GRAPHICS_SETTINGS_STORAGE_KEY = 'rts_graphics_settings'

let RENDERER_BACKEND_CHOICE = 'auto'
let ACTIVE_RENDERER_BACKEND = null
let probeGeneration = 0
let rendererBackendProbePending = false
let rendererBackendFailureSummary = null
let rendererBackendResolvePromise = Promise.resolve('webgl')

function clampNumber(value, min, max, fallback) {
  const numericValue = Number(value)
  if (!Number.isFinite(numericValue)) {
    return fallback
  }

  return Math.min(max, Math.max(min, numericValue))
}

function persistedRendererBackend() {
  return RENDERER_BACKEND_CHOICE === 'auto' ? 'auto' : RENDERER_BACKEND_CHOICE
}

function saveGraphicsSettingsToIndexedDb() {
  try {
    setStoredItem(
      GRAPHICS_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        useProceduralWaterRendering: USE_PROCEDURAL_WATER_RENDERING,
        bridgePillarWaves: BRIDGE_PILLAR_WAVES,
        useOceanWaterRendering: USE_OCEAN_WATER_RENDERING,
        waterEffectTone: WATER_EFFECT_TONE,
        waterEffectSaturation: WATER_EFFECT_SATURATION,
        waterEffectZoom: WATER_EFFECT_ZOOM,
        waterEffectStrength: WATER_EFFECT_STRENGTH,
        waterEffectSpeed: WATER_EFFECT_SPEED,
        coastalShallowsEnabled: COASTAL_SHALLOWS_ENABLED,
        coastalShallowsLength: COASTAL_SHALLOWS_LENGTH,
        waterWaveDirection: WATER_WAVE_DIRECTION,
        unitShadowsEnabled: UNIT_SHADOWS_ENABLED,
        detailedSelectionHudEnabled: DETAILED_SELECTION_HUD_ENABLED,
        smokeRenderingEnabled: SMOKE_RENDERING_ENABLED,
        renderPixelDensity: RENDER_PIXEL_DENSITY,
        crystalGlowEnabled: CRYSTAL_GLOW_ENABLED,
        largeExplosionVisualRadius: LARGE_EXPLOSION_VISUAL_RADIUS,
        unitShadowOffset: UNIT_SHADOW_OFFSET,
        unitShadowDirection: UNIT_SHADOW_DIRECTION,
        unitShadowStartStretch: UNIT_SHADOW_START_STRETCH,
        unitShadowEndStretch: UNIT_SHADOW_END_STRETCH,
        unitShadowSize: UNIT_SHADOW_SIZE,
        unitShadowOpacity: UNIT_SHADOW_OPACITY,
        unitShadowBlur: UNIT_SHADOW_BLUR,
        navalShadowsEnabled: NAVAL_SHADOWS_ENABLED,
        navalShadowOffsetX: NAVAL_SHADOW_OFFSET_X,
        navalShadowOffsetY: NAVAL_SHADOW_OFFSET_Y,
        navalShadowOpacity: NAVAL_SHADOW_OPACITY,
        mobileCanvasPixelRatioCap: MOBILE_CANVAS_PIXEL_RATIO_CAP,
        rendererBackend: persistedRendererBackend(),
        rendererBackendChoice: RENDERER_BACKEND_CHOICE
      })
    )
  } catch (error) {
    window.logger?.warn('Failed to persist graphics settings to IndexedDB:', error)
  }
}

function requestGraphicsSettingsRender() {
  if (typeof window === 'undefined') {
    return
  }

  document.dispatchEvent(new window.CustomEvent('water-graphics-preparation'))
  window.gameInstance?.gameLoop?.requestRender?.()
}

export function loadGraphicsSettingsFromIndexedDb(serialized = undefined) {
  try {
    const stored = serialized === undefined ? getStoredItem(GRAPHICS_SETTINGS_STORAGE_KEY) : serialized
    if (!stored) {
      return
    }

    const parsed = JSON.parse(stored)
    // Procedural water is the only water renderer; a stored legacy
    // useProceduralWaterRendering=false value is ignored.

    BRIDGE_PILLAR_WAVES = parsed?.bridgePillarWaves !== false
    USE_OCEAN_WATER_RENDERING = parsed?.useOceanWaterRendering !== false
    WATER_EFFECT_TONE = clampNumber(parsed?.waterEffectTone, -1, 1, WATER_EFFECT_TONE)
    WATER_EFFECT_SATURATION = clampNumber(parsed?.waterEffectSaturation, 0, 2, WATER_EFFECT_SATURATION)
    WATER_EFFECT_ZOOM = clampNumber(parsed?.waterEffectZoom, 0.05, 2, WATER_EFFECT_ZOOM)
    WATER_EFFECT_STRENGTH = clampNumber(parsed?.waterEffectStrength, 0, 2, WATER_EFFECT_STRENGTH)
    WATER_EFFECT_SPEED = clampNumber(parsed?.waterEffectSpeed, 0, 3, WATER_EFFECT_SPEED)
    MOBILE_CANVAS_PIXEL_RATIO_CAP = clampNumber(parsed?.mobileCanvasPixelRatioCap, 1, 3, MOBILE_CANVAS_PIXEL_RATIO_CAP)
    COASTAL_SHALLOWS_ENABLED = typeof parsed?.coastalShallowsEnabled === 'boolean' ? parsed.coastalShallowsEnabled : COASTAL_SHALLOWS_ENABLED
    COASTAL_SHALLOWS_LENGTH = clampNumber(parsed?.coastalShallowsLength, 10, 100, COASTAL_SHALLOWS_LENGTH)
    WATER_WAVE_DIRECTION = clampNumber(parsed?.waterWaveDirection, 0, 360, WATER_WAVE_DIRECTION)
    UNIT_SHADOWS_ENABLED = typeof parsed?.unitShadowsEnabled === 'boolean' ? parsed.unitShadowsEnabled : UNIT_SHADOWS_ENABLED
    DETAILED_SELECTION_HUD_ENABLED = parsed?.detailedSelectionHudEnabled !== false
    SMOKE_RENDERING_ENABLED = parsed?.smokeRenderingEnabled !== false
    RENDER_PIXEL_DENSITY = normalizeRenderPixelDensity(parsed?.renderPixelDensity)
    CRYSTAL_GLOW_ENABLED = typeof parsed?.crystalGlowEnabled === 'boolean' ? parsed.crystalGlowEnabled : CRYSTAL_GLOW_ENABLED
    LARGE_EXPLOSION_VISUAL_RADIUS = clampNumber(parsed?.largeExplosionVisualRadius, 16, 160, LARGE_EXPLOSION_VISUAL_RADIUS)
    UNIT_SHADOW_OFFSET = clampNumber(parsed?.unitShadowOffset ?? parsed?.unitShadowLength, 0, 1.5, UNIT_SHADOW_OFFSET)
    UNIT_SHADOW_DIRECTION = clampNumber(parsed?.unitShadowDirection, 0, 360, UNIT_SHADOW_DIRECTION)
    UNIT_SHADOW_START_STRETCH = clampNumber(parsed?.unitShadowStartStretch, 0.5, 2, UNIT_SHADOW_START_STRETCH)
    UNIT_SHADOW_END_STRETCH = clampNumber(parsed?.unitShadowEndStretch, 0.5, 3, UNIT_SHADOW_END_STRETCH)
    UNIT_SHADOW_SIZE = clampNumber(parsed?.unitShadowSize, 0.5, 2, UNIT_SHADOW_SIZE)
    UNIT_SHADOW_OPACITY = clampNumber(parsed?.unitShadowOpacity, 0, 1, UNIT_SHADOW_OPACITY)
    UNIT_SHADOW_BLUR = clampNumber(parsed?.unitShadowBlur, 0, 12, UNIT_SHADOW_BLUR)
    NAVAL_SHADOWS_ENABLED = typeof parsed?.navalShadowsEnabled === 'boolean' ? parsed.navalShadowsEnabled : NAVAL_SHADOWS_ENABLED
    NAVAL_SHADOW_OFFSET_X = clampNumber(parsed?.navalShadowOffsetX, -TILE_SIZE, TILE_SIZE, NAVAL_SHADOW_OFFSET_X)
    NAVAL_SHADOW_OFFSET_Y = clampNumber(parsed?.navalShadowOffsetY, -TILE_SIZE, TILE_SIZE, NAVAL_SHADOW_OFFSET_Y)
    NAVAL_SHADOW_OPACITY = clampNumber(parsed?.navalShadowOpacity, 0, 1, NAVAL_SHADOW_OPACITY)
    applyStoredRendererBackendChoice(parsed)
  } catch (error) {
    window.logger?.warn('Failed to load graphics settings from IndexedDB:', error)
  }
}

function applyStoredRendererBackendChoice(parsed) {
  RENDERER_BACKEND_CHOICE = migrateRendererBackendChoice(parsed)
  if (RENDERER_BACKEND_CHOICE === 'webgl') {
    RENDERER_BACKEND = 'webgl'
    ACTIVE_RENDERER_BACKEND = 'webgl'
  }
}

function hasLiveWebGPUDevice() {
  return globalThis.window?.gameInstance?.renderer?.webgpuRenderer?.status === 'ready'
}

function requestWebGPURetry() {
  globalThis.window?.gameInstance?.renderer?.requestWebGPUAttempt?.()
}

// Water is always rendered procedurally (CPU pass / WebGL / WebGPU). The
// classic bitmap water sprite sheet was removed.
export const USE_PROCEDURAL_WATER_RENDERING = true

export function setUseProceduralWaterRendering() {
  return USE_PROCEDURAL_WATER_RENDERING
}

export let BRIDGE_PILLAR_WAVES = true

export function setBridgePillarWaves(enabled) {
  BRIDGE_PILLAR_WAVES = Boolean(enabled)
  saveGraphicsSettingsToIndexedDb()
  if (typeof window !== 'undefined') window.gameInstance?.gameLoop?.requestRender?.()
  return BRIDGE_PILLAR_WAVES
}

// The preference stays enabled even when a renderer temporarily falls back.
export let USE_OCEAN_WATER_RENDERING = true

export function setUseOceanWaterRendering(enabled) {
  USE_OCEAN_WATER_RENDERING = Boolean(enabled)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return USE_OCEAN_WATER_RENDERING
}

// Mobile terrain (map ground) DPR cap. 2x keeps the ground sharp on retina phones; the
// CanvasManager terrain-density governor steps it down when frames miss the target.
export let MOBILE_CANVAS_PIXEL_RATIO_CAP = 2

export function setMobileCanvasPixelRatioCap(value) {
  MOBILE_CANVAS_PIXEL_RATIO_CAP = clampNumber(value, 1, 3, MOBILE_CANVAS_PIXEL_RATIO_CAP)
  saveGraphicsSettingsToIndexedDb()
  if (typeof window !== 'undefined') {
    window.gameInstance?.canvasManager?.resetAdaptivePixelRatioCap?.()
  }
  requestGraphicsSettingsRender()
  return MOBILE_CANVAS_PIXEL_RATIO_CAP
}

export let RENDERER_BACKEND = 'webgl'

export function getRendererBackendChoice() {
  return RENDERER_BACKEND_CHOICE
}

export function getActiveRendererBackend() {
  return ACTIVE_RENDERER_BACKEND
}

function writeRendererBackendStatus() {
  const status = globalThis.document?.getElementById?.('settingsRendererBackendStatus')
  if (status) status.textContent = getRendererBackendStatusText()
}

export function setRendererBackendFailureSummary(summary) {
  const next = summary ? String(summary) : null
  if (rendererBackendFailureSummary === next) return false
  rendererBackendFailureSummary = next
  writeRendererBackendStatus()
  return true
}

export function noteActiveRendererBackend(backend) {
  if (backend !== 'webgl' && backend !== 'webgpu') return ACTIVE_RENDERER_BACKEND
  if (ACTIVE_RENDERER_BACKEND === backend) return ACTIVE_RENDERER_BACKEND
  ACTIVE_RENDERER_BACKEND = backend
  writeRendererBackendStatus()
  return ACTIVE_RENDERER_BACKEND
}

export function getRendererBackendStatusText() {
  const locale = resolveUiLocale()
  if (rendererBackendProbePending && RENDERER_BACKEND_CHOICE !== 'webgl') {
    return uiText('settings.renderer.checking', locale)
  }
  return describeRendererBackendStatus({
    choice: RENDERER_BACKEND_CHOICE,
    requested: RENDERER_BACKEND,
    active: ACTIVE_RENDERER_BACKEND,
    failureSummary: rendererBackendFailureSummary,
    frame: getRendererFrameReport(),
    locale
  })
}

/**
 * Once per terrain frame. The settings line is rewritten only when the
 * drawing backend or the fallback reason actually changes.
 */
export function publishRenderedTerrainFrame({
  drawing = null,
  phase = null,
  reasonCode = null,
  failureSummary = null
} = {}) {
  const resolvedPhase = phase || (drawing === 'webgpu' ? 'active' : null)
  if (resolvedPhase === 'active' || drawing === 'webgpu') {
    rendererBackendFailureSummary = null
  } else if (reasonCode === 'failed') {
    rendererBackendFailureSummary = failureSummary ? String(failureSummary) : null
  }

  const reportChanged = recordRendererFrame({
    drawing,
    phase: resolvedPhase,
    reasonCode,
    failureSummary: reasonCode === 'failed' ? rendererBackendFailureSummary : failureSummary
  })
  const activeBackend = (resolvedPhase === 'fallback' || resolvedPhase === 'starting')
    ? 'webgl'
    : (drawing === 'webgl' || drawing === 'webgpu' ? drawing : null)
  const activeChanged = Boolean(activeBackend) && ACTIVE_RENDERER_BACKEND !== activeBackend
  if (activeChanged) ACTIVE_RENDERER_BACKEND = activeBackend
  if (reportChanged || activeChanged) writeRendererBackendStatus()
}

export function whenRendererBackendResolved() {
  return rendererBackendResolvePromise
}

export function resetRendererBackendStateForTests() {
  probeGeneration += 1
  rendererBackendProbePending = false
  rendererBackendFailureSummary = null
  RENDERER_BACKEND_CHOICE = 'auto'
  RENDERER_BACKEND = 'webgl'
  ACTIVE_RENDERER_BACKEND = null
  resetRendererFrameReport()
  rendererBackendResolvePromise = Promise.resolve(RENDERER_BACKEND)
}

export function resolveRendererBackendAvailability(probe = probeWebGPUAvailability) {
  const generation = ++probeGeneration
  if (RENDERER_BACKEND_CHOICE === 'webgl') {
    rendererBackendProbePending = false
    RENDERER_BACKEND = 'webgl'
    ACTIVE_RENDERER_BACKEND = 'webgl'
    rendererBackendResolvePromise = Promise.resolve(RENDERER_BACKEND)
    return rendererBackendResolvePromise
  }

  if (hasLiveWebGPUDevice()) {
    rendererBackendProbePending = false
    RENDERER_BACKEND = 'webgpu'
    ACTIVE_RENDERER_BACKEND = 'webgpu'
    rendererBackendResolvePromise = Promise.resolve(RENDERER_BACKEND)
    return rendererBackendResolvePromise
  }

  rendererBackendProbePending = true
  rendererBackendResolvePromise = Promise.resolve()
    .then(() => probe())
    .catch(() => false)
    .then(available => {
      if (generation !== probeGeneration) return RENDERER_BACKEND
      rendererBackendProbePending = false
      if (RENDERER_BACKEND_CHOICE === 'webgl') {
        RENDERER_BACKEND = 'webgl'
        ACTIVE_RENDERER_BACKEND = 'webgl'
        return RENDERER_BACKEND
      }
      const usable = Boolean(available) || hasLiveWebGPUDevice()
      RENDERER_BACKEND = resolveRequestedRendererBackend(RENDERER_BACKEND_CHOICE, usable)
      if (RENDERER_BACKEND === 'webgpu') {
        if (ACTIVE_RENDERER_BACKEND === 'webgl') ACTIVE_RENDERER_BACKEND = null
        requestWebGPURetry()
      } else {
        ACTIVE_RENDERER_BACKEND = 'webgl'
      }
      return RENDERER_BACKEND
    })
  return rendererBackendResolvePromise
}

export function setRendererBackend(value) {
  RENDERER_BACKEND_CHOICE = normalizeRendererBackendChoice(value) || 'webgl'
  saveGraphicsSettingsToIndexedDb()
  const pending = resolveRendererBackendAvailability()
  void pending.then(() => {
    requestGraphicsSettingsRender()
  })
  return pending.then(() => RENDERER_BACKEND_CHOICE)
}

// Water tone controls the palette blend from cooler blue toward greener teal.
export let WATER_EFFECT_TONE = 0.35

export function setWaterEffectTone(value) {
  WATER_EFFECT_TONE = clampNumber(value, -1, 1, WATER_EFFECT_TONE)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return WATER_EFFECT_TONE
}

// Water saturation multiplier for procedural rendering.
export let WATER_EFFECT_SATURATION = 0.4

export function setWaterEffectSaturation(value) {
  WATER_EFFECT_SATURATION = clampNumber(value, 0, 2, WATER_EFFECT_SATURATION)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return WATER_EFFECT_SATURATION
}

// Procedural water world zoom. Higher values zoom the animated pattern farther out.
export let WATER_EFFECT_ZOOM = 0.2

export function setWaterEffectZoom(value) {
  const numericValue = Number(value)
  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return WATER_EFFECT_ZOOM
  }

  WATER_EFFECT_ZOOM = numericValue
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return WATER_EFFECT_ZOOM
}

export let WATER_EFFECT_STRENGTH = 1
export let WATER_EFFECT_SPEED = 1

export function setWaterEffectStrength(value) {
  WATER_EFFECT_STRENGTH = clampNumber(value, 0, 2, WATER_EFFECT_STRENGTH)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return WATER_EFFECT_STRENGTH
}

export function setWaterEffectSpeed(value) {
  WATER_EFFECT_SPEED = clampNumber(value, 0, 3, WATER_EFFECT_SPEED)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return WATER_EFFECT_SPEED
}

export let COASTAL_SHALLOWS_ENABLED = true
export let COASTAL_SHALLOWS_LENGTH = 15
export let WATER_WAVE_DIRECTION = 0
export let UNIT_SHADOWS_ENABLED = true
export let DETAILED_SELECTION_HUD_ENABLED = true
export let SMOKE_RENDERING_ENABLED = true
export let RENDER_PIXEL_DENSITY = null

function normalizeRenderPixelDensity(value) {
  return value === 1 || value === 2 || value === 3 ? value : null
}

export function setGraphicsTunerOptions(values, { persist = true, notify = true } = {}) {
  if (typeof values.shadows === 'boolean') UNIT_SHADOWS_ENABLED = values.shadows
  if (typeof values.selectionHud === 'boolean') DETAILED_SELECTION_HUD_ENABLED = values.selectionHud
  if (typeof values.smoke === 'boolean') SMOKE_RENDERING_ENABLED = values.smoke
  if (typeof values.oceanWater === 'boolean') USE_OCEAN_WATER_RENDERING = values.oceanWater
  if (typeof values.coastalShallows === 'boolean') COASTAL_SHALLOWS_ENABLED = values.coastalShallows
  if (Object.hasOwn(values, 'density')) RENDER_PIXEL_DENSITY = normalizeRenderPixelDensity(values.density)
  if (persist) saveGraphicsSettingsToIndexedDb()
  if (notify) requestGraphicsSettingsRender()
}
export let CRYSTAL_GLOW_ENABLED = true
// Cosmetic only: tank shell impacts render at half this large-blast baseline.
export let LARGE_EXPLOSION_VISUAL_RADIUS = TILE_SIZE * 2
export let UNIT_SHADOW_OFFSET = 0.8
export let UNIT_SHADOW_DIRECTION = 69
export let UNIT_SHADOW_START_STRETCH = 2
export let UNIT_SHADOW_END_STRETCH = 2.9
export let UNIT_SHADOW_SIZE = 1.8
export let UNIT_SHADOW_OPACITY = 0.45
export let UNIT_SHADOW_BLUR = 6.5
export let NAVAL_SHADOWS_ENABLED = true
export let NAVAL_SHADOW_OFFSET_X = 6
export let NAVAL_SHADOW_OFFSET_Y = 8
export let NAVAL_SHADOW_OPACITY = 0.25
export function setCoastalShallowsEnabled(value) {
  COASTAL_SHALLOWS_ENABLED = Boolean(value)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return COASTAL_SHALLOWS_ENABLED
}
export function setCoastalShallowsLength(value) {
  COASTAL_SHALLOWS_LENGTH = clampNumber(value, 10, 100, COASTAL_SHALLOWS_LENGTH)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return COASTAL_SHALLOWS_LENGTH
}
export function setWaterWaveDirection(value) {
  WATER_WAVE_DIRECTION = clampNumber(value, 0, 360, WATER_WAVE_DIRECTION)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return WATER_WAVE_DIRECTION
}
export function setUnitShadowsEnabled(value) {
  UNIT_SHADOWS_ENABLED = Boolean(value)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return UNIT_SHADOWS_ENABLED
}
function applyNavalShadowSetting(value) {
  saveGraphicsSettingsToIndexedDb()
  globalThis.window?.gameInstance?.gameLoop?.requestRender?.()
  return value
}
export function setNavalShadowsEnabled(value) {
  NAVAL_SHADOWS_ENABLED = Boolean(value)
  return applyNavalShadowSetting(NAVAL_SHADOWS_ENABLED)
}
export function setNavalShadowOffsetX(value) {
  NAVAL_SHADOW_OFFSET_X = clampNumber(value, -TILE_SIZE, TILE_SIZE, NAVAL_SHADOW_OFFSET_X)
  return applyNavalShadowSetting(NAVAL_SHADOW_OFFSET_X)
}
export function setNavalShadowOffsetY(value) {
  NAVAL_SHADOW_OFFSET_Y = clampNumber(value, -TILE_SIZE, TILE_SIZE, NAVAL_SHADOW_OFFSET_Y)
  return applyNavalShadowSetting(NAVAL_SHADOW_OFFSET_Y)
}
export function setNavalShadowOpacity(value) {
  NAVAL_SHADOW_OPACITY = clampNumber(value, 0, 1, NAVAL_SHADOW_OPACITY)
  return applyNavalShadowSetting(NAVAL_SHADOW_OPACITY)
}
export function setCrystalGlowEnabled(value) {
  CRYSTAL_GLOW_ENABLED = Boolean(value)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return CRYSTAL_GLOW_ENABLED
}
export function setLargeExplosionVisualRadius(value) {
  LARGE_EXPLOSION_VISUAL_RADIUS = clampNumber(value, 16, 160, LARGE_EXPLOSION_VISUAL_RADIUS)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return LARGE_EXPLOSION_VISUAL_RADIUS
}
export function setUnitShadowOffset(value) {
  UNIT_SHADOW_OFFSET = clampNumber(value, 0, 1.5, UNIT_SHADOW_OFFSET)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return UNIT_SHADOW_OFFSET
}
export function setUnitShadowStartStretch(value) { return setShadowNumber('start', value, 0.5, 2) }
export function setUnitShadowEndStretch(value) { return setShadowNumber('end', value, 0.5, 3) }
export function setUnitShadowSize(value) { return setShadowNumber('size', value, 0.5, 2) }
export function setUnitShadowOpacity(value) { return setShadowNumber('opacity', value, 0, 1) }
export function setUnitShadowBlur(value) { return setShadowNumber('blur', value, 0, 12) }
function setShadowNumber(name, value, min, max) {
  const variables = { start: UNIT_SHADOW_START_STRETCH, end: UNIT_SHADOW_END_STRETCH, size: UNIT_SHADOW_SIZE, opacity: UNIT_SHADOW_OPACITY, blur: UNIT_SHADOW_BLUR }
  const next = clampNumber(value, min, max, variables[name])
  if (name === 'start') UNIT_SHADOW_START_STRETCH = next
  if (name === 'end') UNIT_SHADOW_END_STRETCH = next
  if (name === 'size') UNIT_SHADOW_SIZE = next
  if (name === 'opacity') UNIT_SHADOW_OPACITY = next
  if (name === 'blur') UNIT_SHADOW_BLUR = next
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return next
}
export function setUnitShadowDirection(value) {
  UNIT_SHADOW_DIRECTION = clampNumber(value, 0, 360, UNIT_SHADOW_DIRECTION)
  saveGraphicsSettingsToIndexedDb()
  requestGraphicsSettingsRender()
  return UNIT_SHADOW_DIRECTION
}

loadGraphicsSettingsFromIndexedDb()

// Enable/disable texture usage (for performance testing/fallback)
export const USE_TEXTURES = true

// Enable/disable tank image-based rendering (T key to toggle during gameplay)
export const USE_TANK_IMAGES = true

export const INERTIA_DECAY = 0.983  // Increased from 0.95 to make inertia 3x longer
export let INERTIA_STOP_THRESHOLD = 1  // Velocity magnitude below this stops inertia entirely

export function setInertiaStopThreshold(value) {
  INERTIA_STOP_THRESHOLD = value
}
// Wreck impact physics tuning (bullet/explosion impacts)
export const WRECK_IMPACT_FORCE_MULTIPLIER = 0.02 // Scales how far wrecks are tossed per point of damage
export const WRECK_INERTIA_DECAY = 0.92 // Controls how quickly tossed wrecks slow down

// Collision bounce tuning (unit vs unit)
export const COLLISION_BOUNCE_REMOTE_BOOST = 1.5 // Extra impulse when player is actively remote-controlling
export const COLLISION_BOUNCE_SPEED_FACTOR = 0.8 // Contribution of speed to impulse
export const COLLISION_BOUNCE_OVERLAP_FACTOR = 0.2 // Contribution of overlap to impulse
export const COLLISION_BOUNCE_MIN = 0.3 // Clamp min impulse
export const COLLISION_BOUNCE_MAX = 2.2 // Clamp max impulse
export const COLLISION_RECOIL_FACTOR_FAST = 0.35 // Portion of impulse applied as recoil to the faster unit
export const COLLISION_RECOIL_MAX_FAST = 0.8 // Max recoil magnitude for faster unit
export const COLLISION_RECOIL_PUSH_OTHER_FACTOR = 0.25 // Portion of impulse nudging the faster unit when the slower bounces (for separation)
export const COLLISION_RECOIL_PUSH_OTHER_MAX = 0.6 // Max of that nudge
export const COLLISION_SEPARATION_SCALE = 0.6 // How much to separate positions based on overlap
export const COLLISION_SEPARATION_MAX = 4 // Max separation distance
export const COLLISION_SEPARATION_MIN = 0.5 // Min separation distance
export const COLLISION_NORMAL_DAMPING_MULT = 1.1 // How strongly to damp velocity along collision normal
export const COLLISION_NORMAL_DAMPING_MAX = 1.2 // Max damping amount

// Collision damage and avoidance for airborne units
export const AIR_COLLISION_AVOID_RADIUS = 60 // Radius (in pixels) for airborne traffic avoidance sampling
export const AIR_COLLISION_AVOID_FORCE = 0.35 // Strength of avoidance steering for airborne units
export const AIR_COLLISION_AVOID_MAX_NEIGHBORS = 6 // Maximum nearby airborne neighbors considered for avoidance
export const AIR_COLLISION_TIME_HORIZON = 0.9 // Seconds ahead to project when steering airborne traffic apart

// Collision bounce tuning (unit vs static obstacles)
export let STATIC_COLLISION_BOUNCE_MULT = 0.75 // Velocity contribution when bouncing off static obstacles

export function setStaticCollisionBounceMult(value) {
  STATIC_COLLISION_BOUNCE_MULT = value
}

export let STATIC_COLLISION_BOUNCE_OVERLAP = 0.1 // Overlap contribution when bouncing off static obstacles

export function setStaticCollisionBounceOverlap(value) {
  STATIC_COLLISION_BOUNCE_OVERLAP = value
}

export let STATIC_COLLISION_BOUNCE_MIN = 0.1 // Minimum bounce impulse against static obstacles

export function setStaticCollisionBounceMin(value) {
  STATIC_COLLISION_BOUNCE_MIN = value
}

export let STATIC_COLLISION_BOUNCE_MAX = 2 // Maximum bounce impulse against static obstacles

export function setStaticCollisionBounceMax(value) {
  STATIC_COLLISION_BOUNCE_MAX = value
}

// Collision bounce tuning (unit vs wreck)
export const WRECK_COLLISION_REMOTE_BOOST = 1.1 // Stronger boost when remote-controlling
export const WRECK_COLLISION_SPEED_FACTOR = 0.75
export const WRECK_COLLISION_OVERLAP_FACTOR = 0.1
export const WRECK_COLLISION_MIN = 0.4
export const WRECK_COLLISION_MAX = 2.5
export const WRECK_COLLISION_RECOIL_FACTOR_UNIT = 0.25 // Recoil applied to unit when wreck is slower
export const WRECK_COLLISION_RECOIL_MAX_UNIT = 0.6
// Maximum arrow-key speed (pixels per 60 Hz reference frame).
export let KEYBOARD_SCROLL_SPEED = 32

export function setKeyboardScrollSpeed(value) {
  KEYBOARD_SCROLL_SPEED = value
}

export let KEYBOARD_SCROLL_ACCELERATION = 1200 // CSS pixels/second² while held
export let KEYBOARD_SCROLL_DECELERATION = 2400 // CSS pixels/second² when reversing
export let KEYBOARD_SCROLL_AUTO_BRAKE = 1200 // CSS pixels/second² after release
export let INVERT_TOUCH_MAP_SCROLL = false

export function setInvertTouchMapScroll(value) {
  INVERT_TOUCH_MAP_SCROLL = Boolean(value)
}

export function setKeyboardScrollAcceleration(value) {
  if (Number.isFinite(value) && value > 0) KEYBOARD_SCROLL_ACCELERATION = value
}

export function setKeyboardScrollDeceleration(value) {
  if (Number.isFinite(value) && value > 0) KEYBOARD_SCROLL_DECELERATION = value
}

export function setKeyboardScrollAutoBrake(value) {
  if (Number.isFinite(value) && value >= 0) KEYBOARD_SCROLL_AUTO_BRAKE = value
}

// Desktop edge auto-scroll speed (pixels per millisecond)
export let DESKTOP_EDGE_AUTOSCROLL_SPEED = 0.3

export function setDesktopEdgeAutoscrollSpeed(value) {
  DESKTOP_EDGE_AUTOSCROLL_SPEED = value
}

// Desktop edge auto-scroll enabled toggle
export let DESKTOP_EDGE_AUTOSCROLL_ENABLED = false

export function setDesktopEdgeAutoscrollEnabled(value) {
  DESKTOP_EDGE_AUTOSCROLL_ENABLED = Boolean(value)
}

export const DEFAULT_MAP_ACTION_LONG_PRESS_MS = 250
export let MAP_ACTION_LONG_PRESS_MS = DEFAULT_MAP_ACTION_LONG_PRESS_MS
export function setMapActionLongPressMs(value) {
  const ms = Number(value)
  if (!Number.isFinite(ms)) return false
  MAP_ACTION_LONG_PRESS_MS = Math.max(150, Math.min(5000, Math.round(ms)))
  setStoredItem('rts_map_action_long_press_ms', String(MAP_ACTION_LONG_PRESS_MS))
  return true
}

export function loadMapActionLongPressSetting() {
  const stored = getStoredItem('rts_map_action_long_press_ms')
  if (stored !== null && Number.isFinite(Number(stored))) {
    MAP_ACTION_LONG_PRESS_MS = Math.max(150, Math.min(5000, Math.round(Number(stored))))
  }
}

export let UNIT_PICKER_VISIBLE_ROWS = 5
export let UNIT_PICKER_SCROLL_SPEED = 12

export function setUnitPickerVisibleRows(value) {
  if (!Number.isFinite(value)) return
  UNIT_PICKER_VISIBLE_ROWS = Math.max(1, Math.min(15, Math.round(value)))
  setStoredItem('rts_unit_picker_visible_rows', String(UNIT_PICKER_VISIBLE_ROWS))
}

export function setUnitPickerScrollSpeed(value) {
  if (!Number.isFinite(value)) return
  UNIT_PICKER_SCROLL_SPEED = Math.max(1, Math.min(40, value))
  setStoredItem('rts_unit_picker_scroll_speed', String(UNIT_PICKER_SCROLL_SPEED))
}

export function loadUnitPickerSettings() {
  const rows = getStoredItem('rts_unit_picker_visible_rows')
  const speed = getStoredItem('rts_unit_picker_scroll_speed')
  if (rows !== null) setUnitPickerVisibleRows(Number(rows))
  if (speed !== null) setUnitPickerScrollSpeed(Number(speed))
}

export let SWIPE_MINI_LIST_SCALE = 0.5

export function setSwipeMiniListScale(value) {
  if (!Number.isFinite(value)) return
  SWIPE_MINI_LIST_SCALE = Math.max(0.25, Math.min(1, value))
  setStoredItem('rts_swipe_mini_list_scale', String(SWIPE_MINI_LIST_SCALE))
}

export function loadSwipeMiniListSettings() {
  const scale = getStoredItem('rts_swipe_mini_list_scale')
  if (scale !== null) setSwipeMiniListScale(Number(scale))
}

// Long-press duration to show production tooltips (in milliseconds)
export let LONG_PRESS_MS = 250

export function setLongPressMs(value) {
  LONG_PRESS_MS = value
}

// Number of commands retained for cheat console ArrowUp/ArrowDown history recall
export let CHEAT_CONSOLE_HISTORY_LIMIT = 10

export function setCheatConsoleHistoryLimit(value) {
  const numericValue = Number(value)
  if (!Number.isFinite(numericValue)) {
    return CHEAT_CONSOLE_HISTORY_LIMIT
  }

  CHEAT_CONSOLE_HISTORY_LIMIT = Math.max(1, Math.floor(numericValue))
  return CHEAT_CONSOLE_HISTORY_LIMIT
}

// Increase tank range by 50% (for example, from 6 to 9 tiles)
export let TANK_FIRE_RANGE = 9
export const ROCKET_TANK_RANGE_MULTIPLIER = 1.8

// Apache helicopters should maintain a slightly closer standoff distance than
// their original configuration. Apply a shared reduction factor so both
// autonomous and remote-controlled logic can stay in sync when calculating
// their maximum engagement range.
export const APACHE_RANGE_REDUCTION = 2 / 3

export function setTankFireRange(value) {
  const previous = TANK_FIRE_RANGE
  TANK_FIRE_RANGE = value
  if (SERVICE_DISCOVERY_RANGE === previous) {
    SERVICE_DISCOVERY_RANGE = value
  }
}

// Service vehicle detection range when in alert mode (defaults to tank fire range)
export let SERVICE_DISCOVERY_RANGE = TANK_FIRE_RANGE

export function setServiceDiscoveryRange(value) {
  SERVICE_DISCOVERY_RANGE = value
}

// Effective service range for utility vehicles (defaults to close support distance)
export let SERVICE_SERVING_RANGE = 1.75 * 1.25

export function setServiceServingRange(value) {
  SERVICE_SERVING_RANGE = value
}

// Maximum allowed empty tile gap between connected buildings (Chebyshev distance)
export const MAX_BUILDING_GAP_TILES = 3
// Backwards-compatible export for systems that still consume the old name
export const BUILDING_PROXIMITY_RANGE = MAX_BUILDING_GAP_TILES

// Shadow of War configuration
export const SHADOW_OF_WAR_CONFIG = {
  tilePadding: 0.5,
  rocketRangeMultiplier: ROCKET_TANK_RANGE_MULTIPLIER,
  defaultNonCombatRange: 2,
  harvesterRange: 5,
  initialBaseDiscoveryRadius: 10,
  baseVisibilityBorder: 4
}

// Tank constants
export let DEFAULT_ROTATION_SPEED = 0.05 // Radians per frame

export function setDefaultRotationSpeed(value) {
  DEFAULT_ROTATION_SPEED = value
}

export let FAST_ROTATION_SPEED = 0.1 // Radians per frame

export function setFastRotationSpeed(value) {
  FAST_ROTATION_SPEED = value
}

export let TANK_BULLET_SPEED = 8 // Radians per frame

export function setTankBulletSpeed(value) {
  TANK_BULLET_SPEED = value
}

// Hit zone damage multipliers for tanks
export const HIT_ZONE_DAMAGE_MULTIPLIERS = {
  FRONT: 1.0,   // Normal damage from front
  SIDE: 1.25,    // 30% more damage from sides
  REAR: 1.5     // 100% more damage from behind (critical hit)
}

// Critical damage sound cooldown (30 seconds)
export const CRITICAL_DAMAGE_SOUND_COOLDOWN = 30000

// Separate rotation rates for tank components
export let TANK_WAGON_ROT = 0.05 // Radians per frame for tank body/wagon movement

export function setTankWagonRot(value) {
  TANK_WAGON_ROT = value
}

// Reduced turret rotation speed to make artillery tracking more deliberate
// 70% slower than before (was 0.08)
export let TANK_TURRET_ROT = 0.024 // Radians per frame for turret aiming

export function setTankTurretRot(value) {
  TANK_TURRET_ROT = value
}

// Aiming precision threshold (in radians) - turret must be within this angle to fire
export let TURRET_AIMING_THRESHOLD = 0.1 // About 5.7 degrees

export function setTurretAimingThreshold(value) {
  TURRET_AIMING_THRESHOLD = value
}

// Recoil and muzzle flash animation constants
export const RECOIL_DISTANCE = 8 // pixels to move back during recoil
export const RECOIL_DURATION = 300 // milliseconds
export const MUZZLE_FLASH_DURATION = 150 // milliseconds
export const MUZZLE_FLASH_SIZE = 12 // radius of muzzle flash
export const TURRET_RECOIL_DISTANCE = 6 // pixels for building turrets
export let SMOKE_PARTICLE_LIFETIME = 6000 // milliseconds
export function setSmokeParticleLifetime(value) { SMOKE_PARTICLE_LIFETIME = value }
export const SMOKE_EMIT_INTERVAL = 320 // milliseconds between puffs for unit fumes (throttled for performance)
export let SMOKE_PARTICLE_SIZE = 3 // starting radius; smoke grows while rising
export function setSmokeParticleSize(value) { SMOKE_PARTICLE_SIZE = value }
export let SMOKE_PARTICLE_GROWTH = 2.8 // final size as a multiple of starting size
export function setSmokeParticleGrowth(value) { SMOKE_PARTICLE_GROWTH = value }
export let SMOKE_PARTICLE_ALPHA = 0.78
export function setSmokeParticleAlpha(value) { SMOKE_PARTICLE_ALPHA = value }
export let SMOKE_PARTICLE_FADE_EXPONENT = 0.7 // below 1 keeps smoke visible longer
export function setSmokeParticleFadeExponent(value) { SMOKE_PARTICLE_FADE_EXPONENT = value }
export let SMOKE_PARTICLE_RISE_SPEED = 0.72
export function setSmokeParticleRiseSpeed(value) { SMOKE_PARTICLE_RISE_SPEED = value }
export let SMOKE_PARTICLE_SPREAD = 6
export function setSmokeParticleSpread(value) { SMOKE_PARTICLE_SPREAD = value }
export let SMOKE_PARTICLE_TURBULENCE = 0.003
export function setSmokeParticleTurbulence(value) { SMOKE_PARTICLE_TURBULENCE = value }
export const UNIT_SMOKE_SOFT_CAP_RATIO = 0.6 // stop emitting unit fumes once 60% of the smoke budget is reached
export let MAX_SMOKE_PARTICLES = 300 // Upper limit to keep smoke rendering performant (reduced from 600 for GPU optimization)

export function setMaxSmokeParticles(value) {
  MAX_SMOKE_PARTICLES = value
}

// Duration of the building sell animation (in milliseconds)
export const BUILDING_SELL_DURATION = 3000

// Wind effects for smoke particles
export const WIND_DIRECTION = { x: 0.45, y: -0.08 }
export let WIND_STRENGTH = 0.012
export function setWindStrength(value) { WIND_STRENGTH = value }
export function setWindDirectionX(value) { WIND_DIRECTION.x = value }
export function setWindDirectionY(value) { WIND_DIRECTION.y = value }
export let WIND_SWAY_AMPLITUDE = 0.35
export function setWindSwayAmplitude(value) { WIND_SWAY_AMPLITUDE = value }
export let WIND_SWAY_FREQUENCY = 0.0007
export function setWindSwayFrequency(value) { WIND_SWAY_FREQUENCY = value }

export let ORE_SPREAD_INTERVAL = 90000  // 90 seconds (3x slower ore growth)

export function setOreSpreadInterval(value) {
  ORE_SPREAD_INTERVAL = value
}

export let ORE_SPREAD_PROBABILITY = 0.06

export function setOreSpreadProbability(value) {
  ORE_SPREAD_PROBABILITY = value
}

// Toggle ore spreading to improve performance when disabled
export let ORE_SPREAD_ENABLED = true

export function setOreSpreadEnabled(value) {
  ORE_SPREAD_ENABLED = value
}

// New: Path recalculation interval (in milliseconds)
export let PATH_CALC_INTERVAL = 2000

export function setPathCalcInterval(value) {
  PATH_CALC_INTERVAL = value
}

// Path cache TTL - set longer than calc interval to maximize cache hits
export let PATH_CACHE_TTL = 4000

export function setPathCacheTtl(value) {
  PATH_CACHE_TTL = value
}

// Maximum concurrent path calculations per pathfinding update cycle
// Limits CPU spike by spreading pathfinding work across multiple frames
export let MAX_PATHS_PER_CYCLE = 5

export function setMaxPathsPerCycle(value) {
  MAX_PATHS_PER_CYCLE = value
}

// AI update frame skip - run AI every N frames instead of every frame
// Value of 3 means AI runs on frames 0, 3, 6, 9... (~20 FPS AI at 60 FPS game)
export let AI_UPDATE_FRAME_SKIP = 3

export function setAiUpdateFrameSkip(value) {
  AI_UPDATE_FRAME_SKIP = value
}

// Attack/chase pathfinding interval - throttled to prevent excessive recalculation (in milliseconds)
export let ATTACK_PATH_CALC_INTERVAL = 3000

export function setAttackPathCalcInterval(value) {
  ATTACK_PATH_CALC_INTERVAL = value
}

// Moving target path check interval - how often to check if path needs recalculation for moving targets (ms)
// Only recalculate if distance to target is increasing (unit going wrong direction)
export let MOVING_TARGET_CHECK_INTERVAL = 5000

export function setMovingTargetCheckInterval(value) {
  MOVING_TARGET_CHECK_INTERVAL = value
}

// Target movement threshold - minimum distance target must move to trigger path recalculation (in tiles)
export const TARGET_MOVEMENT_THRESHOLD = 2

// General AI decision interval for heavy logic like target selection (in milliseconds)
export let AI_DECISION_INTERVAL = 5000  // Reduced from 200ms to 5s to prevent wiggling

export function setAiDecisionInterval(value) {
  AI_DECISION_INTERVAL = value
}

// View frustum culling margin - extra buffer around viewport to prevent pop-in (in pixels)
// Set to TILE_SIZE * 2 to account for large units and buildings
export const VIEW_FRUSTUM_MARGIN = TILE_SIZE * 2

// Recovery tank ratio: 1 recovery tank per X combat units
export let RECOVERY_TANK_RATIO = 5

export function setRecoveryTankRatio(value) {
  RECOVERY_TANK_RATIO = value
}

// Smoke emission for buildings
export let BUILDING_SMOKE_EMIT_INTERVAL = 450 // ms between chimney puffs
export function setBuildingSmokeEmitInterval(value) { BUILDING_SMOKE_EMIT_INTERVAL = value }
export let BUILDING_SMOKE_PARTICLE_COUNT = 5
export function setBuildingSmokeParticleCount(value) { BUILDING_SMOKE_PARTICLE_COUNT = value }

// Distance threshold for using occupancy map in pathfinding (in tiles)
export let PATHFINDING_THRESHOLD = 10

export function setPathfindingThreshold(value) {
  PATHFINDING_THRESHOLD = value
}

// How close a unit needs to be (in tiles) to consider a move target reached
export let MOVE_TARGET_REACHED_THRESHOLD = 1.5

export function setMoveTargetReachedThreshold(value) {
  MOVE_TARGET_REACHED_THRESHOLD = value
}

// Unit stuck detection and productivity check intervals (in milliseconds)
export let STUCK_CHECK_INTERVAL = 500  // Check every 0.5 seconds for stuck units

export function setStuckCheckInterval(value) {
  STUCK_CHECK_INTERVAL = value
}

export const HARVESTER_PRODUCTIVITY_CHECK_INTERVAL = 500  // Check harvester productivity every 0.5 seconds
export let STUCK_THRESHOLD = 500  // Consider units stuck after 0.5 seconds

export function setStuckThreshold(value) {
  STUCK_THRESHOLD = value
}

export let STUCK_HANDLING_COOLDOWN = 1250  // Cooldown between stuck handling attempts

export function setStuckHandlingCooldown(value) {
  STUCK_HANDLING_COOLDOWN = value
}

export let DODGE_ATTEMPT_COOLDOWN = 500  // Cooldown between dodge attempts

export function setDodgeAttemptCooldown(value) {
  DODGE_ATTEMPT_COOLDOWN = value
}

// Street movement and pathfinding modifiers
export let STREET_SPEED_MULTIPLIER = 1.5  // Units move 50% faster on streets

export function setStreetSpeedMultiplier(value) {
  STREET_SPEED_MULTIPLIER = value
}

export const STREET_PATH_COST = 1 / STREET_SPEED_MULTIPLIER  // Prefer streets in pathfinding

// C-5M maximum payload in metric tons.
export const C5_MAX_PAYLOAD_TONS = 122

// Unit costs
export let HOWITZER_COST = 2500

export function setHowitzerCost(value) {
  HOWITZER_COST = value
  UNIT_COSTS.howitzer = value
}

export const UNIT_COSTS = {
  tank: 1000,
  tank_v1: 1000, // Alias for tank (used by AI)
  rocketTank: 2000,
  harvester: 1500,
  'tank-v2': 2000,
  'tank-v3': 3000,
  lightTank: 700,
  ambulance: 500,
  rescueHelicopter: 1200,
  fireEngine: 900,
  flareTank: 1100,
  tankerTruck: 300,
  ammunitionTruck: 800,
  recoveryTank: 3000,
  scoutQuadcopter: 200,
  supplyQuadcopter: 200,
  strikeQuadcopter: 200,
  apache: 3000,
  f22Raptor: 6000,
  c5Galaxy: 4000,
  f35: 3000,
  howitzer: HOWITZER_COST,
  mineLayer: 1000,
  mineSweeper: 1000,
  destroyer: 4500,
  supplyShip: 3200,
  hovercraft: 2600,
  vehicleFerry: 5200,
  aircraftCarrier: 12000,
  navalMineLayer: 4800,
  battleship: 10500,
  submarine: 6500
}

// Unit properties
export const UNIT_PROPERTIES = {
  // Base properties
  base: {
    health: 100,
    maxHealth: 100,
    speed: 0.25,  // 50% slower: 0.5 * 0.5 = 0.25
    rotationSpeed: TANK_WAGON_ROT,
    turretRotationSpeed: TANK_TURRET_ROT
  },
  // Harvester properties
  harvester: {
    weight: 35,
    airliftable: true,
    health: 150,
    maxHealth: 150,
    speed: 0.4,  // 50% slower: 0.8 * 0.5 = 0.4
    rotationSpeed: TANK_WAGON_ROT * 1.5,
    armor: 3
  },
  // Tank properties
  tank_v1: {
    weight: 42,
    airliftable: true,
    impactVfxProfile: 'blasty',
    health: 100,
    maxHealth: 100,
    speed: 0.33,  // 50% slower: 0.66 * 0.5 = 0.33
    rotationSpeed: TANK_WAGON_ROT,
    turretRotationSpeed: TANK_TURRET_ROT
  },
  // Tank V2 properties
  'tank-v2': {
    weight: 60,
    airliftable: true,
    impactVfxProfile: 'blasty',
    health: 150,
    maxHealth: 150,
    speed: 0.3,  // 50% slower: 0.6 * 0.5 = 0.3
    rotationSpeed: TANK_WAGON_ROT,
    turretRotationSpeed: TANK_TURRET_ROT,
    alertMode: true
  },
  // Tank V3 properties
  'tank-v3': {
    weight: 73,
    airliftable: true,
    impactVfxProfile: 'blasty',
    health: 200,
    maxHealth: 200,
    speed: 0.25,  // 50% slower: 0.5 * 0.5 = 0.25
    rotationSpeed: TANK_WAGON_ROT,
    turretRotationSpeed: TANK_TURRET_ROT * 1.5, // 50% faster turret rotation for better tracking
    alertMode: true
  },
  // Light tank / IFV (M2 Bradley style): fast, lightly armored, rapid-fire autocannon
  lightTank: {
    weight: 20,
    airliftable: true,
    impactVfxProfile: 'sparky',
    health: 70,
    maxHealth: 70,
    speed: 0.429, // 30% faster than the standard tank (0.33)
    rotationSpeed: TANK_WAGON_ROT * 1.3,
    turretRotationSpeed: TANK_TURRET_ROT * 1.5,
    armor: 0.8 // light armor: damage is divided by armor, so it takes 25% more damage
  },
  // Rocket tank properties
  rocketTank: {
    weight: 25,
    airliftable: true,
    health: 100,
    maxHealth: 100,
    speed: 0.35,  // 50% slower: 0.7 * 0.5 = 0.35
    rotationSpeed: TANK_WAGON_ROT,
    turretRotationSpeed: TANK_TURRET_ROT
  },
  recoveryTank: {
    weight: 64,
    airliftable: true,
    health: 150,
    maxHealth: 150,
    speed: 0.525, // 50% faster than rocket tank when unloaded
    loadedSpeed: 0.33, // Same as tank speed when towing
    rotationSpeed: TANK_WAGON_ROT,
    turretRotationSpeed: TANK_TURRET_ROT,
    armor: 3
  },
  rescueHelicopter: { weight: 1, cheatSpawnAirborne: true, isAirUnit: true, health: 40, maxHealth: 40, speed: 2.5, rotationSpeed: 0.18, airliftable: false },
  ambulance: {
    weight: 4,
    airliftable: true,
    health: 25,
    maxHealth: 25,
    speed: 0.175, // 65% slower than previous base (0.5 -> 0.175) for reduced mobility
    streetSpeedMultiplier: 2.0,
    rotationSpeed: TANK_WAGON_ROT,
    turretRotationSpeed: 0,
    maxMedics: 10,
    medics: 10 // Initial crew capacity
  },
  fireEngine: { weight: 20, airliftable: true, health: 60, maxHealth: 60, speed: 0.66, rotationSpeed: TANK_WAGON_ROT, turretRotationSpeed: 0, armor: 1 },
  tankerTruck: {
    weight: 28,
    airliftable: true,
    health: 20,
    maxHealth: 20,
    speed: 0.66,
    rotationSpeed: TANK_WAGON_ROT,
    turretRotationSpeed: 0
  },
  ammunitionTruck: {
    weight: 30,
    airliftable: true,
    health: 30,
    maxHealth: 30,
    speed: 0.66, // 2x tank speed (tank_v1 is 0.33)
    rotationSpeed: TANK_WAGON_ROT,
    turretRotationSpeed: 0
  },
  // Supply quadcopter travels at twice its former base game movement speed.
  scoutQuadcopter: { speed: 1.92, health: 12, maxHealth: 12, rotationSpeed: 0.1, weight: 0.1, airliftable: false, cheatSpawnAirborne: true },
  supplyQuadcopter: { speed: 3.84, health: 16, maxHealth: 16, rotationSpeed: 0.1, weight: 0.1, airliftable: false, cheatSpawnAirborne: true },
  strikeQuadcopter: { speed: 1.92, health: 10, maxHealth: 10, rotationSpeed: 0.1, weight: 0.1, airliftable: false, cheatSpawnAirborne: true },
  apache: {
    weight: 5.2,
    airliftable: false,
    isAirUnit: true,
    health: 40,
    maxHealth: 40,
    speed: 4, // 25% slower than previous value (6.75 -> 5.0625)
    rotationSpeed: 0.18,
    turretRotationSpeed: 0,
    accelerationMultiplier: 1.25
  },
  f22Raptor: {
    weight: 19.7,
    airliftable: false,
    isAirUnit: true,
    health: 80,
    maxHealth: 80,
    speed: 6.075,
    rotationSpeed: 0.1,
    turretRotationSpeed: 0,
    accelerationMultiplier: 1.5
  },
  f35: {
    weight: 13.3,
    airliftable: false,
    isAirUnit: true,
    health: 70,
    maxHealth: 70,
    speed: 5,
    rotationSpeed: 0.13,
    turretRotationSpeed: 0,
    accelerationMultiplier: 1.35
  },
  c5Galaxy: {
    weight: 172, airliftable: false, isAirUnit: true, health: 300, maxHealth: 300, speed: 3.3,
    rotationSpeed: 0.035, turretRotationSpeed: 0, accelerationMultiplier: 0.55, armor: 2, footprintTiles: 3, renderScale: 3.5
  },
  howitzer: {
    weight: 32,
    airliftable: true,
    health: 160,
    maxHealth: 160,
    speed: 0.22,
    rotationSpeed: 0.04,
    turretRotationSpeed: 0.04,
    accelerationMultiplier: 0.75,
    armor: 2
  },
  mineLayer: {
    weight: 28,
    airliftable: true,
    health: 30,
    maxHealth: 30,
    speed: 0.528, // 80% of tanker truck speed (0.66 * 0.8)
    deploySpeed: 0.264, // 40% of tanker truck speed (0.66 * 0.4)
    rotationSpeed: 0.04,
    turretRotationSpeed: 0,
    mineCapacity: 20
  },
  supplyShip: {
    weight: 1800,
    airliftable: false,
    health: 260,
    maxHealth: 260,
    speed: 0.546,
    rotationSpeed: 0.035,
    turretRotationSpeed: 0,
    accelerationMultiplier: 0.7,
    armor: 1,
    movementType: 'water',
    isNaval: true,
    supplyRadiusTiles: 2.66,
    maxSupplyCrew: 4,
    maxSupplyFuel: 3000,
    maxSupplyAmmo: 120,
    maxSupplyRepairTools: 260
  },
  destroyer: {
    weight: 8300,
    airliftable: false,
    health: 250,
    maxHealth: 250,
    speed: 0.42,
    rotationSpeed: 0.025,
    turretRotationSpeed: TANK_TURRET_ROT * 0.8,
    accelerationMultiplier: 0.55,
    armor: 1.5,
    movementType: 'water',
    isNaval: true
  },
  hovercraft: {
    weight: 185,
    airliftable: false,
    health: 140,
    maxHealth: 140,
    speed: 0.72,
    rotationSpeed: 0.045,
    turretRotationSpeed: 0,
    accelerationMultiplier: 0.9,
    armor: 0.5,
    movementType: 'water',
    isNaval: true,
    transportCapacity: 4
  },
  vehicleFerry: {
    weight: 1200,
    airliftable: false,
    health: 520,
    maxHealth: 520,
    speed: 0.3,
    rotationSpeed: 0.022,
    turretRotationSpeed: 0,
    accelerationMultiplier: 0.45,
    armor: 3.5,
    movementType: 'water',
    isNaval: true,
    transportCapacity: 10
  },
  aircraftCarrier: {
    weight: 100000,
    airliftable: false,
    health: 1100,
    maxHealth: 1100,
    speed: 0.24,
    rotationSpeed: 0.012,
    turretRotationSpeed: 0,
    accelerationMultiplier: 0.35,
    armor: 5,
    movementType: 'water',
    isNaval: true,
    deckSlotCapacity: 4,
    maxCarrierFuel: 24000,
    maxCarrierAmmo: 64
  },
  navalMineLayer: {
    weight: 600,
    airliftable: false,
    health: 280,
    maxHealth: 280,
    speed: 0.4,
    rotationSpeed: 0.03,
    turretRotationSpeed: 0,
    accelerationMultiplier: 0.55,
    armor: 1.5,
    movementType: 'water',
    isNaval: true,
    waterMineCapacity: 20
  },
  battleship: {
    weight: 58000,
    airliftable: false,
    health: 950,
    maxHealth: 950,
    speed: 0.26,
    rotationSpeed: 0.014,
    turretRotationSpeed: 0.018,
    accelerationMultiplier: 0.35,
    armor: 5,
    movementType: 'water',
    isNaval: true
  },
  submarine: {
    weight: 7800,
    airliftable: false,
    health: 260,
    maxHealth: 260,
    speed: 0.36,
    rotationSpeed: 0.026,
    turretRotationSpeed: 0,
    accelerationMultiplier: 0.6,
    armor: 2,
    movementType: 'water',
    isNaval: true
  },
  mineSweeper: {
    weight: 53,
    airliftable: true,
    health: 200,
    maxHealth: 200,
    speed: 0.231, // 70% of tank_v1 speed (0.33 * 0.7)
    sweepingSpeed: 0.099, // 30% of tank_v1 speed (0.33 * 0.3)
    rotationSpeed: TANK_WAGON_ROT,
    turretRotationSpeed: 0,
    armor: 6 // 2x tank armor (tank_v1 has no explicit armor, so using base of 3 * 2)
  },
  flareTank: { weight: 20, airliftable: true, health: 80, maxHealth: 80, speed: 0.6, rotationSpeed: TANK_WAGON_ROT, turretRotationSpeed: TANK_TURRET_ROT, armor: 1 }
}

// Legacy tank is the same unit as tank_v1, not another playable roster entry.
// Keep config-based cosmetic lookup available without changing roster enumeration.
Object.defineProperty(UNIT_PROPERTIES, 'tank', { value: UNIT_PROPERTIES.tank_v1, enumerable: false })

export let HOWITZER_SPEED = UNIT_PROPERTIES.howitzer.speed

export function setHowitzerSpeed(value) {
  HOWITZER_SPEED = value
  UNIT_PROPERTIES.howitzer.speed = value
}

export let HOWITZER_ROTATION_SPEED = UNIT_PROPERTIES.howitzer.rotationSpeed

export function setHowitzerRotationSpeed(value) {
  HOWITZER_ROTATION_SPEED = value
  UNIT_PROPERTIES.howitzer.rotationSpeed = value
  UNIT_PROPERTIES.howitzer.turretRotationSpeed = value
}

export let HOWITZER_ACCELERATION_MULTIPLIER = UNIT_PROPERTIES.howitzer.accelerationMultiplier

export function setHowitzerAccelerationMultiplier(value) {
  HOWITZER_ACCELERATION_MULTIPLIER = value
  UNIT_PROPERTIES.howitzer.accelerationMultiplier = value
}

export let HOWITZER_FIRE_RANGE = 30

export function setHowitzerFireRange(value) {
  HOWITZER_FIRE_RANGE = value
}

export let HOWITZER_MIN_RANGE = 6

export function setHowitzerMinRange(value) {
  HOWITZER_MIN_RANGE = value
}

export let HOWITZER_FIREPOWER = 60

export function setHowitzerFirepower(value) {
  HOWITZER_FIREPOWER = value
}

export let HOWITZER_FIRE_COOLDOWN = 6000

export function setHowitzerFireCooldown(value) {
  HOWITZER_FIRE_COOLDOWN = value
}

export let HOWITZER_PROJECTILE_SPEED = 0.85

export function setHowitzerProjectileSpeed(value) {
  HOWITZER_PROJECTILE_SPEED = value
}

export const HOWITZER_EXPLOSION_RADIUS_TILES = 3

export let HOWITZER_VISION_RANGE = 18

export function setHowitzerVisionRange(value) {
  HOWITZER_VISION_RANGE = value
}

export let HOWITZER_BUILDING_DAMAGE_MULTIPLIER = 2

export function setHowitzerBuildingDamageMultiplier(value) {
  HOWITZER_BUILDING_DAMAGE_MULTIPLIER = value
}

// Tank V3 burst fire configuration
export const TANK_V3_BURST = {
  COUNT: 2,     // Number of bullets per burst
  DELAY: 300    // Delay between bullets in milliseconds
}

// Pathfinding constants
export const PATHFINDING_LIMIT = 1000

// Movement directions for pathfinding and position search
export const DIRECTIONS = [
  { x: 0, y: -1 },  // north
  { x: 1, y: 0 },   // east
  { x: 0, y: 1 },   // south
  { x: -1, y: 0 },  // west
  { x: 1, y: -1 },  // northeast
  { x: 1, y: 1 },   // southeast
  { x: -1, y: 1 },  // southwest
  { x: -1, y: -1 }  // northwest
]

// Maximum search distance for spawn positions
export const MAX_SPAWN_SEARCH_DISTANCE = 10

export const BULLET_DAMAGES = {
  tank_v1: 20,
  tank_v2: 24,
  tank_v3: 30,
  lightTank: 6, // 25 mm autocannon round, fired rapidly
  rocketTank: 120
}

// Attack Group Feature (AGF) constants
export const ATTACK_TARGET_INDICATOR_SIZE = 8 // Size of the red triangle indicator above targeted units
export const ATTACK_TARGET_BOUNCE_SPEED = 0.003 // Speed of bouncing animation for target indicators

// Movement target indicator constants
export const MOVE_TARGET_INDICATOR_SIZE = 8 // Size of the green triangle indicator for movement targets
export const MOVE_TARGET_BOUNCE_SPEED = 0.003 // Speed of bouncing animation for movement target indicators

export const UTILITY_SERVICE_INDICATOR_SIZE = 8
export const UTILITY_SERVICE_INDICATOR_BOUNCE_SPEED = 0.003

// Unit type colors (same for all players/enemies of same type)
export const UNIT_TYPE_COLORS = {
  tank: '#0000FF',        // Blue
  tank_v1: '#0000FF',     // Blue
  'tank-v2': '#FFFFFF',   // White
  'tank-v3': '#32CD32',   // Lime green
  lightTank: '#C8A46A',   // Desert sand
  harvester: '#9400D3',   // Purple
  rocketTank: '#800000',
  rescueHelicopter: '#A8B49B',
  ambulance: '#00FFFF',   // Dark red
  flareTank: '#f67a22',
  tankerTruck: '#FFA500',
  recoveryTank: '#FFD700', // Gold
  howitzer: '#D2691E',    // Chocolate
  scoutQuadcopter: '#5FC2CC',
  supplyQuadcopter: '#7AB77A',
  strikeQuadcopter: '#DE7851',
  apache: '#556B2F',       // Dark olive green
  f22Raptor: '#1E3A5F',   // Dark blue - stealth
  f35: '#4E5C6A',         // Slate gray - stealth strike fighter
  mineLayer: '#A0522D',    // Sienna (brownish)
  mineSweeper: '#4682B4'   // Steel blue
}

// Party/owner colors for indicators (4 distinct colors for multiplayer)
export const PARTY_COLORS = {
  player1: '#00FF00',     // Green (Human player by default)
  player2: '#FF0000',     // Red
  player3: '#0080FF',     // Blue
  player4: '#FFFF00',     // Yellow
  // Legacy aliases for backwards compatibility
  player: '#00FF00',      // Green
  enemy: '#FF0000'        // Red
}

export const MULTIPLAYER_PARTY_IDS = ['player1', 'player2', 'player3', 'player4']
export const MAX_MULTIPLAYER_PARTIES = MULTIPLAYER_PARTY_IDS.length
export const INVITE_TOKEN_TTL_MS = 10 * 60 * 1000 // 10 minute invite validity

// Player position constants for 4-corner setup
export const PLAYER_POSITIONS = {
  player1: { x: 0.1, y: 0.9 },   // Bottom-left (current player position)
  player2: { x: 0.9, y: 0.1 },   // Top-right (current enemy position)
  player3: { x: 0.1, y: 0.1 },   // Top-left
  player4: { x: 0.9, y: 0.9 }    // Bottom-right
}

// Default number of players
export const DEFAULT_PLAYER_COUNT = 2

// Gas system configuration
export let GAS_REFILL_TIME = 7000 // ms to fully refill at station

export function setGasRefillTime(value) {
  GAS_REFILL_TIME = value
}

export let GAS_REFILL_COST = 50

export function setGasRefillCost(value) {
  GAS_REFILL_COST = value
}

export let HELIPAD_FUEL_CAPACITY = 15600

export function setHelipadFuelCapacity(value) {
  HELIPAD_FUEL_CAPACITY = value
}

export let HELIPAD_RELOAD_TIME = 8000 // ms to fully reload helipad reserve

export function setHelipadReloadTime(value) {
  HELIPAD_RELOAD_TIME = value
}

// Ammunition system configuration
export let AMMO_RESUPPLY_TIME = 7000 // ms to fully resupply ammunition at factory or by truck

export function setAmmoResupplyTime(value) {
  AMMO_RESUPPLY_TIME = value
}

export let AMMO_FACTORY_RANGE = 2 // tiles for ammunition factory resupply range

export function setAmmoFactoryRange(value) {
  AMMO_FACTORY_RANGE = value
}

export let AMMO_TRUCK_RANGE = 1.75 * 1.25 // tiles for ammunition supply truck resupply range

export function setAmmoTruckRange(value) {
  AMMO_TRUCK_RANGE = value
}

export let AMMO_TRUCK_CARGO = 500 // rounds capacity for ammunition supply truck

export function setAmmoTruckCargo(value) {
  AMMO_TRUCK_CARGO = value
}

export let HELIPAD_AMMO_RESERVE = 250 // rounds capacity for helipad ammunition storage (50% of truck cargo)

export function setHelipadAmmoReserve(value) {
  HELIPAD_AMMO_RESERVE = value
}

export let AMMO_FACTORY_PARTICLE_COUNT = 40 // average number of particles on factory explosion

export function setAmmoFactoryParticleCount(value) {
  AMMO_FACTORY_PARTICLE_COUNT = value
}

// Mine system constants
export let MINE_CAPACITY = 20 // Mine Layer payload capacity
export let MINE_HEALTH = 10 // Health points of deployed mine
export let MINE_DAMAGE_CENTER = 90 // Maximum damage at the mine tile
export let MINE_EXPLOSION_RADIUS = 2 // Tile radius over which damage falls off
export let MINE_DEPLOY_STOP_TIME = 4000 // ms Mine Layer must stop to deploy
export let MINE_ARM_DELAY = 4000 // ms delay after truck vacates before mine arms
export let MINE_TRIGGER_RADIUS = TILE_SIZE * 0.45 // Unit center must fall within this circle to trip a mine

export function setMineCapacity(value) {
  MINE_CAPACITY = value
}

export function setMineHealth(value) {
  MINE_HEALTH = value
}

export function setMineDamageCenter(value) {
  MINE_DAMAGE_CENTER = value
}

export function setMineDeployStopTime(value) {
  MINE_DEPLOY_STOP_TIME = value
}

export function setMineArmDelay(value) {
  MINE_ARM_DELAY = value
}

export function setMineExplosionRadius(value) {
  MINE_EXPLOSION_RADIUS = value
}

export function setMineTriggerRadius(value) {
  MINE_TRIGGER_RADIUS = value
}

export let AMMO_PARTICLE_DAMAGE = 40 // average damage per ammunition particle

export function setAmmoParticleDamage(value) {
  AMMO_PARTICLE_DAMAGE = value
}

// Unit ammunition capacities
export const UNIT_AMMO_CAPACITY = {
  flareTank: 12,
  tank_v1: 42,
  'tank-v2': 42,
  'tank-v3': 50,
  lightTank: 195, // +30% (was 150). Real M2: 900x 25 mm (300 ready + 600 stowed); one game shot ~ a 4-5 round burst -> 180-225 bursts
  rocketTank: 24,
  howitzer: 40,
  apache: 38,
  f22Raptor: 8,
  f35: 6,
  destroyer: 60,
  navalMineLayer: 20,
  battleship: 160,
  submarine: 24
}

const REMOTE_CONTROL_ALLOWED_ACTIONS = [
  'forward',
  'backward',
  'turnLeft',
  'turnRight',
  'turretLeft',
  'turretRight',
  'fire',
  'ascend',
  'descend',
  'strafeLeft',
  'strafeRight'
]

const TURRET_TANK_TYPES = new Set([
  'flareTank',
  'tank',
  'tank_v1',
  'tank_v2',
  'tank_v3',
  'tank-v2',
  'tank-v3',
  'lightTank',
  'destroyer',
  'rocketTank'
])

const DEFAULT_TANK_JOYSTICK_MAPPING = {
  left: {
    up: ['forward'],
    down: ['backward'],
    left: ['turretLeft'],
    right: ['turretRight'],
    tap: []
  },
  right: {
    up: [],
    down: [],
    left: ['turnLeft'],
    right: ['turnRight'],
    tap: ['fire']
  }
}

const DEFAULT_VEHICLE_JOYSTICK_MAPPING = {
  left: {
    up: ['forward'],
    down: ['backward'],
    left: [],
    right: [],
    tap: []
  },
  right: {
    up: [],
    down: [],
    left: ['turnLeft'],
    right: ['turnRight'],
    tap: []
  }
}

const DEFAULT_APACHE_JOYSTICK_MAPPING = {
  left: {
    up: ['ascend'],
    down: ['descend'],
    left: ['strafeLeft'],
    right: ['strafeRight'],
    tap: ['fire']
  },
  right: {
    up: [],
    down: [],
    left: [],
    right: [],
    tap: ['fire']
  }
}

function cloneJoystickMapping(mapping) {
  return JSON.parse(JSON.stringify(mapping))
}

function normalizeActionList(value) {
  if (value === null || value === undefined) {
    return []
  }

  let actions
  if (Array.isArray(value)) {
    actions = value
  } else if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed || trimmed.toLowerCase() === 'none') {
      return []
    }
    actions = trimmed.split(',').map(item => item.trim()).filter(Boolean)
  } else {
    throw new Error('Joystick mapping values must be strings or arrays of actions')
  }

  const uniqueActions = []
  for (const action of actions) {
    const normalized = String(action).trim()
    if (!normalized) {
      continue
    }
    if (!REMOTE_CONTROL_ALLOWED_ACTIONS.includes(normalized)) {
      throw new Error(`Unsupported joystick action: ${normalized}`)
    }
    if (!uniqueActions.includes(normalized)) {
      uniqueActions.push(normalized)
    }
  }
  return uniqueActions
}

function normalizeJoystickMapping(mapping, fallback) {
  if (!mapping || typeof mapping !== 'object') {
    throw new Error('Joystick mapping must be an object')
  }

  const normalized = { left: {}, right: {} }
  const sides = ['left', 'right']
  const directions = ['up', 'down', 'left', 'right', 'tap']

  for (const side of sides) {
    const inputSide = mapping[side] && typeof mapping[side] === 'object' ? mapping[side] : {}
    const fallbackSide = fallback[side] || {}
    normalized[side] = {}

    for (const direction of directions) {
      const rawValue =
        inputSide[direction] !== undefined ? inputSide[direction] : fallbackSide[direction]
      normalized[side][direction] = normalizeActionList(rawValue)
    }
  }

  return normalized
}

function parseJoystickMappingInput(value, fallback) {
  let mapping = value
  if (typeof mapping === 'string') {
    const trimmed = mapping.trim()
    mapping = trimmed ? JSON.parse(trimmed) : {}
  }

  return normalizeJoystickMapping(mapping, fallback)
}

export let MOBILE_TANK_JOYSTICK_MAPPING = cloneJoystickMapping(DEFAULT_TANK_JOYSTICK_MAPPING)
export let MOBILE_VEHICLE_JOYSTICK_MAPPING = cloneJoystickMapping(DEFAULT_VEHICLE_JOYSTICK_MAPPING)
export let MOBILE_APACHE_JOYSTICK_MAPPING = cloneJoystickMapping(DEFAULT_APACHE_JOYSTICK_MAPPING)

export function setMobileTankJoystickMapping(value) {
  MOBILE_TANK_JOYSTICK_MAPPING = parseJoystickMappingInput(value, DEFAULT_TANK_JOYSTICK_MAPPING)
}

export function setMobileVehicleJoystickMapping(value) {
  MOBILE_VEHICLE_JOYSTICK_MAPPING = parseJoystickMappingInput(value, DEFAULT_VEHICLE_JOYSTICK_MAPPING)
}

export function setMobileApacheJoystickMapping(value) {
  MOBILE_APACHE_JOYSTICK_MAPPING = parseJoystickMappingInput(value, DEFAULT_APACHE_JOYSTICK_MAPPING)
}

export function getMobileTankJoystickMapping() {
  return MOBILE_TANK_JOYSTICK_MAPPING
}

export function getMobileVehicleJoystickMapping() {
  return MOBILE_VEHICLE_JOYSTICK_MAPPING
}

export function getMobileJoystickMapping(profile) {
  if (profile === 'tank') {
    return MOBILE_TANK_JOYSTICK_MAPPING
  }
  if (profile === 'apache') {
    return MOBILE_APACHE_JOYSTICK_MAPPING
  }
  return MOBILE_VEHICLE_JOYSTICK_MAPPING
}

export function getMobileApacheJoystickMapping() {
  return MOBILE_APACHE_JOYSTICK_MAPPING
}

export function isTurretTankUnitType(unitType) {
  return TURRET_TANK_TYPES.has(unitType)
}

export const UNIT_GAS_PROPERTIES = {
  tank_v1: { tankSize: 1900, consumption: 450 },
  'tank-v2': { tankSize: 1900, consumption: 450 },
  'tank-v3': { tankSize: 1900, consumption: 450 },
  lightTank: { tankSize: 1500, consumption: 350 },
  rocketTank: { tankSize: 1900, consumption: 450 },
  // Recovery tanks consume the same fuel as standard tanks
  recoveryTank: { tankSize: 1900, consumption: 450 },
  howitzer: { tankSize: 1900, consumption: 450 },
  harvester: { tankSize: 2650, consumption: 30, harvestConsumption: 100 },
  ambulance: { tankSize: 75, consumption: 25 },
  flareTank: { tankSize: 700, consumption: 150 },
  tankerTruck: { tankSize: 700, consumption: 150 },
  apache: { tankSize: 5200, consumption: 120 },
  f22Raptor: { tankSize: 8000, consumption: 200 },
  f35: { tankSize: 8000, consumption: 180 },
  c5Galaxy: { tankSize: 800, consumption: 1 },
  mineLayer: { tankSize: 700, consumption: 150 },
  mineSweeper: { tankSize: 1900, consumption: 450 },
  destroyer: { tankSize: 6000, consumption: 220 },
  supplyShip: { tankSize: 4200, consumption: 180 },
  hovercraft: { tankSize: 3600, consumption: 260 },
  vehicleFerry: { tankSize: 7200, consumption: 240 },
  aircraftCarrier: { tankSize: 18000, consumption: 520 },
  navalMineLayer: { tankSize: 5600, consumption: 210 },
  battleship: { tankSize: 15000, consumption: 480 },
  submarine: { tankSize: 9000, consumption: 260 }
}

export const WATER_MINE_TRIGGER_RADIUS = TILE_SIZE * 1.15
export const WATER_MINE_DAMAGE_RADIUS = TILE_SIZE * 3.5
export const WATER_MINE_DAMAGE = 150
export const WATER_MINE_ARM_DELAY = 2500
export const SUBMARINE_DETECTION_RADIUS = TILE_SIZE * 4
export const SUBMARINE_SURFACE_DURATION = 2500
export const SUBMARINE_TORPEDO_RANGE = TILE_SIZE * 12
export const BATTLESHIP_FIRE_RANGE = TILE_SIZE * 36

const EXPORTED_CONFIG_VARIABLES = [
  'XP_MULTIPLIER',
  'BUILDING_KILL_XP_FACTOR',
  'TILE_SIZE',
  'MIN_MAP_TILES',
  'DEFAULT_MAP_TILES_X',
  'DEFAULT_MAP_TILES_Y',
  'MAP_TILES_X',
  'MAP_TILES_Y',
  'TILE_LENGTH_METERS',
  'CURSOR_METERS_PER_TILE',
  'SAFE_RANGE_ENABLED',
  'CREW_KILL_CHANCE',
  'ENABLE_ENEMY_SELECTION',
  'ENABLE_ENEMY_CONTROL',
  'MASTER_VOLUME',
  'TARGETING_SPREAD',
  'HARVESTER_CAPPACITY',
  'HARVESTER_UNLOAD_TIME',
  'TANKER_SUPPLY_CAPACITY',
  'TILE_COLORS',
  'USE_PROCEDURAL_WATER_RENDERING',
  'USE_OCEAN_WATER_RENDERING',
  'WATER_EFFECT_TONE',
  'WATER_EFFECT_SATURATION',
  'WATER_EFFECT_ZOOM',
  'WATER_EFFECT_STRENGTH',
  'WATER_EFFECT_SPEED',
  'MOBILE_CANVAS_PIXEL_RATIO_CAP',
  'RENDERER_BACKEND',
  'USE_TEXTURES',
  'USE_TANK_IMAGES',
  'INERTIA_DECAY',
  'INERTIA_STOP_THRESHOLD',
  'WRECK_IMPACT_FORCE_MULTIPLIER',
  'WRECK_INERTIA_DECAY',
  'COLLISION_BOUNCE_REMOTE_BOOST',
  'COLLISION_BOUNCE_SPEED_FACTOR',
  'COLLISION_BOUNCE_OVERLAP_FACTOR',
  'COLLISION_BOUNCE_MIN',
  'COLLISION_BOUNCE_MAX',
  'COLLISION_RECOIL_FACTOR_FAST',
  'COLLISION_RECOIL_MAX_FAST',
  'COLLISION_RECOIL_PUSH_OTHER_FACTOR',
  'COLLISION_RECOIL_PUSH_OTHER_MAX',
  'COLLISION_SEPARATION_SCALE',
  'COLLISION_SEPARATION_MAX',
  'COLLISION_SEPARATION_MIN',
  'COLLISION_NORMAL_DAMPING_MULT',
  'COLLISION_NORMAL_DAMPING_MAX',
  'AIR_COLLISION_AVOID_RADIUS',
  'AIR_COLLISION_AVOID_FORCE',
  'AIR_COLLISION_AVOID_MAX_NEIGHBORS',
  'AIR_COLLISION_TIME_HORIZON',
  'STATIC_COLLISION_BOUNCE_MULT',
  'STATIC_COLLISION_BOUNCE_OVERLAP',
  'STATIC_COLLISION_BOUNCE_MIN',
  'STATIC_COLLISION_BOUNCE_MAX',
  'WRECK_COLLISION_REMOTE_BOOST',
  'WRECK_COLLISION_SPEED_FACTOR',
  'WRECK_COLLISION_OVERLAP_FACTOR',
  'WRECK_COLLISION_MIN',
  'WRECK_COLLISION_MAX',
  'WRECK_COLLISION_RECOIL_FACTOR_UNIT',
  'WRECK_COLLISION_RECOIL_MAX_UNIT',
  'KEYBOARD_SCROLL_SPEED',
  'KEYBOARD_SCROLL_ACCELERATION',
  'KEYBOARD_SCROLL_DECELERATION',
  'KEYBOARD_SCROLL_AUTO_BRAKE',
  'INVERT_TOUCH_MAP_SCROLL',
  'LONG_PRESS_MS',
  'MAP_ACTION_LONG_PRESS_MS',
  'CHEAT_CONSOLE_HISTORY_LIMIT',
  'TANK_FIRE_RANGE',
  'SERVICE_DISCOVERY_RANGE',
  'SERVICE_SERVING_RANGE',
  'MAX_BUILDING_GAP_TILES',
  'BUILDING_PROXIMITY_RANGE',
  'SHADOW_OF_WAR_CONFIG',
  'DEFAULT_ROTATION_SPEED',
  'FAST_ROTATION_SPEED',
  'TANK_BULLET_SPEED',
  'HIT_ZONE_DAMAGE_MULTIPLIERS',
  'CRITICAL_DAMAGE_SOUND_COOLDOWN',
  'TANK_WAGON_ROT',
  'TANK_TURRET_ROT',
  'TURRET_AIMING_THRESHOLD',
  'RECOIL_DISTANCE',
  'RECOIL_DURATION',
  'MUZZLE_FLASH_DURATION',
  'MUZZLE_FLASH_SIZE',
  'TURRET_RECOIL_DISTANCE',
  'SMOKE_PARTICLE_LIFETIME',
  'SMOKE_EMIT_INTERVAL',
  'SMOKE_PARTICLE_SIZE',
  'SMOKE_PARTICLE_GROWTH',
  'SMOKE_PARTICLE_ALPHA',
  'SMOKE_PARTICLE_FADE_EXPONENT',
  'SMOKE_PARTICLE_RISE_SPEED',
  'SMOKE_PARTICLE_SPREAD',
  'SMOKE_PARTICLE_TURBULENCE',
  'UNIT_SMOKE_SOFT_CAP_RATIO',
  'MAX_SMOKE_PARTICLES',
  'BUILDING_SELL_DURATION',
  'WIND_DIRECTION',
  'WIND_STRENGTH',
  'WIND_SWAY_AMPLITUDE',
  'WIND_SWAY_FREQUENCY',
  'ORE_SPREAD_INTERVAL',
  'ORE_SPREAD_PROBABILITY',
  'ORE_SPREAD_ENABLED',
  'PATH_CALC_INTERVAL',
  'ATTACK_PATH_CALC_INTERVAL',
  'AI_DECISION_INTERVAL',
  'RECOVERY_TANK_RATIO',
  'BUILDING_SMOKE_EMIT_INTERVAL',
  'BUILDING_SMOKE_PARTICLE_COUNT',
  'PATHFINDING_THRESHOLD',
  'MOVE_TARGET_REACHED_THRESHOLD',
  'STUCK_CHECK_INTERVAL',
  'HARVESTER_PRODUCTIVITY_CHECK_INTERVAL',
  'STUCK_THRESHOLD',
  'STUCK_HANDLING_COOLDOWN',
  'DODGE_ATTEMPT_COOLDOWN',
  'STREET_SPEED_MULTIPLIER',
  'STREET_PATH_COST',
  'UNIT_COSTS',
  'UNIT_PROPERTIES',
  'TANK_V3_BURST',
  'PATHFINDING_LIMIT',
  'DIRECTIONS',
  'MAX_SPAWN_SEARCH_DISTANCE',
  'BULLET_DAMAGES',
  'ATTACK_TARGET_INDICATOR_SIZE',
  'ATTACK_TARGET_BOUNCE_SPEED',
  'MOVE_TARGET_INDICATOR_SIZE',
  'MOVE_TARGET_BOUNCE_SPEED',
  'UNIT_TYPE_COLORS',
  'PARTY_COLORS',
  'PLAYER_POSITIONS',
  'DEFAULT_PLAYER_COUNT',
  'GAS_REFILL_TIME',
  'GAS_REFILL_COST',
  'HELIPAD_FUEL_CAPACITY',
  'HELIPAD_RELOAD_TIME',
  'UNIT_GAS_PROPERTIES',
  'AMMO_RESUPPLY_TIME',
  'AMMO_FACTORY_RANGE',
  'AMMO_TRUCK_RANGE',
  'AMMO_TRUCK_CARGO',
  'HELIPAD_AMMO_RESERVE',
  'AMMO_FACTORY_PARTICLE_COUNT',
  'AMMO_PARTICLE_DAMAGE',
  'UNIT_AMMO_CAPACITY'
  ,'HOWITZER_COST'
  ,'HOWITZER_SPEED'
  ,'HOWITZER_ROTATION_SPEED'
  ,'HOWITZER_ACCELERATION_MULTIPLIER'
  ,'HOWITZER_FIRE_RANGE'
  ,'HOWITZER_MIN_RANGE'
  ,'HOWITZER_FIREPOWER'
  ,'HOWITZER_FIRE_COOLDOWN'
  ,'HOWITZER_PROJECTILE_SPEED'
  ,'HOWITZER_EXPLOSION_RADIUS_TILES'
  ,'HOWITZER_VISION_RANGE'
]

// The old eval-based config system has been removed because it cannot work in production
// builds where variable names get minified. Use configRegistry.js instead, which uses
// direct function references that work correctly with minification.

export const CONFIG_VARIABLE_NAMES = [...EXPORTED_CONFIG_VARIABLES]

// Neutral city structure durability by occupied tile count.
export const CITY_BUILDING_HEALTH = Object.freeze({ 1: 150, 2: 250, 4: 400 })

// Fire spread is rolled once per eligible neighbour every five simulation seconds.
export const MAX_OIL_TRAIL_LIFETIME = 180000
export let OIL_TRAIL_LIFETIME = 45000
export function setOilTrailLifetime(ms) {
  OIL_TRAIL_LIFETIME = Number.isFinite(ms) ? Math.min(MAX_OIL_TRAIL_LIFETIME, Math.max(5000, Math.round(ms))) : 45000
}

export let FIRE_SPREAD_PROBABILITY = 0.04
export let FIRE_DAMAGE_PER_SECOND = 0.2
export const FIRE_WATER_CAPACITY = 1800
export const FIRE_WATER_PER_SECOND = 40
export const FIRE_EXTINGUISH_SECONDS = 0.5
export const FIRE_HOSE_RANGE = 4
export function setFireSpreadProbability(value) { FIRE_SPREAD_PROBABILITY = Math.max(0, Math.min(1, Number(value) || 0)) }
export function setFireDamagePerSecond(value) { FIRE_DAMAGE_PER_SECOND = Math.max(0, Number(value) || 0) }

export let FIRE_DETAIL = 'high'
export function setFireDetail(value) { FIRE_DETAIL = value === 'low' ? 'low' : 'high' }

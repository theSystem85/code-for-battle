import { initModelUsageStatisticsPanel } from './modelUsageStatisticsPanel.js'
import { initDiplomacySettings, refreshDiplomacySettings } from './diplomacyPanel.js'
import { initTodoTokenSettings } from './todoTokenSettings.js'
import { renderGyroSettings } from '../input/gyro.js'
import { isSeamlessUpdateEnabled, setSeamlessUpdateEnabled } from '../pwa/seamlessUpdateSettings.js'
import { createUnitShadowCanvas, rebuildUnitShadowCaches } from '../rendering/unitShadow.js'
import { getRocketTankBaseImage, preloadRocketTankImage } from '../rendering/rocketTankImageRenderer.js'
import { getProductionPlacementSettings, setProductionPlacementSetting } from './productionPlacementSettings.js'
import { applyGraphicsTunerSettings, refreshGraphicsTunerControls } from './graphicsTunerSettings.js'
// settingsModal.js
// Tabbed settings modal that hosts runtime config shortcuts and the keybindings editor

import { runtimeConfigDialog
} from './runtimeConfigDialog.js'
import { renderKeybindingsEditor
} from './keybindingsEditor.js'
import { renderGamepadMappingMenu, stopGamepadMenu
} from './gamepadMappingMenu.js'
import { uiText
} from './uiText.js'
import { initLlmSettingsPanel
} from './llmSettingsPanel.js'
import { initFourOwnerModelCheckPanel } from './fourOwnerModelCheckPanel.js'
import { initAiaSettingsPanel } from './aiaSettingsPanel.js'
import { initJevSettingsPanel } from './jevSettingsPanel.js'
import { initLocalAiSetupWizard } from './localAiSetupWizard.js'
import { gameState
} from '../gameState.js'
import { getAutomationPerkMode, setAutomationPerkMode } from '../perks/perkState.js'
import { configRegistry, getConfigValue, setConfigValue
} from '../configRegistry.js'
import { getRendererBackendStatusText, whenRendererBackendResolved
} from '../config.js'
import { getStoredItem, setStoredItem
} from '../storage/indexedDbStorage.js'
import { getMixBalance, setMixBalance
} from '../sound.js'
import {
  loadTrackMarkSettings,
  trackMarkSettings,
  setTrackMarksEnabled,
  setTrackMarksFade,
  setTrackMarksFadeDelay
} from '../game/trackMarks.js'
import {
  loadContrailTrailSettings,
  contrailTrailSettings,
  setContrailTrailsEnabled,
  setContrailTrailLengthTiles
} from '../rendering/contrailTrails.js'

const RADAR_OFFLINE_ANIMATION_SETTINGS_KEY = 'rts_radar_offline_animation'
const DYNAMIC_WATER_LAND_BLEND_KEY = 'rts_dynamic_water_land_blend'
const DECORATIVE_FADE_KEY = 'rts_decorative_fade'
const WATER_SETTINGS_CONFIG_IDS = {
  ocean: 'useOceanWaterRendering',
  zoom: 'waterEffectZoom',
  strength: 'waterEffectStrength',
  speed: 'waterEffectSpeed',
  tone: 'waterEffectTone',
  saturation: 'waterEffectSaturation',
  pixelDensity: 'mobileCanvasPixelRatioCap',
  rendererBackend: 'rendererBackend'
}
const UNIT_SHADOW_CONTROLS = [
  ['Offset', 'unitShadowOffset', value => `${Math.round(value * 100)}%`],
  ['StartStretch', 'unitShadowStartStretch', value => `${Number(value).toFixed(2)}×`],
  ['EndStretch', 'unitShadowEndStretch', value => `${Number(value).toFixed(2)}×`],
  ['Size', 'unitShadowSize', value => `${Math.round(value * 100)}%`],
  ['Opacity', 'unitShadowOpacity', value => `${Math.round(value * 100)}%`],
  ['Blur', 'unitShadowBlur', value => `${value} px`],
  ['Direction', 'unitShadowDirection', value => `${value}°`]
]
const NAVAL_SHADOW_CONTROLS = [
  ['OffsetX', 'navalShadowOffsetX', value => `${value} px`],
  ['OffsetY', 'navalShadowOffsetY', value => `${value} px`],
  ['Opacity', 'navalShadowOpacity', value => `${Math.round(value * 100)}%`]
]
let unitShadowSettingsDirty = false
const UNIT_SHADOW_CONFIG_IDS = ['unitShadowsEnabled', ...UNIT_SHADOW_CONTROLS.map(([, id]) => id)]
const NAVAL_SHADOW_CONFIG_IDS = ['navalShadowsEnabled', ...NAVAL_SHADOW_CONTROLS.map(([, id]) => id)]

function formatWaterTone(value) {
  const percentage = Math.round(Number(value) * 100)
  if (percentage > 0) {
    return `+${percentage}%`
  }
  return `${percentage}%`
}

function formatWaterSaturation(value) {
  return `${Math.round(Number(value) * 100)}%`
}

function waterHeightFromZoom(value) {
  const zoom = Number(value)
  return Number.isFinite(zoom) && zoom > 0 ? 1 / zoom : 5
}

function formatPixelDensity(value) {
  const numericValue = Number(value)
  if (!Number.isFinite(numericValue)) {
    return '1x'
  }
  const deviceRatio = window.devicePixelRatio || 1
  if (numericValue >= deviceRatio) {
    return `Native (${deviceRatio.toFixed(2).replace(/\.?0+$/, '')}x)`
  }
  return `${numericValue.toFixed(2).replace(/\.?0+$/, '')}x`
}

function rendererBackendSelectValue(value) {
  return value === 'webgl' || value === 'webgpu' || value === 'auto' ? value : 'auto'
}

const CONTROL_NUMBER_INPUTS = [
  ['oilTrailSeconds', 'settingsOilTrailSeconds'],
  ['mapActionLongPressMs', 'settingsMapActionLongPressMs'],
  ['unitPickerVisibleRows', 'settingsUnitPickerVisibleRows'],
  ['unitPickerScrollSpeed', 'settingsUnitPickerScrollSpeed'],
  ['swipeMiniListScale', 'settingsSwipeMiniListScale']
]

const EXTRA_WATER_CONTROLS = [
  ['Direction', 'waterWaveDirection', '°']
]

// Automatically place future Graphics registry entries in the Graphics tab too.
function bindGraphicsEffects(modal) {
  const container = modal.querySelector('#settingsGraphicsEffects')
  if (!container) return
  const dedicated = new Set(['waterEffectTone', 'waterEffectSaturation', 'waterEffectZoom',
    'coastalShallowsEnabled', 'coastalShallowsLength', 'waterWaveDirection', 'waterEffectSpeed', 'waterEffectStrength', 'useOceanWaterRendering',
    'mobileCanvasPixelRatioCap', 'rendererBackend', ...UNIT_SHADOW_CONFIG_IDS, ...NAVAL_SHADOW_CONFIG_IDS])
  for (const [id, config] of Object.entries(configRegistry)) {
    if (config.category !== 'Graphics' || dedicated.has(id)) continue
    const label = document.createElement('label')
    label.className = 'config-modal__field'
    const text = document.createElement('span')
    text.textContent = config.name
    const input = document.createElement(config.options ? 'select' : 'input')
    if (config.options) for (const value of config.options) {
      const option = document.createElement('option')
      option.value = value
      option.textContent = value === 'high' ? 'High detail' : 'Low detail'
      input.append(option)
    }
    input.id = `settingsGraphics-${id}`
    const isExplosionRadius = id === 'largeExplosionVisualRadius'
    if (!config.options) input.type = config.type === 'boolean' ? 'checkbox' : isExplosionRadius ? 'range' : config.type === 'number' ? 'number' : 'text'
    if (config.type === 'boolean') input.checked = Boolean(getConfigValue(id))
    else input.value = String(getConfigValue(id))
    for (const field of ['min', 'max', 'step']) if (config[field] != null) input[field] = config[field]
    input.disabled = typeof config.set !== 'function'
    input.title = config.description
    const valueLabel = isExplosionRadius ? document.createElement('output') : null
    if (valueLabel) valueLabel.textContent = `${input.value}px (tank: ${Number(input.value) / 2}px)`
    const applyValue = () => {
      setConfigValue(id, config.type === 'boolean' ? input.checked : config.type === 'number' ? Number(input.value) : input.value)
      if (config.type !== 'boolean') input.value = String(getConfigValue(id))
      if (valueLabel) valueLabel.textContent = `${input.value}px (tank: ${Number(input.value) / 2}px)`
    }
    input.addEventListener(isExplosionRadius ? 'input' : 'change', applyValue)
    label.append(text, input)
    if (valueLabel) label.append(valueLabel)
    container.append(label)
  }
}

function syncWaterGraphicsControls(modal) {
  const direction = getConfigValue('waterWaveDirection')
  const directionInput = modal.querySelector('#settingsWaterDirectionRange')
  const directionValue = modal.querySelector('#settingsWaterDirectionValue')
  if (directionInput) directionInput.value = String(direction)
  if (directionValue) directionValue.textContent = `${direction}°`
  const coast = modal.querySelector('#settingsCoastalShallowsToggle')
  if (coast) coast.checked = Boolean(getConfigValue('coastalShallowsEnabled'))
  const shallowsLength = getConfigValue('coastalShallowsLength')
  const shallowsLengthInput = modal.querySelector('#settingsCoastalShallowsLengthRange')
  const shallowsLengthValue = modal.querySelector('#settingsCoastalShallowsLengthValue')
  if (shallowsLengthInput) shallowsLengthInput.value = String(shallowsLength)
  if (shallowsLengthValue) shallowsLengthValue.textContent = `${shallowsLength} m`
  const oceanToggle = modal.querySelector('#settingsOceanWaterToggle')
  if (oceanToggle) oceanToggle.checked = getConfigValue(WATER_SETTINGS_CONFIG_IDS.ocean) !== false
  const heightInput = modal.querySelector('#settingsWaterHeightRange')
  const heightValue = modal.querySelector('#settingsWaterHeightValue')
  const height = waterHeightFromZoom(getConfigValue(WATER_SETTINGS_CONFIG_IDS.zoom))
  if (heightInput) heightInput.value = String(height)
  if (heightValue) heightValue.textContent = `${Number(height.toFixed(1))}x`
  const strengthInput = modal.querySelector('#settingsWaterStrengthRange')
  const strengthValue = modal.querySelector('#settingsWaterStrengthValue')
  const strength = Number(getConfigValue(WATER_SETTINGS_CONFIG_IDS.strength) ?? 1)
  if (strengthInput) strengthInput.value = String(strength)
  if (strengthValue) strengthValue.textContent = `${Math.round(strength * 100)}%`
  const speedInput = modal.querySelector('#settingsWaterSpeedRange')
  const speedValue = modal.querySelector('#settingsWaterSpeedValue')
  const speed = Number(getConfigValue(WATER_SETTINGS_CONFIG_IDS.speed) ?? 1)
  if (speedInput) speedInput.value = String(speed)
  if (speedValue) speedValue.textContent = `${Math.round(speed * 100)}%`
  const toneInput = modal.querySelector('#settingsWaterToneRange')
  const saturationInput = modal.querySelector('#settingsWaterSaturationRange')
  const pixelDensityInput = modal.querySelector('#settingsMobilePixelDensityRange')
  const toneValue = modal.querySelector('#settingsWaterToneValue')
  const saturationValue = modal.querySelector('#settingsWaterSaturationValue')
  const pixelDensityValue = modal.querySelector('#settingsMobilePixelDensityValue')
  const rendererSelect = modal.querySelector('#settingsRendererBackend')

  if (toneInput) {
    const tone = Number(getConfigValue(WATER_SETTINGS_CONFIG_IDS.tone) ?? 0)
    toneInput.value = String(tone)
    if (toneValue) {
      toneValue.textContent = formatWaterTone(tone)
    }
  }

  if (saturationInput) {
    const saturation = Number(getConfigValue(WATER_SETTINGS_CONFIG_IDS.saturation) ?? 1)
    saturationInput.value = String(saturation)
    if (saturationValue) {
      saturationValue.textContent = formatWaterSaturation(saturation)
    }
  }

  if (pixelDensityInput) {
    const pixelDensity = Number(getConfigValue(WATER_SETTINGS_CONFIG_IDS.pixelDensity) ?? 1)
    pixelDensityInput.value = String(pixelDensity)
    if (pixelDensityValue) {
      pixelDensityValue.textContent = formatPixelDensity(pixelDensity)
    }
  }
  if (rendererSelect) {
    rendererSelect.value = rendererBackendSelectValue(getConfigValue(WATER_SETTINGS_CONFIG_IDS.rendererBackend))
  }
  const rendererStatus = modal.querySelector('#settingsRendererBackendStatus')
  if (rendererStatus) {
    rendererStatus.textContent = getRendererBackendStatusText()
  }
}

function currentUnitShadowSettings() {
  return {
    offset: getConfigValue('unitShadowOffset'), direction: getConfigValue('unitShadowDirection'),
    startStretch: getConfigValue('unitShadowStartStretch'), endStretch: getConfigValue('unitShadowEndStretch'),
    size: getConfigValue('unitShadowSize'), opacity: getConfigValue('unitShadowOpacity'),
    blur: getConfigValue('unitShadowBlur')
  }
}

function renderUnitShadowPreview(modal) {
  const canvas = modal.querySelector('#settingsUnitShadowPreviewCanvas')
  const ctx = canvas?.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#273322'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const image = getRocketTankBaseImage()
  const drawMask = (maskCtx, x, y) => {
    if (image) maskCtx.drawImage(image, x - 22, y - 18, 44, 36)
    else {
      maskCtx.fillStyle = '#777'
      maskCtx.fillRect(x - 20, y - 12, 40, 24)
    }
  }
  if (getConfigValue('unitShadowsEnabled')) {
    const shadow = createUnitShadowCanvas(drawMask, 40, currentUnitShadowSettings())
    ctx.drawImage(shadow, 90 - shadow.width / 2, 68 - shadow.height / 2)
  }
  drawMask(ctx, 90, 68)
}

function syncUnitShadowControls(modal) {
  const enabled = modal.querySelector('#settingsUnitShadowsToggle')
  if (enabled) enabled.checked = Boolean(getConfigValue('unitShadowsEnabled'))
  for (const [name, configId, format] of UNIT_SHADOW_CONTROLS) {
    const value = getConfigValue(configId)
    const input = modal.querySelector(`#settingsUnitShadow${name}Range`)
    const output = modal.querySelector(`#settingsUnitShadow${name}Value`)
    if (input) input.value = String(value)
    if (output) output.textContent = format(value)
  }
  renderUnitShadowPreview(modal)
}

function syncNavalShadowControls(modal) {
  const enabled = modal.querySelector('#settingsNavalShadowsToggle')
  if (enabled) enabled.checked = getConfigValue('navalShadowsEnabled')
  for (const [name, configId, format] of NAVAL_SHADOW_CONTROLS) {
    const value = getConfigValue(configId)
    const input = modal.querySelector(`#settingsNavalShadow${name}Range`)
    const output = modal.querySelector(`#settingsNavalShadow${name}Value`)
    if (input) input.value = String(value)
    if (output) output.textContent = format(value)
  }
}

function refreshRendererBackendControls(modal) {
  syncWaterGraphicsControls(modal)
  void whenRendererBackendResolved().then(() => {
    if (!modal?.isConnected) return
    syncWaterGraphicsControls(modal)
  })
}

function loadRadarOfflineAnimationSetting() {
  try {
    const stored = getStoredItem(RADAR_OFFLINE_ANIMATION_SETTINGS_KEY)
    if (stored === null) return true
    return stored !== 'false'
  } catch (error) {
    window.logger.warn('Failed to load radar-offline animation setting:', error)
    return true
  }
}

function saveRadarOfflineAnimationSetting(enabled) {
  try {
    setStoredItem(RADAR_OFFLINE_ANIMATION_SETTINGS_KEY, enabled ? 'true' : 'false')
  } catch (error) {
    window.logger.warn('Failed to save radar-offline animation setting:', error)
  }
}

let audioCatalogueModule = null

function syncAudioCatalogue(modal, tabId) {
  if (tabId !== 'audio') {
    if (audioCatalogueModule) audioCatalogueModule.then(api => api.stopAudioCatalogue())
    return
  }
  const panel = modal.querySelector('[data-config-tab-panel="audio"]')
  if (!audioCatalogueModule) audioCatalogueModule = import('./audioCataloguePanel.js')
  audioCatalogueModule.then(api => {
    if (modal.querySelector('[data-config-tab="audio"]')?.getAttribute('aria-selected') !== 'true') return
    api.mountAudioCatalogue(panel)
  }).catch(error => {
    window.logger?.warn?.('Audio catalogue failed to open:', error)
  })
}

function setActiveTab(modal, tabId) {
  const tabs = modal.querySelectorAll('[data-config-tab]')
  const panels = modal.querySelectorAll('[data-config-tab-panel]')
  tabs.forEach(tab => {
    const isActive = tab.dataset.configTab === tabId
    tab.classList.toggle('config-modal__tab--active', isActive)
    tab.setAttribute('aria-selected', isActive)
  })
  panels.forEach(panel => {
    const isActive = panel.dataset.configTabPanel === tabId
    panel.classList.toggle('config-modal__content--active', isActive)
    panel.hidden = !isActive
  })
  syncAudioCatalogue(modal, tabId)
}

function bindTabs(modal) {
  modal.querySelectorAll('[data-config-tab]').forEach(tab => {
    tab.addEventListener('click', () => {
      const tabId = tab.dataset.configTab
      setActiveTab(modal, tabId)
      if (tabId === 'gamepads') {
        const gamepadPanel = modal.querySelector('[data-config-tab-panel="gamepads"]')
        renderGamepadMappingMenu(gamepadPanel)
      } else {
        stopGamepadMenu()
      }
    })
  })
}

function openModal(modal, defaultTab = 'keybindings') {
  modal.querySelectorAll('details[data-llm-settings-section]').forEach(section => { section.open = false })
  setActiveTab(modal, defaultTab)
  refreshDiplomacySettings(modal)
  const graphics = modal.querySelector('[data-config-tab-panel="graphics"]')
  if (graphics) renderGyroSettings(graphics, true)
  const seamless = modal.querySelector('#settingsSeamlessUpdates')
  if (seamless) seamless.checked = isSeamlessUpdateEnabled()
  for (const [name, id] of [['autoActivate', 'settingsAutoActivatePlacement'], ['autoAdvance', 'settingsAutoAdvancePlacement']]) {
    const input = modal.querySelector(`#${id}`)
    if (input) input.checked = getProductionPlacementSettings()[name]
  }
  for (const [configId, inputId] of CONTROL_NUMBER_INPUTS) {
    const input = modal.querySelector(`#${inputId}`)
    if (input && configId === 'oilTrailSeconds') input.disabled = !!gameState.multiplayerSession?.isRemote
    if (input) input.value = String(getConfigValue(configId))
  }
  modal.classList.add('config-modal--open')
  modal.setAttribute('aria-hidden', 'false')
  document.body.classList.add('config-modal-open')
  const keybindingsPanel = modal.querySelector('[data-config-tab-panel="keybindings"]')
  const frameLimiterToggle = modal.querySelector('#settingsFrameLimiterToggle')
  const radarOfflineAnimationToggle = modal.querySelector('#settingsRadarOfflineAnimationToggle')
  if (frameLimiterToggle) {
    frameLimiterToggle.checked = gameState.frameLimiterEnabled !== false
  }
  if (radarOfflineAnimationToggle) {
    radarOfflineAnimationToggle.checked = gameState.radarOfflineAnimationEnabled !== false
  }
  refreshRendererBackendControls(modal)
  refreshGraphicsTunerControls()
  syncNavalShadowControls(modal)
  syncTrackMarkControls(modal)
  syncContrailControls(modal)
  bindMixBalanceControl(modal)
  if (keybindingsPanel) {
    renderKeybindingsEditor(keybindingsPanel)
  }
  const gamepadPanel = modal.querySelector('[data-config-tab-panel="gamepads"]')
  if (gamepadPanel && defaultTab === 'gamepads') {
    renderGamepadMappingMenu(gamepadPanel)
  }
}

function closeModal(modal) {
  if (unitShadowSettingsDirty) {
    rebuildUnitShadowCaches(currentUnitShadowSettings())
    unitShadowSettingsDirty = false
  }
  stopGamepadMenu()
  if (audioCatalogueModule) audioCatalogueModule.then(api => api.stopAudioCatalogue())
  modal.classList.remove('config-modal--open')
  modal.setAttribute('aria-hidden', 'true')
  document.body.classList.remove('config-modal-open')
}

export function openSettingsModal(defaultTab = 'keybindings') {
  initSettingsModal()
  const modal = document.getElementById('configSettingsModal')
  if (!modal) return
  openModal(modal, defaultTab)
}

export function closeSettingsModal() {
  const modal = document.getElementById('configSettingsModal')
  if (!modal) return
  closeModal(modal)
}

function syncTrackMarkControls(modal) {
  const enabledToggle = modal.querySelector('#settingsTrackMarksToggle')
  const fadeToggle = modal.querySelector('#settingsTrackFadeToggle')
  const delayRange = modal.querySelector('#settingsTrackFadeDelayRange')
  const delayValue = modal.querySelector('#settingsTrackFadeDelayValue')
  if (enabledToggle) enabledToggle.checked = trackMarkSettings.enabled
  if (fadeToggle) {
    fadeToggle.checked = trackMarkSettings.fade
    fadeToggle.disabled = !trackMarkSettings.enabled
  }
  if (delayRange) {
    delayRange.value = String(trackMarkSettings.fadeDelayS)
    delayRange.disabled = !trackMarkSettings.enabled || !trackMarkSettings.fade
  }
  if (delayValue) delayValue.textContent = `${trackMarkSettings.fadeDelayS} s`
}

function bindTrackMarkControls(modal) {
  loadTrackMarkSettings()
  modal.querySelector('#settingsTrackMarksToggle')?.addEventListener('change', event => {
    setTrackMarksEnabled(event.target.checked)
    syncTrackMarkControls(modal)
  })
  modal.querySelector('#settingsTrackFadeToggle')?.addEventListener('change', event => {
    setTrackMarksFade(event.target.checked)
    syncTrackMarkControls(modal)
  })
  modal.querySelector('#settingsTrackFadeDelayRange')?.addEventListener('input', event => {
    setTrackMarksFadeDelay(Number(event.target.value))
    syncTrackMarkControls(modal)
  })
  syncTrackMarkControls(modal)
}

function syncContrailControls(modal) {
  const enabledToggle = modal.querySelector('#settingsContrailTrailsToggle')
  const lengthRange = modal.querySelector('#settingsContrailTrailLengthRange')
  const lengthValue = modal.querySelector('#settingsContrailTrailLengthValue')
  if (enabledToggle) enabledToggle.checked = contrailTrailSettings.enabled
  if (lengthRange) {
    lengthRange.value = String(contrailTrailSettings.lengthTiles)
    lengthRange.disabled = !contrailTrailSettings.enabled
  }
  if (lengthValue) lengthValue.textContent = `${contrailTrailSettings.lengthTiles} tiles`
}

function bindContrailControls(modal) {
  loadContrailTrailSettings()
  modal.querySelector('#settingsContrailTrailsToggle')?.addEventListener('change', event => {
    setContrailTrailsEnabled(event.target.checked)
    syncContrailControls(modal)
  })
  modal.querySelector('#settingsContrailTrailLengthRange')?.addEventListener('input', event => {
    setContrailTrailLengthTiles(Number(event.target.value))
    syncContrailControls(modal)
  })
  syncContrailControls(modal)
}

// "Equal" at 50; otherwise how much each side keeps, e.g. "SFX 100% / Music 40%".
export function formatMixBalance(balance) {
  const value = Number(balance)
  if (value === 50) return 'Equal'
  const music = Math.round(Math.min(1, value / 50) * 100)
  const sfx = Math.round(Math.min(1, (100 - value) / 50) * 100)
  return `SFX ${sfx}% / Music ${music}%`
}

export function bindMixBalanceControl(root = document) {
  const range = root.querySelector('#settingsMixBalanceRange')
  const valueLabel = root.querySelector('#settingsMixBalanceValue')
  if (!range || range.dataset.bound) return
  range.dataset.bound = 'true'
  range.value = String(getMixBalance())
  if (valueLabel) valueLabel.textContent = formatMixBalance(range.value)
  range.addEventListener('input', event => {
    const applied = setMixBalance(Number(event.target.value))
    if (valueLabel) valueLabel.textContent = formatMixBalance(applied)
  })
}

const initializedSettingsModals = new WeakSet()

export function initSettingsModal() {
  const modal = document.getElementById('configSettingsModal')
  const closeBtn = document.getElementById('configModalCloseBtn')
  const runtimeLaunchBtn = document.getElementById('openRuntimeConfigDialogBtn')
  const frameLimiterToggle = document.getElementById('settingsFrameLimiterToggle')
  const radarOfflineAnimationToggle = document.getElementById('settingsRadarOfflineAnimationToggle')
  const dynamicWaterLandBlendToggle = document.getElementById('settingsDynamicWaterLandBlendToggle')
  const decorativeFadeToggle = document.getElementById('settingsDecorativeFadeToggle')
  const oceanWaterToggle = document.getElementById('settingsOceanWaterToggle')
  const waterHeightRange = document.getElementById('settingsWaterHeightRange')
  const waterToneRange = document.getElementById('settingsWaterToneRange')
  const waterSaturationRange = document.getElementById('settingsWaterSaturationRange')
  const mobilePixelDensityRange = document.getElementById('settingsMobilePixelDensityRange')
  const rendererBackendSelect = document.getElementById('settingsRendererBackend')
  const automationPerkMode = document.getElementById('settingsAutomationPerkMode')

  if (!modal || initializedSettingsModals.has(modal)) return
  initializedSettingsModals.add(modal)
  if (automationPerkMode) {
    automationPerkMode.value = getAutomationPerkMode()
    automationPerkMode.addEventListener('change', () => setAutomationPerkMode(automationPerkMode.value))
  }
  const seamless = modal.querySelector('#settingsSeamlessUpdates')
  if (seamless) {
    seamless.checked = isSeamlessUpdateEnabled()
    seamless.addEventListener('change', () => setSeamlessUpdateEnabled(seamless.checked))
  }

  const gamepadTab = modal.querySelector('[data-config-tab="gamepads"]')
  if (gamepadTab) gamepadTab.textContent = uiText('settings.gamepad.tab')

  gameState.radarOfflineAnimationEnabled = loadRadarOfflineAnimationSetting()
  try {
    const storedDynamicWaterBlend = getStoredItem(DYNAMIC_WATER_LAND_BLEND_KEY)
    if (storedDynamicWaterBlend !== null) gameState.dynamicWaterLandBlendEnabled = storedDynamicWaterBlend !== 'false'
  } catch (error) {
    window.logger.warn('Failed to load dynamic water shoreline setting:', error)
  }
  try {
    const storedDecorativeFade = getStoredItem(DECORATIVE_FADE_KEY)
    if (storedDecorativeFade !== null) gameState.decorativeFadeEnabled = storedDecorativeFade !== 'false'
  } catch (error) {
    window.logger.warn('Failed to load decorative fade setting:', error)
  }

  for (const [configId, inputId] of CONTROL_NUMBER_INPUTS) {
    const input = modal.querySelector(`#${inputId}`)
    if (!input) continue
    input.value = String(getConfigValue(configId))
    input.addEventListener('change', () => {
      if (input.value !== '') setConfigValue(configId, Number(input.value))
      input.value = String(getConfigValue(configId))
    })
  }
  for (const [name, id] of [['autoActivate', 'settingsAutoActivatePlacement'], ['autoAdvance', 'settingsAutoAdvancePlacement']]) {
    const input = modal.querySelector(`#${id}`)
    if (!input) continue
    input.checked = getProductionPlacementSettings()[name]
    input.addEventListener('change', () => setProductionPlacementSetting(name, input.checked))
  }
  bindTabs(modal)
  bindGraphicsEffects(modal)
  for (const [key, id] of [['density', 'settingsRenderPixelDensity'], ['selectionHud', 'settingsDetailedSelectionHud'], ['smoke', 'settingsSmokeToggle']]) {
    const input = modal.querySelector(`#${id}`)
    input?.addEventListener('change', async() => {
      input.disabled = true
      try {
        const value = key === 'density' ? (input.value === 'auto' ? null : Number(input.value)) : input.checked
        await applyGraphicsTunerSettings({ [key]: value })
      } catch (error) {
        refreshGraphicsTunerControls()
        window.logger?.warn('Could not apply graphics setting:', error)
      } finally {
        input.disabled = false
      }
    })
  }
  refreshGraphicsTunerControls()
  syncUnitShadowControls(modal)
  preloadRocketTankImage(() => renderUnitShadowPreview(modal))
  modal.querySelector('#settingsUnitShadowsToggle')?.addEventListener('change', event => {
    setConfigValue('unitShadowsEnabled', event.target.checked)
    syncUnitShadowControls(modal)
  })
  modal.querySelector('#settingsNavalShadowsToggle')?.addEventListener('change', event => {
    setConfigValue('navalShadowsEnabled', event.target.checked)
  })
  for (const [name, configId] of NAVAL_SHADOW_CONTROLS) {
    modal.querySelector(`#settingsNavalShadow${name}Range`)?.addEventListener('input', event => {
      setConfigValue(configId, Number(event.target.value))
      syncNavalShadowControls(modal)
    })
  }
  const crystalGlowToggle = modal.querySelector('#settingsCrystalGlowToggle')
  if (crystalGlowToggle) {
    crystalGlowToggle.checked = Boolean(getConfigValue('crystalGlowEnabled'))
    crystalGlowToggle.addEventListener('change', event => {
      setConfigValue('crystalGlowEnabled', event.target.checked)
    })
  }
  for (const [inputId, configId] of [
    ...UNIT_SHADOW_CONTROLS.map(([name, configId]) => [`settingsUnitShadow${name}Range`, configId])
  ]) {
    modal.querySelector(`#${inputId}`)?.addEventListener('input', event => {
      setConfigValue(configId, Number(event.target.value))
      unitShadowSettingsDirty = true
      syncUnitShadowControls(modal)
    })
  }
  for (const [name, id] of EXTRA_WATER_CONTROLS) {
    modal.querySelector(`#settingsWater${name}Range`)?.addEventListener('input', event => {
      setConfigValue(id, Number(event.target.value))
      syncWaterGraphicsControls(modal)
    })
  }
  modal.querySelector('#settingsCoastalShallowsToggle')?.addEventListener('change', event => {
    setConfigValue('coastalShallowsEnabled', event.target.checked)
  })
  modal.querySelector('#settingsCoastalShallowsLengthRange')?.addEventListener('input', event => {
    setConfigValue('coastalShallowsLength', Number(event.target.value))
    syncWaterGraphicsControls(modal)
  })
  initTodoTokenSettings(modal)
  initDiplomacySettings(modal)
  initLlmSettingsPanel()
  initModelUsageStatisticsPanel()
  initJevSettingsPanel()
  initAiaSettingsPanel()
  initLocalAiSetupWizard()
  initFourOwnerModelCheckPanel()

  if (closeBtn) {
    closeBtn.addEventListener('click', () => closeModal(modal))
  }

  modal.addEventListener('click', event => {
    if (event.target === modal) {
      closeModal(modal)
    }
  })

  if (runtimeLaunchBtn) {
    runtimeLaunchBtn.addEventListener('click', () => {
      runtimeConfigDialog.openDialog()
    })
  }

  if (frameLimiterToggle) {
    frameLimiterToggle.checked = gameState.frameLimiterEnabled !== false
    frameLimiterToggle.addEventListener('change', (event) => {
      gameState.frameLimiterEnabled = event.target.checked
    })
  }

  if (radarOfflineAnimationToggle) {
    radarOfflineAnimationToggle.checked = gameState.radarOfflineAnimationEnabled !== false
    radarOfflineAnimationToggle.addEventListener('change', (event) => {
      const enabled = event.target.checked
      gameState.radarOfflineAnimationEnabled = enabled
      saveRadarOfflineAnimationSetting(enabled)
    })
  }

  if (dynamicWaterLandBlendToggle) {
    dynamicWaterLandBlendToggle.checked = gameState.dynamicWaterLandBlendEnabled !== false
    dynamicWaterLandBlendToggle.addEventListener('change', (event) => {
      gameState.dynamicWaterLandBlendEnabled = event.target.checked
      try { setStoredItem(DYNAMIC_WATER_LAND_BLEND_KEY, event.target.checked ? 'true' : 'false') } catch (error) { window.logger.warn('Failed to save dynamic water shoreline setting:', error) }
    })
  }

  if (decorativeFadeToggle) {
    decorativeFadeToggle.checked = gameState.decorativeFadeEnabled !== false
    decorativeFadeToggle.addEventListener('change', event => {
      gameState.decorativeFadeEnabled = event.target.checked
      try { setStoredItem(DECORATIVE_FADE_KEY, event.target.checked ? 'true' : 'false') } catch (error) { window.logger.warn('Failed to save decorative fade setting:', error) }
    })
  }

  for (const [id, configId] of [
    ['settingsWaterStrengthRange', WATER_SETTINGS_CONFIG_IDS.strength],
    ['settingsWaterSpeedRange', WATER_SETTINGS_CONFIG_IDS.speed]
  ]) {
    const input = modal.querySelector(`#${id}`)
    input?.addEventListener('input', event => {
      setConfigValue(configId, Number(event.target.value))
      syncWaterGraphicsControls(modal)
    })
  }

  if (waterHeightRange) {
    waterHeightRange.addEventListener('input', event => {
      const height = Number(event.target.value)
      if (Number.isFinite(height) && height > 0) {
        setConfigValue(WATER_SETTINGS_CONFIG_IDS.zoom, 1 / height)
        syncWaterGraphicsControls(modal)
      }
    })
  }

  if (oceanWaterToggle) {
    oceanWaterToggle.checked = getConfigValue(WATER_SETTINGS_CONFIG_IDS.ocean) !== false
    oceanWaterToggle.addEventListener('change', event => {
      setConfigValue(WATER_SETTINGS_CONFIG_IDS.ocean, event.target.checked)
      syncWaterGraphicsControls(modal)
    })
  }

  if (waterToneRange) {
    waterToneRange.value = String(getConfigValue(WATER_SETTINGS_CONFIG_IDS.tone) ?? 0)
    waterToneRange.addEventListener('input', (event) => {
      setConfigValue(WATER_SETTINGS_CONFIG_IDS.tone, Number(event.target.value))
      syncWaterGraphicsControls(modal)
    })
  }

  if (waterSaturationRange) {
    waterSaturationRange.value = String(getConfigValue(WATER_SETTINGS_CONFIG_IDS.saturation) ?? 1)
    waterSaturationRange.addEventListener('input', (event) => {
      setConfigValue(WATER_SETTINGS_CONFIG_IDS.saturation, Number(event.target.value))
      syncWaterGraphicsControls(modal)
    })
  }

  if (mobilePixelDensityRange) {
    mobilePixelDensityRange.value = String(getConfigValue(WATER_SETTINGS_CONFIG_IDS.pixelDensity) ?? 1)
    mobilePixelDensityRange.addEventListener('input', (event) => {
      setConfigValue(WATER_SETTINGS_CONFIG_IDS.pixelDensity, Number(event.target.value))
      syncWaterGraphicsControls(modal)
    })
  }
  if (rendererBackendSelect) {
    rendererBackendSelect.value = rendererBackendSelectValue(getConfigValue(WATER_SETTINGS_CONFIG_IDS.rendererBackend))
    rendererBackendSelect.addEventListener('change', event => {
      setConfigValue(WATER_SETTINGS_CONFIG_IDS.rendererBackend, event.target.value)
      refreshRendererBackendControls(modal)
    })
  }

  bindTrackMarkControls(modal)
  bindContrailControls(modal)
  bindMixBalanceControl(modal)
  refreshRendererBackendControls(modal)
}

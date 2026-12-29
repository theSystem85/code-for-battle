// Dedicated AIA section of the settings modal.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// This is the only settings UI AIA touches. It reads/writes exclusively the
// dedicated `rts_aia_settings` store and lists models from the ALREADY
// configured JEV local model pool (existing settings, read-only here). No
// endpoint, API key or secret is entered or stored for AIA, and no other
// settings panel is modified.

import { getAiaSettings, updateAiaSettings, AIA_MIN_POLL_INTERVAL_SECONDS, AIA_MAX_POLL_INTERVAL_SECONDS } from '../aia/aiaSettings.js'
import { AIA_GATEWAY_MODELS } from '../aia/aiaAdapter.js'
import { listConfiguredJevEconomicModels, resolveLocalPoolModel } from '../ai/jevSettings.js'
import { hasGatewaySessionKey } from '../ai/localModelEndpoint.js'
import { showNotification } from './notifications.js'

function renderModelOptions(select, settings) {
  if (!select) return
  const pool = listConfiguredJevEconomicModels().filter(entry => entry.baseUrl && entry.capabilities.includes('aia'))
  // Existing fixed-gateway selections remain usable until the user switches.
  // New choices are drawn only from the shared configured pool.
  if (!settings.modelFromPool && settings.modelKey && !pool.some(entry => entry.key === settings.modelKey)) {
    const legacy = AIA_GATEWAY_MODELS.find(entry => entry.key === settings.modelKey)
    if (legacy) pool.push({ ...legacy, label: legacy.label + ' (legacy selection)' })
  }
  select.textContent = ''
  const placeholder = document.createElement('option')
  placeholder.textContent = settings.modelKey && pool.some(entry => entry.key === settings.modelKey)
    ? 'Choose a local model'
    : 'Choose a local model (none selected)'
  placeholder.value = ''
  select.appendChild(placeholder)
  for (const entry of pool) {
    const option = document.createElement('option')
    option.textContent = entry.label || entry.model
    option.value = entry.key
    select.appendChild(option)
  }
  select.value = pool.some(entry => entry.key === settings.modelKey) ? settings.modelKey : ''
  const hint = document.getElementById('settingsAiaModelHint')
  if (hint) {
    hint.textContent = hasGatewaySessionKey()
      ? 'Select a configured gateway model from the game model pool. Add one under Local economy models or Independent local commentary; no fallback or model auto-start.'
      : 'Enter the owner-supplied memory-only gateway session key in Local economy models or Independent local commentary. AIA stores no key.'
  }
}

export function initAiaSettingsPanel() {
  const settings = getAiaSettings()

  const enabledInput = document.getElementById('settingsAiaEnabled')
  if (enabledInput) {
    enabledInput.checked = settings.enabled === true
    enabledInput.addEventListener('change', () => {
      const enabled = enabledInput.checked === true
      updateAiaSettings({ enabled })
      if (enabled) {
        showNotification('AIA enabled. It stays locked until you own a completed, powered AI Center.')
      }
      document.dispatchEvent(new CustomEvent('aiaSettingsChanged'))
    })
  }

  const modelSelect = document.getElementById('settingsAiaModel')
  if (modelSelect) {
    renderModelOptions(modelSelect, settings)
    modelSelect.addEventListener('change', () => {
      updateAiaSettings({ modelKey: modelSelect.value || '', modelFromPool: Boolean(resolveLocalPoolModel(modelSelect.value, 'aia')) })
      document.dispatchEvent(new CustomEvent('aiaSettingsChanged'))
    })
    // Keep the list fresh when the existing JEV pool changes elsewhere.
    document.addEventListener('jevModelPoolChanged', () => {
      const current = getAiaSettings()
      if (current.modelFromPool && current.modelKey && !resolveLocalPoolModel(current.modelKey, 'aia')) {
        updateAiaSettings({ modelKey: '', modelFromPool: true })
        document.dispatchEvent(new CustomEvent('aiaSettingsChanged'))
      }
      renderModelOptions(modelSelect, getAiaSettings())
    })
  }

  const ttsInput = document.getElementById('settingsAiaTts')
  if (ttsInput) {
    ttsInput.checked = settings.ttsEnabled !== false
    ttsInput.addEventListener('change', () => {
      updateAiaSettings({ ttsEnabled: ttsInput.checked === true })
      document.dispatchEvent(new CustomEvent('aiaSettingsChanged'))
    })
  }

  const intervalInput = document.getElementById('settingsAiaPollInterval')
  if (intervalInput) {
    intervalInput.min = String(AIA_MIN_POLL_INTERVAL_SECONDS)
    intervalInput.max = String(AIA_MAX_POLL_INTERVAL_SECONDS)
    intervalInput.value = String(settings.pollIntervalSeconds)
    intervalInput.addEventListener('change', () => {
      updateAiaSettings({ pollIntervalSeconds: Number(intervalInput.value) })
      intervalInput.value = String(getAiaSettings().pollIntervalSeconds)
    })
  }
}

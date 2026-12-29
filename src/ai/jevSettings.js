import { getStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'

const JEV_SETTINGS_KEY = 'rts_jev_settings'

/** Read-only ordinary economic / service scopes exposed in the picker UI. */
export const JEV_SUPPORTED_MODES = Object.freeze([
  'ordinary-economy',
  'ordinary-service'
])

export const DEFAULT_JEV_SETTINGS = {
  endpoint: {
    provider: 'ollama',
    baseUrl: 'http://localhost:11434'
  },
  economicModelPool: [],
  ownEconomyPilotEnabled: false
}

let currentSettings = null
let pilotRevision = 0

function mergeSettings(base, patch) {
  if (!patch || typeof patch !== 'object') return base
  const merged = { ...base }
  Object.entries(patch).forEach(([key, value]) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      merged[key] = mergeSettings(base[key] || {}, value)
    } else if (value !== undefined) {
      merged[key] = value
    }
  })
  return merged
}

export function buildJevModelEntryKey(providerId, model) {
  return `${providerId}:${model}`
}

export function normalizeJevModelPool(pool) {
  if (!Array.isArray(pool)) return []
  return pool
    .filter(entry => entry?.provider && entry?.model)
    .map(entry => {
      const key = entry.key || buildJevModelEntryKey(entry.provider, entry.model)
      const displayName = typeof entry.displayName === 'string' && entry.displayName.trim()
        ? entry.displayName.trim()
        : entry.model
      return {
        key,
        provider: entry.provider,
        model: entry.model,
        displayName,
        supportedModes: JEV_SUPPORTED_MODES
      }
    })
}

export function loadJevSettings() {
  if (currentSettings) return currentSettings
  let stored = null
  try {
    const raw = getStoredItem(JEV_SETTINGS_KEY)
    stored = raw ? JSON.parse(raw) : null
  } catch (err) {
    window.logger?.warn?.('[JEV] Failed to parse stored settings:', err)
  }
  currentSettings = mergeSettings(DEFAULT_JEV_SETTINGS, stored)
  currentSettings.economicModelPool = normalizeJevModelPool(currentSettings.economicModelPool)
  return currentSettings
}

export function getJevSettings() {
  return loadJevSettings()
}

export function getJevSettingsRevision() { return pilotRevision }

export function updateJevSettings(patch) {
  const previous = loadJevSettings()
  const merged = mergeSettings(previous, patch)
  if (previous.ownEconomyPilotEnabled !== merged.ownEconomyPilotEnabled ||
      JSON.stringify(previous.endpoint) !== JSON.stringify(merged.endpoint)) pilotRevision++
  merged.economicModelPool = normalizeJevModelPool(merged.economicModelPool)
  currentSettings = merged
  try {
    setStoredItem(JEV_SETTINGS_KEY, JSON.stringify(merged))
  } catch (err) {
    window.logger?.warn?.('[JEV] Failed to persist settings:', err)
  }
  return merged
}

export function listConfiguredJevEconomicModels(settings = getJevSettings()) {
  return normalizeJevModelPool(settings.economicModelPool).map(entry => ({
    key: entry.key,
    label: entry.displayName,
    provider: entry.provider,
    model: entry.model,
    supportedModes: entry.supportedModes
  }))
}

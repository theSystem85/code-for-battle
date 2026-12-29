import { getStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'
import { isLocalModelId, normalizeLocalEndpoint } from './localModelEndpoint.js'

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
  ownEconomyPilotEnabled: false,
  pilotModelKey: null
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

/** Local capability labels are derived from supported routes, never supplied by a model. */
export function localModelCapabilities(provider, model) {
  if (provider === 'cfb-gateway') {
    if (model === 'qwen') return ['economy', 'commentary', 'aia']
    if (model === 'jev') return ['economy', 'aia']
    if (model === 'pups') return ['commentary', 'aia']
    return []
  }
  if (provider === 'jev-decision') return ['economy']
  if (provider === 'ollama' || provider === 'openai-compatible') return ['economy', 'commentary', 'draft']
  return []
}

export function normalizeJevModelPool(pool, previousEndpoint) {
  if (!Array.isArray(pool)) return []
  const entries = new Map()
  for (const entry of pool) {
    if (!isLocalModelId(entry?.model)) continue
    const capabilities = localModelCapabilities(entry.provider, entry.model)
    if (!capabilities.length) continue
    // Older entries only recorded a provider/model and shared one endpoint.
    // Recover that legacy endpoint only once, when the protocol matches.
    const legacyUrl = entry.provider === 'cfb-gateway' ? 'http://127.0.0.1:8027' :
      previousEndpoint?.provider === entry.provider ? previousEndpoint.baseUrl : ''
    const endpoint = normalizeLocalEndpoint(entry.provider, entry.baseUrl ?? legacyUrl)
    const key = entry.key || buildJevModelEntryKey(entry.provider, entry.model)
    const displayName = typeof entry.displayName === 'string' && entry.displayName.trim()
      ? entry.displayName.trim() : entry.model
    entries.set(key, {
      key,
      provider: entry.provider,
      baseUrl: endpoint?.baseUrl || '',
      model: entry.model,
      displayName,
      capabilities,
      supportedModes: capabilities.includes('economy') ? JEV_SUPPORTED_MODES : []
    })
  }
  return [...entries.values()]
}

export function resolveLocalPoolModel(key, capability, settings = getJevSettings()) {
  const entry = normalizeJevModelPool(settings?.economicModelPool, settings?.endpoint)
    .find(item => item.key === key && item.capabilities.includes(capability))
  if (!entry || !entry.baseUrl) return null
  return { provider: entry.provider, baseUrl: entry.baseUrl, model: entry.model, label: entry.displayName }
}

/** Upsert an explicit private endpoint; never persist credential fields. */
export function addLocalPoolModel(endpoint, model, displayName = model) {
  const normalized = normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)
  if (!normalized || !isLocalModelId(model) || !localModelCapabilities(normalized.provider, model).length) return null
  const settings = getJevSettings()
  const previous = normalizeJevModelPool(settings.economicModelPool, settings.endpoint)
  const matching = previous.find(entry => entry.provider === normalized.provider && entry.model === model &&
    (entry.baseUrl === normalized.baseUrl || !entry.baseUrl))
  const legacyKey = buildJevModelEntryKey(normalized.provider, model)
  const key = matching?.key || (previous.some(entry => entry.key === legacyKey)
    ? legacyKey + '@' + normalized.baseUrl : legacyKey)
  const pool = previous.filter(entry => entry.key !== key)
  pool.push({ ...normalized, key, model, displayName })
  updateJevSettings({ economicModelPool: pool })
  return key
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
  currentSettings.economicModelPool = normalizeJevModelPool(currentSettings.economicModelPool, currentSettings.endpoint)
  return currentSettings
}

export function getJevSettings() {
  return loadJevSettings()
}

export function getJevSettingsRevision() { return pilotRevision }

export function updateJevSettings(patch) {
  const previous = loadJevSettings()
  const merged = mergeSettings(previous, patch)
  merged.economicModelPool = normalizeJevModelPool(merged.economicModelPool, previous.endpoint)
  if (previous.ownEconomyPilotEnabled !== merged.ownEconomyPilotEnabled ||
      previous.pilotModelKey !== merged.pilotModelKey ||
      JSON.stringify(previous.economicModelPool) !== JSON.stringify(merged.economicModelPool) ||
      JSON.stringify(previous.endpoint) !== JSON.stringify(merged.endpoint)) pilotRevision++
  currentSettings = merged
  try {
    setStoredItem(JEV_SETTINGS_KEY, JSON.stringify(merged))
  } catch (err) {
    window.logger?.warn?.('[JEV] Failed to persist settings:', err)
  }
  return merged
}

export function listConfiguredJevEconomicModels(settings = getJevSettings()) {
  return normalizeJevModelPool(settings.economicModelPool, settings.endpoint).map(entry => ({
    key: entry.key,
    label: entry.displayName,
    provider: entry.provider,
    model: entry.model,
    baseUrl: entry.baseUrl,
    capabilities: entry.capabilities,
    supportedModes: entry.supportedModes
  }))
}

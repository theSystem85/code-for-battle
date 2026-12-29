// AIA (in-game AI assistant for the player) settings store.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// Isolation rules honoured here:
// - Dedicated storage key `rts_aia_settings`. AIA never reads, writes or
//   migrates the shared LLM settings (`rts_llm_settings`) or the JEV economy
//   settings (`rts_jev_settings`); those remain owned by their own features
//   (including the concurrently developed local AI settings/gateway work).
// - No API keys, endpoints or secrets are stored here. The only model
//   reference is a key into the already-configured JEV local model pool.
// - Default is disabled: nothing is sent to any model until the player opts
//   in, builds and powers an AI Center, and selects a configured model.
import { getStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'

export const AIA_SETTINGS_KEY = 'rts_aia_settings'

export const AIA_MIN_POLL_INTERVAL_SECONDS = 30
export const AIA_MAX_POLL_INTERVAL_SECONDS = 600
export const AIA_MAX_REQUESTS_PER_MINUTE = 4

export const DEFAULT_AIA_SETTINGS = Object.freeze({
  enabled: false,
  modelKey: '',
  modelFromPool: false,
  ttsEnabled: true,
  pollIntervalSeconds: 90,
  maxRequestsPerMinute: 2,
  minimized: false,
  hidden: false
})

function clampInterval(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return DEFAULT_AIA_SETTINGS.pollIntervalSeconds
  return Math.min(AIA_MAX_POLL_INTERVAL_SECONDS,
    Math.max(AIA_MIN_POLL_INTERVAL_SECONDS, Math.round(number)))
}

function clampRate(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return DEFAULT_AIA_SETTINGS.maxRequestsPerMinute
  return Math.min(AIA_MAX_REQUESTS_PER_MINUTE, Math.max(1, Math.round(number)))
}

function mergeSettings(base, patch) {
  if (!patch || typeof patch !== 'object') return { ...base }
  const merged = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) merged[key] = value
  }
  return merged
}

function normalizeSettings(settings) {
  const normalized = Object.fromEntries(Object.keys(DEFAULT_AIA_SETTINGS).map(key => [key, settings[key]]))
  normalized.enabled = normalized.enabled === true
  normalized.modelFromPool = normalized.modelFromPool === true
  normalized.ttsEnabled = normalized.ttsEnabled !== false
  normalized.modelKey = typeof normalized.modelKey === 'string' ? normalized.modelKey.trim() : ''
  normalized.pollIntervalSeconds = clampInterval(normalized.pollIntervalSeconds)
  normalized.maxRequestsPerMinute = clampRate(normalized.maxRequestsPerMinute)
  normalized.minimized = normalized.minimized === true
  normalized.hidden = normalized.hidden === true
  return normalized
}

let currentSettings = null

export function loadAiaSettings() {
  if (currentSettings) return currentSettings
  let stored = null
  try {
    const raw = getStoredItem(AIA_SETTINGS_KEY)
    stored = raw ? JSON.parse(raw) : null
  } catch (err) {
    window.logger?.warn?.('[AIA] Failed to parse stored settings:', err)
  }
  currentSettings = normalizeSettings(mergeSettings(DEFAULT_AIA_SETTINGS, stored || {}))
  return currentSettings
}

export function saveAiaSettings(settings) {
  currentSettings = normalizeSettings(mergeSettings(DEFAULT_AIA_SETTINGS, settings || {}))
  try {
    setStoredItem(AIA_SETTINGS_KEY, JSON.stringify(currentSettings))
  } catch (err) {
    window.logger?.warn?.('[AIA] Failed to save settings:', err)
  }
  return currentSettings
}

export function updateAiaSettings(patch) {
  return saveAiaSettings(mergeSettings(loadAiaSettings(), patch))
}

export function getAiaSettings() {
  return loadAiaSettings()
}

/** Test helper: drop the in-memory cache so the next load re-reads storage. */
export function resetAiaSettingsCache() {
  currentSettings = null
}

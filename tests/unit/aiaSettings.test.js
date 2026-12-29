import { describe, it, expect, beforeEach } from 'vitest'

import '../setup.js'
import {
  DEFAULT_AIA_SETTINGS,
  AIA_SETTINGS_KEY,
  getAiaSettings,
  loadAiaSettings,
  saveAiaSettings,
  updateAiaSettings,
  resetAiaSettingsCache
} from '../../src/aia/aiaSettings.js'
import { getStoredItem } from '../../src/storage/indexedDbStorage.js'
import { updateJevSettings } from '../../src/ai/jevSettings.js'

describe('AIA settings store', () => {
  beforeEach(() => {
    resetAiaSettingsCache()
  })

  it('[U11461] defaults to disabled with safe bounded options', () => {
    const settings = getAiaSettings()
    expect(settings.enabled).toBe(false)
    expect(settings.modelKey).toBe('')
    expect(settings.ttsEnabled).toBe(true)
    expect(settings.pollIntervalSeconds).toBe(DEFAULT_AIA_SETTINGS.pollIntervalSeconds)
    expect(settings.minimized).toBe(false)
    expect(settings.hidden).toBe(false)
  })

  it('[U11462] persists updates under the dedicated AIA key only', () => {
    updateAiaSettings({ enabled: true, modelKey: 'ollama:qwen2.5:7b' })
    const raw = JSON.parse(getStoredItem(AIA_SETTINGS_KEY))
    expect(raw.enabled).toBe(true)
    expect(raw.modelKey).toBe('ollama:qwen2.5:7b')
    // Round-trip through the cache-less loader.
    resetAiaSettingsCache()
    expect(getAiaSettings().modelKey).toBe('ollama:qwen2.5:7b')
  })

  it('[U11463] clamps poll interval and request rate into bounded ranges', () => {
    saveAiaSettings({ pollIntervalSeconds: 5, maxRequestsPerMinute: 99 })
    const settings = getAiaSettings()
    expect(settings.pollIntervalSeconds).toBe(30)
    expect(settings.maxRequestsPerMinute).toBe(4)
    saveAiaSettings({ pollIntervalSeconds: 99999, maxRequestsPerMinute: 0 })
    const clamped = getAiaSettings()
    expect(clamped.pollIntervalSeconds).toBe(600)
    expect(clamped.maxRequestsPerMinute).toBe(1)
  })

  it('[U11464] never overwrites or duplicates the existing JEV and LLM settings stores', () => {
    updateJevSettings({
      endpoint: { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
      economicModelPool: [{ provider: 'ollama', model: 'qwen2.5:7b', displayName: 'Qwen' }]
    })
    const jevStoredBefore = getStoredItem('rts_jev_settings')
    const llmStoredBefore = getStoredItem('rts_llm_settings')

    updateAiaSettings({ enabled: true, modelKey: 'ollama:qwen2.5:7b', ttsEnabled: false })

    expect(getStoredItem('rts_jev_settings')).toBe(jevStoredBefore)
    expect(getStoredItem('rts_llm_settings')).toBe(llmStoredBefore)
    expect(getStoredItem(AIA_SETTINGS_KEY)).toBeTruthy()
  })

  it('[U11465] loadAiaSettings re-reads storage after a cache reset', () => {
    saveAiaSettings({ enabled: true })
    resetAiaSettingsCache()
    expect(loadAiaSettings().enabled).toBe(true)
    saveAiaSettings({ enabled: false })
    expect(loadAiaSettings().enabled).toBe(false)
  })
})

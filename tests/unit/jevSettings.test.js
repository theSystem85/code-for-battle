import { describe, it, expect, beforeEach } from 'vitest'

import '../setup.js'
import {
  buildJevModelEntryKey,
  getJevSettings,
  JEV_SUPPORTED_MODES,
  listConfiguredJevEconomicModels,
  updateJevSettings
} from '../../src/ai/jevSettings.js'

describe('JEV economic settings', () => {
  beforeEach(() => {
    updateJevSettings({
      endpoint: { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
      economicModelPool: []
    })
  })

  it('[U10095] builds stable model keys and exposes supported ordinary modes', () => {
    expect(buildJevModelEntryKey('ollama', 'llama3.2:3b')).toBe('ollama:llama3.2:3b')
    expect(JEV_SUPPORTED_MODES).toEqual(['ordinary-economy', 'ordinary-service'])
  })

  it('[U10096] normalizes configured economic model identities for the picker', () => {
    updateJevSettings({
      economicModelPool: [{
        provider: 'ollama',
        model: 'qwen2.5:7b',
        displayName: 'Qwen 2.5 7B'
      }]
    })
    const models = listConfiguredJevEconomicModels()
    expect(models).toHaveLength(1)
    expect(models[0].label).toBe('Qwen 2.5 7B')
    expect(models[0].supportedModes).toEqual(JEV_SUPPORTED_MODES)
    expect(getJevSettings().endpoint.baseUrl).toBe('http://127.0.0.1:11434')
  })
})

import { describe, it, expect, beforeEach } from 'vitest'

import '../setup.js'
import { updateJevSettings } from '../../src/ai/jevSettings.js'
import {
  applyDisplayOnlyJevSelection,
  buildPartyControllerOptions,
  formatJevEconomicModelIdentity,
  formatPartyControllerStatus,
  getPartyControllerSelectValue,
  isJevControllerValue,
  parseJevControllerValue,
  PARTY_CONTROLLER_VALUE
} from '../../src/ui/jevPartyControllerPicker.js'

describe('JEV party controller picker (display only)', () => {
  beforeEach(() => {
    updateJevSettings({
      endpoint: { provider: 'ollama', baseUrl: 'http://localhost:11434' },
      economicModelPool: [{
        key: 'ollama:llama3.2:3b',
        provider: 'ollama',
        model: 'llama3.2:3b',
        displayName: 'Llama 3.2 Local'
      }]
    })
  })

  it('[U10089] lists JEV economic models with human and local choices', () => {
    const labels = buildPartyControllerOptions({ includeManual: false }).map(option => option.label)
    expect(labels).toContain('⚙️ Local AI')
    expect(labels.some(label => label.includes('Llama 3.2 Local · identity only'))).toBe(true)
  })

  it('[U10090] marks JEV picker values and resolves display identity', () => {
    const value = 'jev:ollama:llama3.2:3b'
    expect(isJevControllerValue(value)).toBe(true)
    expect(parseJevControllerValue(value)).toBe('ollama:llama3.2:3b')
    expect(formatJevEconomicModelIdentity('ollama:llama3.2:3b')).toContain('Llama 3.2 Local')
  })

  it('[U10091] prefers JEV selection over strategic assignment in the select value', () => {
    const party = {
      aiActive: true,
      llmControlled: true,
      llmModelKey: 'openai:gpt-5-nano',
      jevEconomicModelKey: 'ollama:llama3.2:3b'
    }
    expect(getPartyControllerSelectValue(party)).toBe('jev:ollama:llama3.2:3b')
  })

  it('[U10092] applies display-only JEV state without enabling strategic control', () => {
    const party = { aiActive: true, llmControlled: true, llmModelKey: 'openai:gpt-5-nano' }
    applyDisplayOnlyJevSelection(party, 'ollama:llama3.2:3b')
    expect(party.jevEconomicModelKey).toBe('ollama:llama3.2:3b')
    expect(party.jevEconomicPilotDisplayOnly).toBe(true)
    expect(party.llmControlled).toBe(true)
    expect(party.llmModelKey).toBe('openai:gpt-5-nano')
  })

  it('[U10093] shows ordinary economy scope in party status text', () => {
    const party = {
      aiActive: true,
      jevEconomicModelKey: 'ollama:llama3.2:3b'
    }
    const status = formatPartyControllerStatus(party)
    expect(status).toMatch(/^JEV:/)
    expect(status).toContain('ordinary-economy')
  })

  it('[U10094] uses manual takeover value for the host party', () => {
    const party = { aiActive: false, localAutomationEnabled: false, llmControlled: false }
    expect(getPartyControllerSelectValue(party, { includeManual: true })).toBe(PARTY_CONTROLLER_VALUE.MANUAL)
  })
})

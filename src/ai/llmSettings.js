import { getStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'

const LLM_SETTINGS_KEY = 'rts_llm_settings'

export const DEFAULT_LLM_SETTINGS = {
  strategic: {
    enabled: false,
    tickSeconds: 60,
    provider: 'openai',
    verbosity: 'minimal',
    maxActions: 50,
    pollIntervalSeconds: 60
  },
  commentary: {
    enabled: false,
    provider: 'openai',
    modelKey: '',
    source: 'pool',
    localPoolModelKey: null,
    localEndpoint: { provider: 'ollama', baseUrl: 'http://localhost:11434', model: '' },
    promptOverride: '',
    ttsEnabled: true,
    voiceName: '',
    pollIntervalSeconds: 60
  },
  providers: {
    openai: {
      apiKey: '',
      baseUrl: 'https://api.openai.com/v1',
      model: '',
      riskAccepted: false
    },
    inceptionlabs: {
      apiKey: '',
      baseUrl: 'https://api.inceptionlabs.ai/v1',
      model: '',
      riskAccepted: false
    },
    anthropic: {
      apiKey: '',
      baseUrl: 'https://api.anthropic.com',
      model: '',
      riskAccepted: false
    },
    xai: {
      apiKey: '',
      baseUrl: 'https://api.x.ai/v1',
      model: '',
      riskAccepted: false
    },
    ollama: {
      apiKey: '',
      baseUrl: 'http://localhost:11434',
      model: '',
      riskAccepted: false
    }
  },
  strategicModelPool: []
}

let currentSettings = null

function normalizeInceptionlabsSettings(settings) {
  const next = { ...settings }
  const currentModel = next.providers?.inceptionlabs?.model
  if (currentModel === 'mercury-m2' || currentModel === 'Mercury 2') {
    next.providers = {
      ...next.providers,
      inceptionlabs: {
        ...next.providers.inceptionlabs,
        model: 'mercury-2'
      }
    }
  }

  const pool = Array.isArray(next.strategicModelPool) ? next.strategicModelPool : []
  let changed = false
  const mappedPool = pool.map(entry => {
    if (entry?.provider !== 'inceptionlabs') return entry
    if (entry?.model !== 'mercury-m2' && entry?.model !== 'Mercury 2') return entry
    changed = true
    return {
      ...entry,
      model: 'mercury-2',
      key: 'inceptionlabs:mercury-2'
    }
  })
  if (changed) {
    next.strategicModelPool = mappedPool
  }

  if (next.commentary?.modelKey === 'inceptionlabs:Mercury 2') {
    next.commentary = {
      ...next.commentary,
      modelKey: 'inceptionlabs:mercury-2'
    }
  }

  return next
}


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

export function loadLlmSettings() {
  if (currentSettings) return currentSettings
  let stored = null
  try {
    const raw = getStoredItem(LLM_SETTINGS_KEY)
    stored = raw ? JSON.parse(raw) : null
  } catch (err) {
    window.logger.warn('[LLM] Failed to parse stored settings:', err)
  }
  currentSettings = normalizeInceptionlabsSettings(mergeSettings(DEFAULT_LLM_SETTINGS, stored || {}))
  return currentSettings
}

export function saveLlmSettings(settings) {
  currentSettings = normalizeInceptionlabsSettings(mergeSettings(DEFAULT_LLM_SETTINGS, settings || {}))
  try {
    setStoredItem(LLM_SETTINGS_KEY, JSON.stringify(currentSettings))
  } catch (err) {
    window.logger.warn('[LLM] Failed to save settings:', err)
  }
  return currentSettings
}

export function updateLlmSettings(patch) {
  const existing = loadLlmSettings()
  return saveLlmSettings(mergeSettings(existing, patch))
}

export function getLlmSettings() {
  return loadLlmSettings()
}

export function getProviderSettings(providerId) {
  const settings = loadLlmSettings()
  return settings.providers?.[providerId] || null
}

export { LLM_SETTINGS_KEY }

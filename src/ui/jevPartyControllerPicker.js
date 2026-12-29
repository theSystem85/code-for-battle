import { getLlmSettings } from '../ai/llmSettings.js'
import {
  getJevSettings,
  listConfiguredJevEconomicModels,
  JEV_SUPPORTED_MODES
} from '../ai/jevSettings.js'

export const PARTY_CONTROLLER_VALUE = {
  MANUAL: 'manual',
  NATIVE: 'local'
}

export const JEV_CONTROLLER_PREFIX = 'jev:'
function formatStrategicModelName(providerId, model) {
  if (providerId === 'inceptionlabs' && model === 'mercury-2') return 'Mercury 2'
  return model
}

export function getAvailableStrategicModels(settings = getLlmSettings()) {
  const fallbackTick = settings.strategic?.tickSeconds || 60
  const pool = Array.isArray(settings.strategicModelPool) ? settings.strategicModelPool : []
  return pool
    .filter(entry => entry?.provider && entry?.model)
    .map(entry => ({
      key: entry.key,
      label: `${formatStrategicModelName(entry.provider, entry.model)} (${entry.tickSeconds || fallbackTick}s)`
    }))
}

export function getPartyControllerSelectValue(partyState, { includeManual = false } = {}) {
  if (includeManual && partyState.aiActive === false) {
    return PARTY_CONTROLLER_VALUE.MANUAL
  }
  if (partyState.jevEconomicModelKey) {
    return `${JEV_CONTROLLER_PREFIX}${partyState.jevEconomicModelKey}`
  }
  if (partyState.llmControlled === false) {
    return PARTY_CONTROLLER_VALUE.NATIVE
  }
  if (partyState.llmModelKey) {
    return partyState.llmModelKey
  }
  return PARTY_CONTROLLER_VALUE.NATIVE
}

export function isJevControllerValue(value) {
  return typeof value === 'string' && value.startsWith(JEV_CONTROLLER_PREFIX)
}

export function parseJevControllerValue(value) {
  if (!isJevControllerValue(value)) return null
  const key = value.slice(JEV_CONTROLLER_PREFIX.length)
  return key || null
}

export function buildPartyControllerOptions({ includeManual = false } = {}) {
  const options = []
  if (includeManual) {
    options.push({ value: PARTY_CONTROLLER_VALUE.MANUAL, label: 'Take Over' })
  }
  options.push({ value: PARTY_CONTROLLER_VALUE.NATIVE, label: '⚙️ Local AI' })

  listConfiguredJevEconomicModels().filter(model => model.capabilities.includes('economy')).forEach(model => {
    options.push({
      value: `${JEV_CONTROLLER_PREFIX}${model.key}`,
      label: `🏭 JEV ${model.label} · identity only`,
      group: 'jev'
    })
  })

  getAvailableStrategicModels().forEach(model => {
    options.push({
      value: model.key,
      label: `🤖 ${model.label}`,
      group: 'strategic'
    })
  })

  return options
}

export function formatJevEconomicModelIdentity(modelKey, settings = getJevSettings()) {
  if (!modelKey) return ''
  const entry = listConfiguredJevEconomicModels(settings).find(model => model.key === modelKey)
  if (!entry) return modelKey
  const modes = (entry.supportedModes || JEV_SUPPORTED_MODES).join(', ')
  return `${entry.label} (${modes})`
}

export function formatPartyControllerStatus(partyState, settings = getJevSettings()) {
  if (partyState.aiActive === false && partyState.localAutomationEnabled !== true) {
    return ''
  }
  if (partyState.jevEconomicModelKey) {
    return `JEV: ${formatJevEconomicModelIdentity(partyState.jevEconomicModelKey, settings)}`
  }
  return ''
}

/**
 * Display-only JEV selection for the ordinary economic/service pilot.
 * Does not enable strategic LLM combat control or endpoint calls.
 */
export function applyDisplayOnlyJevSelection(partyState, modelKey) {
  if (!partyState) return null
  partyState.jevEconomicModelKey = modelKey || null
  if (modelKey) {
    partyState.jevEconomicPilotDisplayOnly = true
  } else {
    partyState.jevEconomicPilotDisplayOnly = false
  }
  return partyState
}

export function clearJevSelection(partyState) {
  return applyDisplayOnlyJevSelection(partyState, null)
}

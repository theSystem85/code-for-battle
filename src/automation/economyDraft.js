import { parseCFBL } from './cfbl/parser.js'
import { getJevSettings, listConfiguredJevEconomicModels } from '../ai/jevSettings.js'
import { normalizeLocalEndpoint, requestLocalText } from '../ai/localModelEndpoint.js'
import { isEffectivelyOffline } from '../pwa/offlineState.js'

// Only data crosses the model boundary.
const instructions = [
  'Map one English request for a fixed minimum total of my own vehicles.',
  'Reply with exactly two words: harvester, ambulance or tankerTruck followed by an integer 1 through 20.',
  'Example: replace my missing ambulance -> ambulance 1.',
  'For ratios, multiple rules, ambiguous or other requests reply unsupported. Never return code.'
].join(' ')

export function draftProvider(settings = getJevSettings()) {
  const entry = listConfiguredJevEconomicModels(settings).find(item => item.key === settings.draftModelKey)
  if (!entry || entry.provider !== settings.endpoint?.provider) return null
  const endpoint = normalizeLocalEndpoint(entry.provider, settings.endpoint?.baseUrl)
  if (!endpoint || ['jev-decision', 'cfb-gateway'].includes(endpoint.provider)) return null
  return { baseUrl: endpoint.baseUrl, model: entry.model, ...(endpoint.provider === 'ollama' ? {} : { provider: endpoint.provider }) }
}

function template(unit, count) {
  return `build unit {
  scope global;
  run continuous;
  start 1;
  state 1 {
    do wait;
    while (unitCount(unitType=${unit}).absolute < ${count}) goto 2;
  }
  state 2 {
    do buildUnits(unitType=${unit},quantity=1,delivery=factoryRally) wait until produced;
  }
}`
}

export function reviewIssue(source) {
  const match = /unitCount\(unitType=(harvester|ambulance|tankerTruck)\)\.absolute < ([1-9]|1\d|20)\)/.exec(source)
  if (!match || template(match[1], match[2]) !== source) return 'Keep the original format and matching vehicle names. Use a total of 1–20.'
  const result = parseCFBL(source)
  return result.ast ? '' : result.diagnostics[0]?.message || 'Draft unavailable in this game.'
}

export function mapReply(reply) {
  if (typeof reply !== 'string' || reply.length > 64) return null
  const match = /^(harvester|ambulance|tankerTruck) ([1-9]|1\d|20)$/.exec(reply.trim())
  return match ? template(match[1], match[2]) : null
}

export async function requestDraft(provider, transcript, signal) {
  if (isEffectivelyOffline()) throw new Error('Offline')
  const reply = await requestLocalText({ provider: provider.provider || 'ollama', baseUrl: provider.baseUrl }, {
    model: provider.model,
    system: instructions,
    messages: [{ role: 'user', content: transcript }],
    maxTokens: 96, signal
  })
  return mapReply(reply)
}

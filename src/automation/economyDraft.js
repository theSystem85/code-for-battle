import { parseCFBL } from './cfbl/parser.js'
import { getJevSettings, listConfiguredJevEconomicModels } from '../ai/jevSettings.js'
import { requestOllamaChat } from '../ai/llmProviders.js'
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
  if (entry?.provider !== 'ollama' || settings.endpoint?.provider !== 'ollama') return null
  try {
    const url = new URL(settings.endpoint.baseUrl)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null
    return { baseUrl: url.href.replace(/\/$/, ''), model: entry.model }
  } catch { return null }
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
  const result = await requestOllamaChat(provider.baseUrl, {
    model: provider.model,
    system: instructions,
    messages: [{ role: 'user', content: transcript }],
    temperature: 0
  }, { credentials: 'omit', redirect: 'error', signal })
  return mapReply(result.text)
}

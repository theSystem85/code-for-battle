// FEAT-c3be99435c5775b2fb046b7e2d708b8a — independent factual local commentary.
import { getGatewaySessionRevision, hasGatewaySessionKey, isLocalModelId, normalizeLocalEndpoint, requestGatewayCommentary, requestGatewayEconomy, requestLocalDecision, requestLocalText } from './localModelEndpoint.js'
import { isEffectivelyOffline } from '../pwa/offlineState.js'
import { resolveLocalPoolModel } from './jevSettings.js'

const ordinaryBuilding = new Set(['powerPlant', 'oreRefinery', 'hospital', 'gasStation', 'vehicleWorkshop', 'fireDepartment'])
const ordinaryUnit = new Set(['harvester', 'ambulance', 'tankerTruck'])
const normalizeOwner = owner => owner === 'player' ? 'player1' : owner
const natural = value => Number.isFinite(value) ? Math.max(0, Math.min(1e9, Math.round(value))) : 0

export function buildOwnEconomySummary(state, units = []) {
  const owner = normalizeOwner(state?.humanPlayer)
  if (!/^player[1-4]$/.test(owner || '') || !state?.gameStarted || state.gameOver || state.mapEditMode || state.replayMode || state.isSpectator) return null
  const count = (items, types) => {
    const counts = Object.fromEntries([...types].map(type => [type, 0]))
    for (const item of items || []) {
      if (normalizeOwner(item?.owner) === owner && types.has(item.type) && !item.destroyed && !(item.health <= 0)) counts[item.type]++
    }
    return counts
  }
  // playerPowerSupply is NET balance, not generation. Older snapshots may
  // omit the production field; derive only from finite balance + consumption.
  const consumption = state.playerPowerConsumption
  const generation = Number.isFinite(state.playerTotalPowerProduction) ? state.playerTotalPowerProduction
    : Number.isFinite(state.playerPowerSupply) && Number.isFinite(consumption) ? state.playerPowerSupply + consumption : null
  if (!Number.isFinite(generation) || !Number.isFinite(consumption)) return null
  // Aggregate own economy only. No IDs, positions, opponent state or actions.
  return {
    credits: natural(state.money),
    generatedPower: natural(generation),
    consumedPower: natural(consumption),
    buildings: count(state.buildings, ordinaryBuilding),
    serviceUnits: count(units, ordinaryUnit)
  }
}

const COMMENTARY_OPTIONS = Object.freeze(['credits', 'power', 'services', 'skip'])
const DECISION_OPTIONS = Object.freeze(['review power supply', 'review ore income', 'review service fleet', 'no change'])
const localConfig = settings => normalizeLocalEndpoint(settings?.provider, settings?.baseUrl)

export function configuredLocalCommentary(settings) {
  const source = settings?.commentary?.localPoolModelKey == null ? settings?.commentary?.localEndpoint :
    resolveLocalPoolModel(settings.commentary.localPoolModelKey, 'commentary')
  const endpoint = localConfig(source)
  const model = source?.model
  return settings?.commentary?.source === 'local' && endpoint && endpoint.provider !== 'jev-decision' && isLocalModelId(model) && (endpoint.provider !== 'cfb-gateway' || (['qwen', 'pups'].includes(model) && hasGatewaySessionKey()))
    ? { ...endpoint, model, ...(endpoint.provider === 'cfb-gateway' ? { sessionRevision: getGatewaySessionRevision() } : {}) } : null
}

async function selectLocalOption(endpoint, model, summary, question, options, signal, onUsage) {
  if (!summary || isEffectivelyOffline()) return null
  if (endpoint.provider === 'cfb-gateway') {
    return requestGatewayEconomy(endpoint, model, summary, options, signal, onUsage)
  }
  if (endpoint.provider === 'jev-decision') {
    return requestLocalDecision(endpoint, { state: summary, question, options, signal, onUsage })
  }
  const reply = await requestLocalText(endpoint, {
    model,
    system: `Choose exactly one label from: ${options.join(' | ')}. Reply with that label only. No actions, no advice about other players, no code.`,
    messages: [{ role: 'user', content: JSON.stringify({ question, ownEconomy: summary }) }],
    maxTokens: 256, signal, onUsage
  })
  return options.includes(reply) ? reply : null
}

export async function selectOrdinaryEconomyDecision(endpoint, model, summary, options, signal, onUsage) {
  if (!Array.isArray(options) || !options.includes('no change') || options.some(option => !DECISION_OPTIONS.includes(option))) return null
  return selectLocalOption(endpoint, model, summary, 'Which ordinary management category is most relevant to review?', options, signal, onUsage)
}

export async function previewOrdinaryEconomyDecision(endpoint, model, summary, signal) {
  return selectOrdinaryEconomyDecision(endpoint, model, summary, DECISION_OPTIONS, signal)
}

export async function requestOwnEconomyCommentaryResult(endpoint, summary, signal, onUsage) {
  if (!summary || isEffectivelyOffline()) return { status: 'invalid', text: '' }
  let topic
  if (endpoint.provider === 'cfb-gateway') {
    const reply = await requestGatewayCommentary(endpoint, summary, signal, onUsage)
    topic = COMMENTARY_OPTIONS.includes(reply?.topic) ? reply.topic : null
  } else {
    topic = await selectLocalOption(endpoint, endpoint.model, summary, 'Choose the most useful factual economy commentary topic, or skip.', COMMENTARY_OPTIONS, signal, onUsage)
  }
  // Model only selects topic; factual copy is generated from verified numbers.
  if (topic === 'credits') return { status: 'ok', text: `Your balance is ${summary.credits} credits.` }
  if (topic === 'power') return { status: 'ok', text: `Your power supply is ${summary.generatedPower} MW, with ${summary.consumedPower} MW in use.` }
  if (topic === 'services') return { status: 'ok', text: `Your ordinary service fleet has ${Object.values(summary.serviceUnits).reduce((a, b) => a + b, 0)} vehicles.` }
  return { status: topic === 'skip' ? 'skip' : 'invalid', text: '' }
}

export async function requestOwnEconomyCommentary(endpoint, summary, signal, onUsage) {
  return (await requestOwnEconomyCommentaryResult(endpoint, summary, signal, onUsage)).text
}

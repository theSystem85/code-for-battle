import { captureModelUsage } from './modelUsageStatistics.js'
// FEAT-6490a6ebaa257f0faedd9e57853f52d1 / FEAT-513cea415cf245ca8a967b10455817b6 — own-only ordinary pilot.
import { buildOwnEconomySummary, selectOrdinaryEconomyDecision } from './localEconomyModel.js'
import { getGatewaySessionRevision, hasGatewaySessionKey, isLocalModelId, normalizeLocalEndpoint } from './localModelEndpoint.js'
import { getJevSettings, getJevSettingsRevision, resolveLocalPoolModel } from './jevSettings.js'
import { isEffectivelyOffline } from '../pwa/offlineState.js'

const tickets = new WeakMap()
const INTERVAL_MS = 60_000
const CHOICE_TYPES = Object.freeze({
  'review power supply': ['powerPlant'],
  'review ore income': ['oreRefinery'],
  'review service fleet': ['hospital', 'vehicleWorkshop']
})

export function ownEconomyPilotScope(state) {
  const session = state?.multiplayerSession
  const owner = state?.humanPlayer === 'player' ? 'player1' : state?.humanPlayer
  const party = state?.partyStates?.find(item => (item.partyId === 'player' ? 'player1' : item.partyId) === owner)
  return Boolean(state?.gameStarted && /^player[1-4]$/.test(owner || '') &&
    !state.gamePaused && !state.gameOver && !state.replayMode && !state.mapEditMode &&
    !state.isSpectator && !state.localPlayerDefeated && !state.buildingPlacementMode &&
    !session?.isRemote && !session?.inviteToken && (!session?.status || session.status === 'idle') &&
    (!session?.localRole || session.localRole === 'host') && !(party?.localAutomationEnabled && party?.aiActive))
}

function configuredPilot(settings) {
  // A selected pool entry owns its endpoint. A removed/incompatible entry
  // disables the pilot instead of silently falling through to a different model.
  const source = settings?.pilotModelKey == null ? settings?.endpoint :
    resolveLocalPoolModel(settings.pilotModelKey, 'economy', settings)
  const endpoint = normalizeLocalEndpoint(source?.provider, source?.baseUrl)
  const model = source?.model || ''
  if (settings?.ownEconomyPilotEnabled !== true || !endpoint ||
      (endpoint.provider === 'cfb-gateway' && (!hasGatewaySessionKey() || !['qwen', 'jev'].includes(model))) ||
      (endpoint.provider !== 'jev-decision' && !isLocalModelId(model))) return null
  return { ...endpoint, model, ...(endpoint.provider === 'cfb-gateway' ? { sessionRevision: getGatewaySessionRevision() } : {}) }
}

/** Engine-supplied legal choices. Only ordinary civilian economy categories. */
export function eligibleOwnEconomyChoices(summary, canQueue) {
  const options = {}
  if (!summary) return options
  if (summary.generatedPower < summary.consumedPower && canQueue('powerPlant')) options['review power supply'] = 'powerPlant'
  if (summary.buildings.oreRefinery === 0 && canQueue('oreRefinery')) options['review ore income'] = 'oreRefinery'
  for (const type of CHOICE_TYPES['review service fleet']) {
    if (summary.buildings[type] === 0 && canQueue(type)) { options['review service fleet'] = type; break }
  }
  return options
}

export function tickOwnEconomyPilot({ state, units, now = performance.now(), canQueue, queue, readSettings = getJevSettings, readRevision = getJevSettingsRevision, decide = selectOrdinaryEconomyDecision }) {
  // Local human's opt-in pilot only; no party AI, hostile actions, model-controlled
  // positions, or alternative production path. Every order reuses the native UI.
  const endpoint = configuredPilot(readSettings())
  if (!endpoint || !ownEconomyPilotScope(state) || isEffectivelyOffline()) return
  const revision = readRevision()
  const match = state.gameInstanceId
  const fingerprint = JSON.stringify(endpoint)
  const prior = tickets.get(state)
  if (prior?.match === match && (prior.pending || now - prior.at < INTERVAL_MS)) return
  const summary = buildOwnEconomySummary(state, units)
  const eligible = eligibleOwnEconomyChoices(summary, canQueue)
  const choices = Object.keys(eligible)
  if (!choices.length) return
  const pending = { match, at: now, pending: true }
  tickets.set(state, pending)
  const onUsage = captureModelUsage(state, state.humanPlayer)
  return Promise.resolve(decide(endpoint, endpoint.model, summary, [...choices, 'no change'], undefined, onUsage)).then(choice => {
    if (tickets.get(state) !== pending || state.gameInstanceId !== match || !ownEconomyPilotScope(state) ||
        readRevision() !== revision || JSON.stringify(configuredPilot(readSettings())) !== fingerprint || !choices.includes(choice)) return
    const type = eligible[choice]
    // A changed budget, building set or queue invalidates the previous decision.
    const current = eligibleOwnEconomyChoices(buildOwnEconomySummary(state, units), canQueue)
    if (current[choice] === type && canQueue(type)) queue(type)
  }).catch(() => {
    // Native/manual game controls remain available; no alternate model or retry storm.
  }).finally(() => { onUsage(null); pending.pending = false })
}

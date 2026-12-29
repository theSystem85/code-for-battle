// FEAT-dacf90eb0ea04068ba06db44f771563c — local receipts only. Ledger
// replacement on load/reset invalidates both history and pending attribution.
import { serializeScopedProductionLedger } from './scopedProductionLedger.js'
import { resolveLocalPoolModel } from '../ai/jevSettings.js'

const activations = new WeakMap()
const histories = new WeakMap()
const pending = new WeakMap()
const allowed = new Set(['powerPlant', 'oreRefinery', 'hospital', 'vehicleWorkshop'])

function localLedger(state) {
  return state?.gameStarted &&
    !state.gameOver && !state.localPlayerDefeated && !state.multiplayerSession?.inviteToken &&
    serializeScopedProductionLedger(state) ? state.scopedProductionLedger : null
}

function pilotIdentity(endpoint) {
  const { provider, model } = endpoint || {}
  if (!['ollama', 'openai-compatible', 'cfb-gateway', 'jev-decision'].includes(provider)) return null
  return typeof model === 'string' && /^[a-zA-Z0-9._:/+-]{1,128}$/.test(model)
    ? provider + ' · ' + model : provider
}

export function selectedOwnPilot(state, settings) {
  return settings?.ownEconomyPilotEnabled === true && localLedger(state)
    ? pilotIdentity(settings.pilotModelKey == null ? settings.endpoint : resolveLocalPoolModel(settings.pilotModelKey, 'economy', settings)) : null
}

export function ownEconomyHistory(state) {
  const ledger = localLedger(state)
  const history = histories.get(ledger)
  return history && history.match === state.gameInstanceId ? history.rows : []
}

function changed() {
  if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('ownEconomyHistoryChanged'))
}

// Keep provenance off the DOM payload, queue, saves and network. Only
// activations that reach the normal addItem call can produce a receipt.
export function markPilotActivation(event, type, endpoint) {
  const model = pilotIdentity(endpoint)
  if (allowed.has(type) && model) activations.set(event, { type, model })
}

export function observePilotQueueResult(state, event, type, button, items) {
  const request = activations.get(event)
  if (!request) return
  activations.delete(event)
  const ledger = localLedger(state)
  const at = state.simulationTime
  const match = state.gameInstanceId
  if (!ledger || request.type !== type || !Number.isFinite(at) || at < 0) return
  // The pilot requires an empty lane before synchronous dispatch.
  const item = items[0]
  if (items.length > 1 || (item && (item.type !== type || item.button !== button || (item.owner && item.owner !== ledger.owner)))) return
  const model = request.model
  const row = { type, model, at, accepted: Boolean(item), completedAt: null }
  const rows = [row, ...ownEconomyHistory(state).slice(0, 19)]
  histories.set(ledger, { match, rows })
  if (item) pending.set(item, row)
  changed()
}

export function observePilotCompletion(state, item) {
  const row = pending.get(item)
  if (!row) return
  pending.delete(item)
  const at = state.simulationTime
  if (row.type !== item.type || !Number.isFinite(at) || at < row.at || !ownEconomyHistory(state).includes(row)) return
  row.completedAt = at
  changed()
}

// Bounded typed adapter contract between AIA and a local text model.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// Contract (v1):
// - An adapter exposes `id`, `describe()` and `request(turn, { signal })`.
// - `request` sends one bounded AiaModelRequest and resolves with raw model
//   text. Every response — from the built-in local adapter or from a
//   concurrently-developed gateway transport registered via
//   `registerAiaGatewayTransport` — passes through the same finite-catalog
//   validation in `requestAiaModelTurn`. Model free text never reaches the
//   UI or executes anything.
// - No endpoint secrets are hardcoded. The built-in adapter reads the
//   existing memory-only gateway authorization and dedicated AIA model key.
//   Legacy model configuration is never modified.
// - No cloud fallback, no new arbitrary proxy, no CORS relaxation: requests
//   go only to the fixed private CFB gateway through existing bounded routes.

import { getAiaSettings } from './aiaSettings.js'
import { hasGatewaySessionKey, requestGatewayEconomy, requestGatewayCommentary } from '../ai/localModelEndpoint.js'
import { sanitizeAiaModelTurn } from './aiaCatalog.js'
import { resolveLocalPoolModel } from '../ai/jevSettings.js'

export const AIA_ADAPTER_CONTRACT_VERSION = 1
export const AIA_REQUEST_TIMEOUT_MS = 30000

export const AIA_ADAPTER_ERROR = Object.freeze({
  UNAVAILABLE: 'unavailable',
  TRANSPORT: 'transport',
  INVALID_RESPONSE: 'invalid-response',
  TIMEOUT: 'timeout',
  ABORTED: 'aborted'
})

export class AiaAdapterError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AiaAdapterError'
    this.code = code
  }
}

const GATEWAY_BASE = 'http://127.0.0.1:8027'
export const AIA_GATEWAY_MODELS = Object.freeze([
  { key: 'cfb-gateway:qwen', model: 'qwen', label: 'Qwen · ordinary review' },
  { key: 'cfb-gateway:jev', model: 'jev', label: 'JEV · typed ordinary review' },
  { key: 'cfb-gateway:pups', model: 'pups', label: 'Pack-of-Pups · factual narrator' }
])
const reviewChoices = Object.freeze(['review power supply', 'review ore income', 'review service fleet', 'no change'])

// Exact numeric projection; no owner identities, queue details, IDs or arbitrary
// prompt fields reach the gateway. Its own validator independently rechecks it.
function gatewaySummary(context) {
  const count = (value) => Number.isFinite(value) ? Math.max(0, Math.min(1e9, Math.round(value))) : 0
  return {
    credits: count(context?.money),
    generatedPower: count(context?.power?.production),
    consumedPower: count(context?.power?.consumption),
    buildings: Object.fromEntries(['powerPlant', 'oreRefinery', 'hospital', 'gasStation', 'vehicleWorkshop', 'fireDepartment']
      .map(type => [type, count(context?.buildings?.[type])])),
    serviceUnits: Object.fromEntries(['harvester', 'ambulance', 'tankerTruck'].map(type => [type, count(context?.units?.[type])]))
  }
}
function composeGatewayTurn(context, choice) {
  if (choice === 'review power supply') return { topics: ['power'], actions: ['queue-power-plant'], emphasis: 'neutral' }
  if (choice === 'review ore income') return { topics: ['economy'], actions: ['queue-ore-refinery'], emphasis: 'neutral' }
  if (choice === 'review service fleet') return { topics: ['services'], actions: [
    ...(context?.service?.damagedVehicles > 0 && context?.buildings?.vehicleWorkshop > 0 ? ['request-repair'] : []),
    ...(context?.service?.lowFuelVehicles > 0 && context?.buildings?.gasStation > 0 ? ['request-refuel'] : [])
  ], emphasis: 'neutral' }
  if (choice === 'no change') return { topics: ['economy'], actions: [], emphasis: 'neutral' }
  return null
}

export function resolveAiaModelConfig(settings = getAiaSettings()) {
  const key = typeof settings?.modelKey === 'string' ? settings.modelKey.trim() : ''
  const selected = settings?.modelFromPool === true ? resolveLocalPoolModel(key, 'aia') : null
  const entry = settings?.modelFromPool === true
    ? AIA_GATEWAY_MODELS.find(item => selected?.provider === 'cfb-gateway' && item.model === selected.model)
    : AIA_GATEWAY_MODELS.find(item => item.key === key)
  if (!entry || !hasGatewaySessionKey()) return { available: false,
    reason: !key ? 'no-model-key' : !entry ? 'model-not-in-pool' : 'gateway-key-missing',
    provider: null, model: null, label: null }
  return { available: true, reason: null, provider: 'cfb-gateway', model: entry.model, label: selected?.label || entry.label, baseUrl: GATEWAY_BASE }
}

export function createAiaLocalModelAdapter() {
  return {
    id: 'aia-private-gateway',
    describe() { return resolveAiaModelConfig() },
    async request(turn, { signal, onUsage } = {}) {
      const config = resolveAiaModelConfig()
      if (!config.available) throw new AiaAdapterError(AIA_ADAPTER_ERROR.UNAVAILABLE, 'AIA gateway not configured.')
      const endpoint = { provider: config.provider, baseUrl: config.baseUrl, model: config.model }
      const context = turn.context
      const summary = gatewaySummary(context)
      try {
        let result
        if (config.model === 'pups') {
          const reply = await requestGatewayCommentary(endpoint, summary, signal, onUsage)
          const topic = ({ credits: 'economy', power: 'power', services: 'services' })[reply?.topic]
          result = topic ? { topics: [topic], actions: [], emphasis: 'neutral' } :
            reply?.topic === 'skip' ? { topics: [], actions: [], emphasis: 'neutral', skip: true } : null
        } else {
          const choice = await requestGatewayEconomy(endpoint, config.model, summary, reviewChoices, signal, onUsage)
          result = composeGatewayTurn(context, choice)
        }
        if (!result) throw new AiaAdapterError(AIA_ADAPTER_ERROR.INVALID_RESPONSE, 'Invalid finite gateway choice.')
        return JSON.stringify(result)
      } catch (error) {
        if (error instanceof AiaAdapterError) throw error
        throw new AiaAdapterError(signal?.aborted ? AIA_ADAPTER_ERROR.ABORTED : AIA_ADAPTER_ERROR.TRANSPORT, 'Private AIA model unavailable.')
      }
    }
  }
}

// --- Gateway extension point -------------------------------------------------
// The concurrently-developed session-authenticated CFB gateway can register a
// transport here at integration time (see specs/aia-player-assistant.md
// "Rebase integration"). Registered transports must implement the same
// contract: { id, describe(), request(turn, { signal }) -> Promise<string> }.
// Their responses pass through the identical finite-catalog validation below.
let gatewayTransport = null

export function registerAiaGatewayTransport(transport) {
  if (transport && typeof transport.request === 'function' && typeof transport.describe === 'function') {
    gatewayTransport = transport
    return true
  }
  gatewayTransport = null
  return false
}

export function getAiaGatewayTransport() {
  return gatewayTransport
}

/** The adapter AIA currently uses: gateway transport when registered, else local. */
export function resolveAiaAdapter() {
  return gatewayTransport || createAiaLocalModelAdapter()
}

function extractJsonBlock(text) {
  if (typeof text !== 'string') return null
  const trimmed = text.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    // Tolerate a single fenced/labeled JSON object, nothing else.
  }
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(trimmed.slice(start, end + 1))
  } catch {
    return null
  }
}

/**
 * Send one bounded turn through the given adapter and validate the reply
 * against the finite catalog. Always resolves with a sanitized turn or
 * throws an AiaAdapterError with a bounded code.
 */
export async function requestAiaModelTurn(adapter, turn, { signal, onUsage } = {}) {
  if (!adapter || typeof adapter.request !== 'function') {
    throw new AiaAdapterError(AIA_ADAPTER_ERROR.UNAVAILABLE, 'No AIA adapter available')
  }
  const boundedTurn = {
    contractVersion: AIA_ADAPTER_CONTRACT_VERSION,
    context: turn?.context || null
  }
  const text = await adapter.request(boundedTurn, { signal, ...(onUsage ? { onUsage } : {}) })
  const parsed = extractJsonBlock(text)
  if (!parsed || typeof parsed !== 'object') {
    throw new AiaAdapterError(AIA_ADAPTER_ERROR.INVALID_RESPONSE, 'AIA model returned no valid JSON turn')
  }
  const sanitized = sanitizeAiaModelTurn(parsed)
  if (sanitized && parsed.skip === true) sanitized.skip = true
  if (!sanitized) {
    throw new AiaAdapterError(AIA_ADAPTER_ERROR.INVALID_RESPONSE, 'AIA model turn failed validation')
  }
  return sanitized
}

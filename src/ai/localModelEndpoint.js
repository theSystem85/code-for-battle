import { readRememberedGatewayKey, writeRememberedGatewayKey } from './gatewayKeyStorage.js'
// The local model transport is intentionally independent of the party AI pool.
// Explicit private endpoints only; no secrets, redirects, cookies or cloud fallback.
export const LOCAL_MODEL_PROTOCOLS = Object.freeze(['ollama', 'openai-compatible', 'jev-decision', 'cfb-gateway'])

const GATEWAY_BASE = 'http://127.0.0.1:8027'
const GUARDED_JEV_MODEL = 'JEV-35B mlx 4bit mixed'
const PUPS_NARRATOR_ID = 'LoyalAI/Pack-of-Pups-PTQ1_S'
let gatewaySessionKey = ''
let gatewaySessionRevision = 0
let rememberGatewayKey = false
let persistenceRevision = 0
let persistenceQueue = Promise.resolve(true)
let initializationPromise = null
let gatewayKeyStorageFailed = false
let gatewayKeyStored = false

function notifyPersistence() {
  if (typeof document !== 'undefined') document.dispatchEvent(new Event('cfbGatewayPersistenceChanged'))
}

function queueKeyPersistence() {
  const value = rememberGatewayKey ? gatewaySessionKey : ''
  const revision = ++persistenceRevision
  persistenceQueue = persistenceQueue.then(async() => {
    try {
      await writeRememberedGatewayKey(value)
      gatewayKeyStored = Boolean(value)
      if (revision === persistenceRevision) { gatewayKeyStorageFailed = false; notifyPersistence() }
      return true
    } catch {
      if (revision === persistenceRevision) { gatewayKeyStorageFailed = true; notifyPersistence() }
      return false
    }
  })
  return persistenceQueue
}

/** Startup hydration is separate from game saves and never issues network requests. */
export function initializeGatewayKeyStorage() {
  if (typeof window !== 'undefined' && window.top !== window) return Promise.resolve()
  if (!initializationPromise) {
    const revision = persistenceRevision
    const session = gatewaySessionRevision
    initializationPromise = readRememberedGatewayKey().then(value => {
      if (revision !== persistenceRevision || session !== gatewaySessionRevision || !value) return
      rememberGatewayKey = true
      gatewayKeyStored = true
      gatewaySessionKey = value
      gatewaySessionRevision++
      notifyPersistence()
    }).catch(() => { /* Unavailable storage leaves memory-only default. */ })
  }
  return initializationPromise
}

export function getGatewayKeyPersistence() { return { remember: rememberGatewayKey, failed: gatewayKeyStorageFailed } }
export function setGatewayKeyPersistence(enabled, { forceClear = false } = {}) {
  const previouslyRemembered = rememberGatewayKey
  rememberGatewayKey = enabled === true
  notifyPersistence()
  if (!rememberGatewayKey && !previouslyRemembered && !gatewayKeyStored && !gatewayKeyStorageFailed && !forceClear) return Promise.resolve(true)
  return queueKeyPersistence()
}
export function setGatewaySessionKey(value, { persist = true } = {}) {
  const next = typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : ''
  const changed = next !== gatewaySessionKey
  if (changed) gatewaySessionRevision++
  gatewaySessionKey = next
  if (changed && persist && rememberGatewayKey) void queueKeyPersistence()
  return Boolean(gatewaySessionKey)
}
export function hasGatewaySessionKey() { return Boolean(gatewaySessionKey) }
export function getGatewaySessionRevision() { return gatewaySessionRevision }

// Browser-owned permission, read-only. Browsers that don't implement this
// Permissions API descriptor must not be reported as denied or granted.
export async function getGatewayNetworkPermission() {
  const permissions = globalThis.navigator?.permissions
  if (typeof permissions?.query !== 'function') return 'unsupported'
  // Newer browsers distinguish loopback from a private LAN. Legacy browsers
  // may only implement the broader descriptor. A known denial is final.
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      const result = await permissions.query({ name })
      if (['granted', 'denied', 'prompt'].includes(result?.state)) return result.state
    } catch { /* Unsupported descriptor; no request or alternate endpoint. */ }
  }
  return 'unsupported'
}


function isPrivateHost(host) {
  if (host === 'localhost' || host === '[::1]') return true
  const parts = host.split('.').map(Number)
  if (parts.length !== 4 || !parts.every(part => Number.isInteger(part) && part >= 0 && part <= 255)) return false
  return parts[0] === 127 || parts[0] === 10 ||
    (parts[0] === 192 && parts[1] === 168) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
}

export function normalizeLocalEndpoint(provider, baseUrl) {
  if (!LOCAL_MODEL_PROTOCOLS.includes(provider) || typeof baseUrl !== 'string' || baseUrl.length > 300) return null
  try {
    const url = new URL(baseUrl.trim())
    if (provider === 'cfb-gateway') {
      return (url.href === GATEWAY_BASE + '/' || url.href === GATEWAY_BASE + '/v1' || url.href === GATEWAY_BASE + '/v1/')
        ? { provider, baseUrl: GATEWAY_BASE } : null
    }
    if (!['http:', 'https:'].includes(url.protocol) || !isPrivateHost(url.hostname) ||
      url.username || url.password || url.search || url.hash) return null
    const pathname = url.pathname.replace(/\/+$/, '')
    if (provider === 'ollama' && pathname !== '') return null
    if (provider !== 'ollama' && !['', '/v1'].includes(pathname)) return null
    return { provider, baseUrl: url.origin + (provider !== 'ollama' ? '/v1' : '') }
  } catch { return null }
}

export function isLocalModelId(model) {
  return typeof model === 'string' && model.length > 0 && model.length <= 256 && model === model.trim() && [...model].every(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127)
}

async function requestJson(endpoint, suffix, options = {}, signal) {
  const validated = normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)
  if (!validated) throw new Error('Enter a private loopback or LAN/VPN address and correct API format.')
  if (validated.provider === 'cfb-gateway' && !gatewaySessionKey) throw new Error('Enter the owner-supplied gateway session key first.')
  const controller = new AbortController()
  const cancel = () => controller.abort()
  if (signal?.aborted) cancel()
  signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, 15000)
  const authRevision = gatewaySessionRevision
  try {
    // The guarded installed JEV wrapper exposes /health at the origin, not under /v1.
    const requestUrl = validated.provider === 'jev-decision' && suffix === '/health'
      ? new URL(validated.baseUrl).origin + '/health' : validated.baseUrl + suffix
    const response = await fetch(requestUrl, {
      ...options,
      headers: {
        ...(options.headers || {}),
        ...(validated.provider === 'cfb-gateway' ? { Authorization: `Bearer ${gatewaySessionKey}` } : {})
      },
      // Declare the address space for the exact, fixed, normalized CFB
      // gateway only. Unsupported browsers ignore the dictionary member.
      // This is a browser permission hint, not a way around permission/CORS.
      ...(validated.provider === 'cfb-gateway' ? { targetAddressSpace: 'loopback' } : {}),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal
    })
    if (validated.provider === 'cfb-gateway' && authRevision !== gatewaySessionRevision) throw new Error('Gateway session changed.')
    if (!response.ok) {
      const error = new Error(`Endpoint returned HTTP ${response.status}.`)
      error.status = response.status
      throw error
    }
    // Do not surface arbitrary response bodies; expose only bounded expected data.
    const text = await response.text()
    if (validated.provider === 'cfb-gateway' && authRevision !== gatewaySessionRevision) throw new Error('Gateway session changed.')
    if (text.length > 500000) throw new Error('Endpoint response exceeded size limit.')
    try { return JSON.parse(text) } catch { throw new Error('Endpoint did not return valid JSON.') }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

export async function discoverLocalModels(endpoint, signal) {
  const validated = normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)
  if (!validated) throw new Error('Enter a private loopback or LAN/VPN address and correct API format.')
  if (validated.provider === 'cfb-gateway') {
    const models = await discoverGatewayModels(validated, signal)
    return models.filter(model => model.available).map(model => model.key)
  }
  if (validated.provider === 'jev-decision') {
    try {
      await requestJson(validated, '/decide/info', {}, signal)
      // Standard typed protocol metadata is not a model-list endpoint.
      return []
    } catch (error) {
      if (error.status !== 404) throw error
      // Only an actual HTTP 404 licenses trying the guarded wrapper's documented
      // local health route. CORS, network failures and auth denial do not.
      const health = await requestJson(validated, '/health', {}, signal)
      if (health?.model !== GUARDED_JEV_MODEL || !Number.isFinite(health.peak_memory_gb) ||
          health.peak_memory_gb < 0 || !Number.isFinite(health.idle_exit_min) || health.idle_exit_min <= 0) {
        throw new Error('Unrecognized guarded JEV health response.')
      }
      return [GUARDED_JEV_MODEL]
    }
  }
  const native = validated.provider === 'ollama'
  const response = await requestJson(validated, native ? '/api/tags' : '/models', {}, signal)
  const records = native ? response?.models : response?.data
  if (!Array.isArray(records)) throw new Error('Endpoint did not return a model list for this protocol.')
  return [...new Set(records.map(entry => native ? entry?.name ?? entry?.model : entry?.id).filter(isLocalModelId))].sort().slice(0, 1000)
}

/** Read-only availability check. Never triggers inference or loads a model. */
export async function checkLocalModelReachability(endpoint, model, signal, capability = 'economy') {
  const validated = normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)
  if (!validated || !isLocalModelId(model)) throw new Error('Invalid local endpoint or model.')
  if (validated.provider === 'cfb-gateway') {
    const models = await discoverGatewayModels(validated, signal)
    const selected = models.find(entry => entry.key === model && entry.capabilities.includes(capability))
    return selected?.available ? 'available' : selected ? 'offline' : 'unlisted'
  }
  const models = await discoverLocalModels(validated, signal)
  if (models.includes(model)) return 'available'
  return validated.provider === 'jev-decision' && models.length === 0 ? 'identity-unverified' : 'unlisted'
}

export async function requestLocalText(endpoint, { model, system, messages, maxTokens = 96, temperature = 0, signal, onUsage } = {}) {
  const validated = normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)
  if (!validated || ['jev-decision', 'cfb-gateway'].includes(validated.provider) || !isLocalModelId(model)) throw new Error('Invalid local endpoint or model.')
  const native = validated.provider === 'ollama'
  const maxOutput = Math.max(1, Math.min(512, Math.floor(maxTokens) || 96))
  const body = {
    model,
    messages: [...(system ? [{ role: 'system', content: system }] : []), ...(messages || [])],
    stream: false,
    ...(native ? { options: { temperature, num_predict: maxOutput } } : { temperature, max_tokens: maxOutput })
  }
  const payload = await requestJson(validated, native ? '/api/chat' : '/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  }, signal)
  onUsage?.(native ? payload : payload?.usage)
  const text = native ? payload?.message?.content : payload?.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim() || text.length > 4096) throw new Error('Model returned no usable text.')
  return text.trim()
}

export async function requestLocalDecision(endpoint, { state, question, options, signal, onUsage }) {
  const validated = normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)
  if (validated?.provider !== 'jev-decision' || !Array.isArray(options) || !options.length || options.length > 8) throw new Error('Invalid decision protocol request.')
  const payload = await requestJson(validated, '/decide', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'choice', state: typeof state === 'string' ? state : JSON.stringify(state), question, options })
  }, signal)
  onUsage?.(payload?.usage ?? payload)
  // Accept only an exact choice from the caller's finite trusted set.
  const probabilities = payload?.probabilities
  if (!Array.isArray(payload?.options) || payload.options.length !== options.length ||
      !options.every((option, i) => payload.options[i] === option) ||
      !Array.isArray(probabilities) || probabilities.length !== options.length ||
      !probabilities.every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
      Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) > .02) return null
  return options.includes(payload.choice) && Number.isInteger(payload.choice_index) && options[payload.choice_index] === payload.choice
    ? payload.choice : null
}

export async function discoverGatewayModels(endpoint, signal) {
  if (normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)?.provider !== 'cfb-gateway') throw new Error('Invalid gateway.')
  const payload = await requestJson(endpoint, '/health', {}, signal)
  if (payload?.status !== 'ok' || typeof payload.models !== 'object') throw new Error('Gateway health response invalid.')
  const models = ['qwen', 'jev'].map(key => {
    const model = payload.models[key]
    return { key, id: isLocalModelId(model?.id) ? model.id : key, available: model?.available === true,
      capabilities: key === 'qwen' ? ['economy', 'commentary'] : ['economy'] }
  })
  // Older gateway releases do not advertise Pack. Never present it as
  // available merely because the model is installed or a user typed the alias.
  const pups = payload.models.pups
  models.push({ key: 'pups', id: PUPS_NARRATOR_ID,
    available: pups?.id === PUPS_NARRATOR_ID && pups.available === true &&
      Array.isArray(pups.capabilities) && pups.capabilities.includes('commentary'),
    capabilities: ['commentary'] })
  return models
}

export function toGatewayState(summary) {
  const ordinaryNumber = (value, count = false) => {
    if (!Number.isFinite(value) || value < 0 || (count && !Number.isInteger(value))) throw new Error('Invalid ordinary economy aggregate.')
    return value
  }
  // Defense in depth: no arbitrary caller properties or nested fields go out.
  const buildings = Object.fromEntries(['powerPlant', 'oreRefinery', 'hospital', 'gasStation', 'vehicleWorkshop', 'fireDepartment']
    .map(type => [type, ordinaryNumber(summary?.buildings?.[type], true)]))
  return {
    credits: ordinaryNumber(summary?.credits), generatedPower: ordinaryNumber(summary?.generatedPower),
    consumedPower: ordinaryNumber(summary?.consumedPower), buildings,
    units: { harvesters: ordinaryNumber(summary?.serviceUnits?.harvester, true), ambulances: ordinaryNumber(summary?.serviceUnits?.ambulance, true),
      tankers: ordinaryNumber(summary?.serviceUnits?.tankerTruck, true) }
  }
}

export async function requestGatewayEconomy(endpoint, model, summary, options, signal, onUsage) {
  if (normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)?.provider !== 'cfb-gateway' || !['qwen', 'jev'].includes(model)) throw new Error('Invalid gateway economy selection.')
  const labels = ['review power supply', 'review ore income', 'review service fleet', 'no change']
  if (!Array.isArray(options) || options.length < 2 || options.length > 4 || !options.includes('no change') ||
      options.some(option => !labels.includes(option)) || new Set(options).size !== options.length) throw new Error('Invalid ordinary choice options.')
  const response = await requestJson(endpoint, '/v1/cfb/economy', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, state: toGatewayState(summary), options })
  }, signal)
  onUsage?.(response?.usage)
  return options.includes(response?.choice) ? response.choice : null
}

export async function requestGatewayCommentary(endpoint, summary, signal, onUsage) {
  if (normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)?.provider !== 'cfb-gateway' || !['qwen', 'pups'].includes(endpoint.model)) throw new Error('Choose a supported gateway commentary model.')
  const response = await requestJson(endpoint, '/v1/cfb/commentary', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: endpoint.model, state: toGatewayState(summary) })
  }, signal)
  onUsage?.(response?.usage)
  if (endpoint.model === 'pups' && response?.model !== PUPS_NARRATOR_ID) {
    throw new Error('Pack-of-Pups narrator identity was not confirmed.')
  }
  return response
}

const syntheticEconomy = Object.freeze({ credits: 500, generatedPower: 100, consumedPower: 150,
  buildings: { powerPlant: 1, oreRefinery: 1, hospital: 0, gasStation: 0, vehicleWorkshop: 0, fireDepartment: 0 },
  serviceUnits: { harvester: 1, ambulance: 0, tankerTruck: 0 } })

export async function testLocalModel(endpoint, model, signal, capability = 'economy') {
  if (endpoint.provider === 'cfb-gateway') {
    if (capability === 'commentary') {
      if (!['qwen', 'pups'].includes(model)) return false
      const models = await discoverGatewayModels(endpoint, signal)
      if (!models.some(entry => entry.key === model && entry.available && entry.capabilities.includes('commentary'))) {
        throw new Error('Selected commentary model is offline or unqualified.')
      }
      const result = await requestGatewayCommentary({ ...endpoint, model }, syntheticEconomy, signal)
      return ['credits', 'power', 'services', 'skip'].includes(result?.topic)
    }
    if (!['qwen', 'jev'].includes(model)) return false
    return Boolean(await requestGatewayEconomy(endpoint, model, syntheticEconomy, ['review power supply', 'no change'], signal))
  }
  if (endpoint.provider === 'jev-decision') {
    const reply = await requestLocalDecision(endpoint, {
      state: { generatedPower: 100, consumedPower: 150 },
      question: 'Does consumption exceed generation?',
      options: ['yes', 'no'], signal
    })
    return reply === 'yes'
  }
  const reply = await requestLocalText(endpoint, { model, messages: [{ role: 'user', content: 'Reply with the single word READY.' }], maxTokens: 256, signal })
  return /^READY[.!]?$/i.test(reply)
}

import { captureModelUsage } from '../ai/modelUsageStatistics.js'
// AIA controller: gating, bounded polling, stale-response invalidation and
// overlay/TTS orchestration for the player assistant.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// Hard guarantees implemented here:
// - Default disabled: with `enabled: false` nothing renders and no model
//   data is ever sent.
// - No model request while locked (no completed/living/connected/powered own
//   AI Center), paused, hidden, in replay, spectator, map editor, unsupported
//   multiplayer, remote-client, offline or when no local model is configured.
// - Bounded cadence: unlock evaluation and polling run on simulation-time
//   intervals (they pause with the simulation), plus a requests-per-minute
//   rate limit and a single in-flight request.
// - Stale responses are invalidated by an epoch counter: disabling AIA,
//   losing the unlock, pausing or hiding the page discards in-flight results.
// - The model only ever receives the sanitized aggregate context; displayed
//   commentary is composed locally from verified facts.

import { getGatewaySessionRevision } from '../ai/localModelEndpoint.js'
import { getAiaSettings } from './aiaSettings.js'
import { evaluateAiaUnlock, describeAiaLockReason, AIA_LOCK_REASON } from './aiaUnlock.js'
import { resolveAiaSessionBlock, AIA_SESSION_BLOCK } from './aiaSession.js'
import { buildAiaContext, diffAiaContexts } from './aiaContext.js'
import { composeAiaCommentary } from './aiaComposer.js'
import { resolveAiaAdapter, requestAiaModelTurn, AiaAdapterError, AIA_ADAPTER_ERROR } from './aiaAdapter.js'
import { renderAiaOverlay, hideAiaOverlay, dismissAiaEconomyDraft } from './aiaOverlay.js'
import { speakAiaCommentary, resetAiaSpeechState, stopAiaSpeech } from './aiaSpeech.js'
import { productionQueue as fallbackProductionQueue } from '../productionQueue.js'
import { gameState as currentGameState } from '../gameState.js'

const UNLOCK_EVAL_INTERVAL_MS = 500
const RATE_LIMIT_WINDOW_MS = 60000
const MAX_HISTORY_ENTRIES = 20

const runtime = {
  initialized: false,
  lastGameStarted: null,
  mapSeed: undefined,
  matchId: undefined,
  lastUnits: [],
  lastState: null,
  lastUnlockEvalAt: -Infinity,
  unlock: { unlocked: false, reason: AIA_LOCK_REASON.NO_CENTER, centerCount: 0, powerNet: 0 },
  requestEpoch: 0,
  inFlight: null,
  lastRequestAt: -Infinity,
  requestTimestamps: [],
  history: [],
  lastContext: null,
  entryCounter: 0,
  errorNote: null,
  busy: false,
  renderKey: null,
  listenForManualRequests: false
}

/** Test helper: fully reset controller runtime state. */
export function resetAiaControllerState() {
  runtime.initialized = false
  runtime.lastGameStarted = null
  runtime.mapSeed = undefined
  runtime.matchId = undefined
  runtime.lastUnits = []
  runtime.lastState = null
  runtime.lastUnlockEvalAt = -Infinity
  runtime.unlock = { unlocked: false, reason: AIA_LOCK_REASON.NO_CENTER, centerCount: 0, powerNet: 0 }
  runtime.requestEpoch += 1
  runtime.inFlight = null
  runtime.lastRequestAt = -Infinity
  runtime.requestTimestamps = []
  runtime.history = []
  runtime.lastContext = null
  runtime.entryCounter = 0
  runtime.errorNote = null
  runtime.busy = false
  runtime.renderKey = null
  runtime.listenForManualRequests = false
  // A full controller reset also cancels any open AIA economy draft dialog.
  dismissAiaEconomyDraft()
  resetAiaSpeechState()
}

function invalidateInFlight() {
  runtime.requestEpoch += 1
  if (runtime.inFlight) {
    try {
      runtime.inFlight.controller.abort()
    } catch {
      // AbortController.abort never throws in supported environments.
    }
    runtime.inFlight = null
  }
  runtime.busy = false
  stopAiaSpeech()
}

function resolveProductionQueue(deps) {
  if (deps?.productionQueue !== undefined) return deps.productionQueue
  return fallbackProductionQueue || null
}

function attachManualRequestListener() {
  if (runtime.listenForManualRequests || typeof document === 'undefined') return
  runtime.listenForManualRequests = true
  document.addEventListener('aia-request-turn', () => {
    requestAiaTurnNow()
  })
  document.addEventListener('aiaSettingsChanged', () => {
    // The panel was closed, hidden or disabled: cancel an open draft dialog.
    dismissAiaEconomyDraft()
    invalidateInFlight()
    if (!getAiaSettings().enabled) hideAiaOverlay()
    else renderCurrentView()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      dismissAiaEconomyDraft()
      invalidateInFlight()
    }
  })
  window.addEventListener('pagehide', () => {
    dismissAiaEconomyDraft()
    invalidateInFlight()
  })
}

function withinRateLimit(now, settings) {
  runtime.requestTimestamps = runtime.requestTimestamps.filter(at => now - at < RATE_LIMIT_WINDOW_MS)
  return runtime.requestTimestamps.length < settings.maxRequestsPerMinute
}

function statusForBlock(block) {
  switch (block) {
    case AIA_SESSION_BLOCK.OFFLINE: return 'offline'
    case AIA_SESSION_BLOCK.PAUSED: return 'paused'
    case AIA_SESSION_BLOCK.HIDDEN: return 'hidden'
    default: return 'unavailable'
  }
}

function noteForBlock(block) {
  switch (block) {
    case AIA_SESSION_BLOCK.OFFLINE: return 'AIA is offline until the connection returns.'
    case AIA_SESSION_BLOCK.PAUSED: return 'AIA waits while the game is paused.'
    case AIA_SESSION_BLOCK.REPLAY: return 'AIA is unavailable during replays.'
    case AIA_SESSION_BLOCK.SPECTATOR: return 'AIA is unavailable for spectators.'
    case AIA_SESSION_BLOCK.EDITOR: return 'AIA is unavailable in the map editor.'
    case AIA_SESSION_BLOCK.MULTIPLAYER: return 'AIA only runs in local play right now.'
    case AIA_SESSION_BLOCK.REMOTE_CLIENT: return 'AIA only runs for the host session.'
    case AIA_SESSION_BLOCK.NOT_HOST: return 'AIA only runs for the host session.'
    default: return null
  }
}

function adapterUnavailableNote(describe) {
  if (!describe?.available) {
    if (describe?.reason === 'no-model-key') {
      return 'Choose a local model for AIA in Settings → AIA Player Assistant.'
    }
    if (describe?.reason === 'gateway-key-missing') return 'Enter the owner-supplied memory-only CFB gateway session key in local model settings.'
    if (describe?.reason === 'model-not-in-pool') {
      return 'The selected AIA model is no longer in the local model pool. Pick one in Settings.'
    }
    return 'No local model is configured for AIA yet.'
  }
  return null
}

function buildView(state, settings, block) {
  const unlock = runtime.unlock
  let status = 'ready'
  let lockReason = null

  if (block && block !== AIA_SESSION_BLOCK.OK) {
    if (block === AIA_SESSION_BLOCK.HIDDEN) {
      // Keep the previous visible state; simply skip rendering this tick.
      return { skipRender: true }
    }
    status = statusForBlock(block)
    lockReason = noteForBlock(block)
  } else if (!unlock.unlocked) {
    status = 'locked'
    lockReason = describeAiaLockReason(unlock.reason)
  } else {
    const describe = resolveAiaAdapter().describe()
    const note = adapterUnavailableNote(describe)
    if (note) {
      status = 'no-model'
      lockReason = note
    }
  }

  if (runtime.errorNote && status === 'ready') {
    lockReason = runtime.errorNote
  }

  const view = {
    visible: true,
    status,
    lockReason,
    history: runtime.history,
    busy: runtime.busy,
    minimized: settings.minimized === true,
    hidden: settings.hidden === true
  }
  return view
}

function renderKeyOf(view) {
  const latest = view.history.length > 0 ? view.history[view.history.length - 1].id : ''
  return [view.status, view.lockReason || '', view.busy, view.minimized, view.hidden, latest, view.history.length].join('|')
}

/**
 * Re-render the overlay from the latest known state. Used both per tick and
 * when an async model turn completes, so the UI never stays on a stale
 * busy/history view.
 */
function renderCurrentView() {
  const state = runtime.lastState
  if (!state || state.gameStarted !== true || state.gameOver) return
  const settings = getAiaSettings()
  if (!settings.enabled) return
  const block = resolveAiaSessionBlock(state)
  if (block === AIA_SESSION_BLOCK.HIDDEN) return
  const view = buildView(state, settings, block)
  const key = renderKeyOf(view)
  if (key !== runtime.renderKey) {
    runtime.renderKey = key
    renderAiaOverlay(view)
  }
}

function pushHistoryEntry(entry) {
  runtime.history.push(entry)
  if (runtime.history.length > MAX_HISTORY_ENTRIES) {
    runtime.history.splice(0, runtime.history.length - MAX_HISTORY_ENTRIES)
  }
}

function speakEntry(entry, settings) {
  speakAiaCommentary(entry.text, {
    entryId: entry.id,
    ttsEnabled: settings.ttsEnabled !== false
  })
}

function startRequest(state, now, deps, { manual = false } = {}) {
  const settings = getAiaSettings()
  if (settings.hidden) return false
  const context = buildAiaContext(state, { productionQueue: resolveProductionQueue(deps), units: deps?.units || runtime.lastUnits })
  const progress = diffAiaContexts(runtime.lastContext, context)
  const adapter = resolveAiaAdapter()
  const describe = adapter.describe()
  if (!describe.available) {
    runtime.errorNote = adapterUnavailableNote(describe)
    return false
  }

  if (!manual && runtime.lastRequestAt !== -Infinity && now - runtime.lastRequestAt < settings.pollIntervalSeconds * 1000) {
    return false
  }
  if (runtime.inFlight || !withinRateLimit(now, settings)) {
    return false
  }

  runtime.errorNote = null
  runtime.busy = true
  runtime.lastRequestAt = now
  runtime.requestTimestamps.push(now)
  const epoch = ++runtime.requestEpoch
  const controller = new AbortController()
  const match = state.gameInstanceId
  const modelKey = settings.modelKey
  const authRevision = getGatewaySessionRevision()
  const stillCurrent = () => epoch === runtime.requestEpoch && state.gameInstanceId === match &&
    getAiaSettings().enabled && !getAiaSettings().hidden && getAiaSettings().modelKey === modelKey &&
    getGatewaySessionRevision() === authRevision && resolveAiaSessionBlock(state) === AIA_SESSION_BLOCK.OK &&
    evaluateAiaUnlock(state).unlocked
  runtime.inFlight = { epoch, controller }

  const onUsage = captureModelUsage(state, state.humanPlayer)
  requestAiaModelTurn(adapter, { context }, { signal: controller.signal, onUsage })
    .then(turn => {
      onUsage(null)
      if (!stillCurrent()) return // stale: state changed mid-flight
      if (turn.skip) { runtime.lastContext = context; return }
      const composed = composeAiaCommentary(context, turn, progress)
      runtime.entryCounter += 1
      const entry = {
        id: `aia-entry-${runtime.entryCounter}`,
        text: composed.text,
        suggestions: composed.suggestions
      }
      pushHistoryEntry(entry)
      runtime.lastContext = context
      runtime.errorNote = null
      speakEntry(entry, getAiaSettings())
    })
    .catch(err => {
      onUsage(null)
      if (!stillCurrent()) return // stale/aborted: discard silently
      const code = err instanceof AiaAdapterError ? err.code : AIA_ADAPTER_ERROR.TRANSPORT
      if (code === AIA_ADAPTER_ERROR.UNAVAILABLE) {
        runtime.errorNote = 'No local model is configured for AIA.'
        return
      }
      // Keep the assistant useful without the model: compose the verified
      // local facts with deterministic suggestions.
      const composed = composeAiaCommentary(context, null, progress)
      const latest = runtime.history[runtime.history.length - 1]
      const text = `Model unavailable — local facts only. ${composed.text}`
      if (!latest || latest.text !== text) {
        runtime.entryCounter += 1
        pushHistoryEntry({ id: `aia-entry-${runtime.entryCounter}`, text, suggestions: composed.suggestions })
      }
      runtime.lastContext = context
      runtime.errorNote = code === AIA_ADAPTER_ERROR.TIMEOUT
        ? 'The local model did not answer in time.'
        : 'The local model could not be reached.'
    })
    .finally(() => {
      if (epoch === runtime.requestEpoch) {
        runtime.busy = false
        runtime.inFlight = null
        // Render after busy/in-flight clearing so the overlay never stays on
        // a stale busy view when the turn settles.
        renderCurrentView()
      }
    })
  return true
}

/** Paused frames do not run simulation ticks; update the panel without
 * initiating a model request when the game loop pauses/resumes. */
export function synchronizeAiaSessionView(state) {
  if (!getAiaSettings().enabled) return
  runtime.lastState = state
  if (resolveAiaSessionBlock(state)) invalidateInFlight()
  else runtime.unlock = evaluateAiaUnlock(state)
  renderCurrentView()
}

/**
 * Per-tick AIA update. Called from the authoritative simulation path only
 * (host block of updateGame). Cheap early-outs keep the disabled default
 * effectively free.
 *
 * @param {object} state game state
 * @param {number} now simulation time in ms
 * @param {object} [deps] injectable dependencies (tests)
 */
export function updateAiaAssistant(state, now, deps = {}) {
  const settings = getAiaSettings()

  // Match reset detection: a fresh (or ended) match clears AIA runtime state.
  const started = state?.gameStarted === true
  if (runtime.lastGameStarted !== started || (started && (state?.mapSeed !== runtime.mapSeed || state?.gameInstanceId !== runtime.matchId))) {
    if (runtime.lastGameStarted !== null || runtime.history.length > 0) {
      dismissAiaEconomyDraft()
      invalidateInFlight()
      runtime.history = []
      runtime.lastContext = null
      runtime.errorNote = null
      runtime.lastUnlockEvalAt = -Infinity
      runtime.unlock = { unlocked: false, reason: AIA_LOCK_REASON.NO_CENTER, centerCount: 0, powerNet: 0 }
    }
    runtime.lastGameStarted = started
    runtime.mapSeed = state?.mapSeed
    runtime.matchId = state?.gameInstanceId
    runtime.lastRequestAt = -Infinity
    runtime.requestTimestamps = []
  }

  if (!settings.enabled || !started || state?.gameOver) {
    dismissAiaEconomyDraft()
    invalidateInFlight()
    hideAiaOverlay()
    return
  }

  runtime.lastState = state
  runtime.lastUnits = deps.units || state.units || []
  attachManualRequestListener()

  const block = resolveAiaSessionBlock(state)

  // Bounded unlock evaluation on simulation time; it pauses with the game.
  if (now - runtime.lastUnlockEvalAt >= UNLOCK_EVAL_INTERVAL_MS) {
    runtime.lastUnlockEvalAt = now
    const previousUnlock = runtime.unlock
    const nextUnlock = evaluateAiaUnlock(state)
    const changed = nextUnlock.unlocked !== previousUnlock.unlocked ||
      nextUnlock.reason !== previousUnlock.reason ||
      nextUnlock.centerCount !== previousUnlock.centerCount
    runtime.unlock = nextUnlock
    if (changed) {
      // Losing the unlock cancels an open economy draft dialog; a lock-reason
      // change while already locked, or regaining the unlock, does not.
      if (previousUnlock.unlocked && !nextUnlock.unlocked) dismissAiaEconomyDraft()
      // Lock/unlock transitions invalidate any in-flight response.
      invalidateInFlight()
    }
  }

  // While the tab/page is hidden, skip rendering and all model work; the
  // unlock state above stays fresh for when the player returns.
  if (block) {
    // Pausing keeps the player-driven draft dialog alive (AIA only waits);
    // every other unsupported/hidden session cancels it.
    if (block !== AIA_SESSION_BLOCK.PAUSED) dismissAiaEconomyDraft()
    if (runtime.inFlight) invalidateInFlight()
    else stopAiaSpeech()
    if (block === AIA_SESSION_BLOCK.HIDDEN) return
  }

  if (settings.hidden) dismissAiaEconomyDraft()
  if (settings.hidden && runtime.inFlight) invalidateInFlight()
  if (!settings.hidden && runtime.unlock.unlocked && block === AIA_SESSION_BLOCK.OK && !runtime.inFlight) {
    // Unlocked in a fully supported, visible session: poll the bounded cadence.
    startRequest(state, now, deps)
  }

  renderCurrentView()
}

/**
 * Manual "Ask AIA now" trigger (overlay button). Honours the same gates and
 * the rate limit; only the polling interval is bypassed.
 */
export function requestAiaTurnNow(deps = {}) {
  const state = deps.state || currentGameState
  const settings = getAiaSettings()
  if (!settings.enabled || settings.hidden) return false
  const block = resolveAiaSessionBlock(state || {})
  if (block !== AIA_SESSION_BLOCK.OK) return false
  const now = deps.now !== undefined ? deps.now : (state?.simulationTime || 0)
  runtime.lastState = state
  // Force a fresh unlock evaluation so a just-built center works immediately.
  runtime.unlock = evaluateAiaUnlock(state)
  runtime.lastUnlockEvalAt = now
  if (!runtime.unlock.unlocked) return false
  return startRequest(state, now, deps, { manual: true })
}

// Client-only ordinary maintenance notice. This observer is deliberately not
// part of simulation updates, damage handling or remote state. The optional
// local voice layer (FEAT-beb962fd14f443d5bfc78eb710d7019d) reads the very
// same notice aloud and changes no simulation state.
import { showNotification } from './notifications.js'
import { focusCameraOnUnit } from './tutorialSystem/helpers.js'
import { addMapReplacedListener } from '../rendering/prepared/mapMutationNotifier.js'
import { speakOrdinaryStatusNotice } from '../audio/ordinaryStatusVoice.js'

// The ordinary unarmed service fleet, identical to the oil-trail rendering
// set in src/rendering/oilTrailRenderer.js.
const LABELS = Object.freeze({ harvester: 'Harvester', tankerTruck: 'Tanker Truck', ambulance: 'Ambulance', fireEngine: 'Fire Engine' })
const MESSAGE = 'I’m leaking oil!'
const FIRE_MESSAGE = 'I’m on fire!'
const SAMPLE_INTERVAL_MS = 750
const entityTokens = new WeakMap()

function validLocalScope(state) {
  const session = state?.multiplayerSession
  return state?.gameStarted === true && !state.gameOver && !state.localPlayerDefeated && !state.isSpectator &&
    !state.replayMode && !state.replay?.recordingActive && !state.mapEditMode &&
    typeof state.gameInstanceId === 'string' && state.gameInstanceId.length > 0 && /^player[1-4]$/.test(state.humanPlayer) &&
    (!session || (session.localRole === 'host' && session.status === 'idle' && session.isRemote !== true && !session.inviteToken))
}

function eligible(unit, owner) {
  return unit?.owner === owner && Object.hasOwn(LABELS, unit.type) && unit.health > 0 &&
    typeof unit.id === 'string' && unit.id.length > 0
}

export function createOrdinaryOilStatusTracker() {
  let scope = null
  let prior = new Map()
  function reset() { scope = null; prior = new Map() }
  function sample(state) {
    if (!validLocalScope(state)) { reset(); return [] }
    const sameScope = scope?.instance === state.gameInstanceId && scope?.owner === state.humanPlayer
    if (!sameScope) { prior.clear(); scope = { instance: state.gameInstanceId, owner: state.humanPlayer } }
    const next = new Map()
    const alerts = []
    for (const unit of state.units || []) {
      if (!eligible(unit, scope.owner)) continue
      const leaking = unit.oilLeakActive === true
      const burning = Number.isFinite(unit.oilBurningUntil) && unit.oilBurningUntil > (state.simulationTime || 0)
      const previous = prior.get(unit.id)
      // A new/loaded/replaced unit is a baseline, not a notification. Only an
      // observed transition on the same live owned entity triggers a notice.
      if (previous?.entity === unit && ((leaking && previous.leaking === false) || (burning && previous.burning === false))) {
        let token = entityTokens.get(unit)
        if (!token) { token = Object.freeze({}); entityTokens.set(unit, token) }
        const notice = { ...scope, id: unit.id, type: unit.type, label: LABELS[unit.type], token }
        if (leaking && previous.leaking === false) alerts.push(notice)
        if (burning && previous.burning === false) alerts.push({ ...notice, kind: 'fire' })
      }
      next.set(unit.id, { entity: unit, leaking, burning })
    }
    prior = next
    return alerts
  }
  return { sample, reset }
}

export function resolveOrdinaryOilNoticeUnit(state, notice) {
  if (!validLocalScope(state) || notice.instance !== state.gameInstanceId || notice.owner !== state.humanPlayer) return null
  return state.units?.find(unit => eligible(unit, notice.owner) && unit.id === notice.id && unit.type === notice.type && entityTokens.get(unit) === notice.token &&
    Number.isFinite(unit.x) && Number.isFinite(unit.y)) || null
}

let stopObserver = null
export function startOrdinaryOilStatusNotifications() {
  if (stopObserver) return stopObserver
  const tracker = createOrdinaryOilStatusTracker()
  const unsubscribe = addMapReplacedListener(tracker.reset)
  const interval = setInterval(() => {
    if (document.hidden) return
    for (const notice of tracker.sample(window.gameState)) {
      const message = notice.kind === 'fire' ? FIRE_MESSAGE : MESSAGE
      showNotification(message, 3000, {
        historyMessage: `${notice.label}: ${message}`,
        onActivate: () => {
          const unit = resolveOrdinaryOilNoticeUnit(window.gameState, notice)
          if (unit) focusCameraOnUnit(unit)
        }
      })
      // FEAT-beb962fd14f443d5bfc78eb710d7019d: the voice is an audible layer
      // of this exact text notice — same transition, same dedup, never a
      // second notification. It follows the player's existing voice toggle
      // and volume settings and stays silent in headless automation.
      speakOrdinaryStatusNotice(message)
    }
  }, SAMPLE_INTERVAL_MS)
  stopObserver = () => {
    clearInterval(interval)
    unsubscribe()
    tracker.reset()
    stopObserver = null
  }
  return stopObserver
}

// FEAT-e011701c0c9e413aa30ac08afd441cd1 (#1404) prerequisite.
//
// One narrowly gated, presentation-only feed: an ordinary civilian orbital
// payload reached its real authoritative production completion (the normal
// Buildings-queue completion transition for the abstract payload type).
//
// Contract:
// - Emitted once per live completed payload purchase, by authoritative
//   production or by a validated recipient-only guest snapshot transition
//   whose completed ordinal has not been observed on that connection.
// - Never emitted for saves, loads, baseline/rejoined snapshots, or replays;
//   consumers must treat it as a live event, never fabricate it.
// - No gameplay effect: no state mutation, no commands, no simulation input.
//   #1404's visual timeline may subscribe; this module renders nothing and
//   changes no animation.
// - Each event references the owner's existing own Rocket Launch Base at
//   completion time (id and footprint), or null when none exists anymore.
import { getSimulationTime } from './time.js'
import { getCivilianOrbitalPayloadInfo, isCivilianOrbitalPayloadType } from './civilianOrbitalPayloads.js'

const MAX_RECENT_COMPLETIONS = 16
const normalizeOwner = owner => owner === 'player' ? 'player1' : owner
const listeners = new Set()
let recentCompletions = []

/** The owner's first living, non-selling Rocket Launch Base, or null. */
export function findOwnCivilianLaunchBase(state, owner, completedOnly = false) {
  const normalized = normalizeOwner(owner)
  const base = (state?.buildings || []).find(building => building?.type === 'rocketLaunchBase' &&
    normalizeOwner(building.owner) === normalized && building.health > 0 && (!completedOnly || building.constructionFinished !== false) && !building.isBeingSold)
  if (!base) return null
  return Object.freeze({ id: base.id || null, x: base.x, y: base.y, width: base.width, height: base.height })
}

/**
 * Record one completed civilian payload purchase. Type-gated; other types are
 * ignored and return null. The caller must have already recorded the owned
 * count exactly once; this only freezes, bounds and publishes the event.
 */
export function recordCivilianOrbitalPayloadCompletionEvent({ type, owner, state, launchBase, presentationStart, cargo = [type] }) {
  if (!isCivilianOrbitalPayloadType(type)) return null
  const info = getCivilianOrbitalPayloadInfo(type)
  const event = Object.freeze({
    kind: 'civilian-orbital-payload-completed',
    type,
    category: info.category,
    cargo: Object.freeze([...cargo]),
    owner: normalizeOwner(owner),
    launchBase: launchBase === undefined ? findOwnCivilianLaunchBase(state, owner) : launchBase,
    simulationTime: Number.isFinite(presentationStart) ? presentationStart : getSimulationTime(state),
    gameTime: state?.gameTime,
    frameCount: state?.frameCount
  })
  recentCompletions = [...recentCompletions.slice(-(MAX_RECENT_COMPLETIONS - 1)), event]
  // Presentation failures must never interrupt the ordinary queue completion.
  for (const listener of [...listeners]) {
    try { listener(event) } catch { /* presentation is optional */ }
  }
  return event
}

/** Subscribe to live completion events. Returns an unsubscribe function. */
export function subscribeCivilianOrbitalPayloadCompletion(listener) {
  if (typeof listener !== 'function') throw new TypeError('Expected a completion listener')
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Bounded snapshot of the most recent live completions (newest last). */
export function getCivilianOrbitalRecentPayloadCompletions() {
  return [...recentCompletions]
}

/** Test/teardown helper: drop the bounded feed without touching gameplay state. */
export function resetCivilianOrbitalPayloadCompletionEvents() {
  recentCompletions = []
}

import { buildingData } from '../data/buildingData.js'

import { ORDINARY_CIVILIAN_BUILDING_TYPES, ORDINARY_BLUEPRINT_POLICY_VERSION as VERSION, isOrdinaryBlueprintReservation } from './ordinaryBlueprintPolicy.js'
export { ORDINARY_CIVILIAN_BUILDING_TYPES, isOrdinaryBlueprintReservation } from './ordinaryBlueprintPolicy.js'
export const ORDINARY_BLUEPRINT_BLOCK_TIMEOUT_MS = 10_000
const validOwner = owner => typeof owner === 'string' && /^player[1-4]$/.test(owner)
export const ownsOrdinaryBlueprintReservation = (blueprint, owner) => isOrdinaryBlueprintReservation(blueprint) && validOwner(owner) && blueprint.reservation.owner === owner

export function createOrdinaryBlueprintReservation(type, x, y, reservations, canPlace, owner = null) {
  if (!ORDINARY_CIVILIAN_BUILDING_TYPES.includes(type) || !Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x < 0 || y < 0 ||
    overlapsBlueprintFootprint(type, x, y, reservations) || !canPlace(x, y)) return null
  return { type, x, y, reservation: { version: VERSION, blockedSince: null, timedOut: false, ...(validOwner(owner) ? { owner } : {}) } }
}

// Only explicit ordinary reservations are included; other native plans retain
// their prior behavior. The caller excludes the exact plan being completed.
export function overlapsOrdinaryBlueprintReservation(type, x, y, blueprints = [], exclude = null) {
  return overlapsBlueprintFootprint(type, x, y, (Array.isArray(blueprints) ? blueprints : []).filter(isOrdinaryBlueprintReservation), exclude)
}

export function overlapsBlueprintFootprint(type, x, y, blueprints = [], exclude = null) {
  const footprint = buildingData[type]
  if (!footprint) return false
  return (Array.isArray(blueprints) ? blueprints : []).some(plan => {
    if (!plan || plan === exclude) return false
    const other = buildingData[plan.type]
    if (!other) return false
    return x < plan.x + other.width && x + footprint.width > plan.x && y < plan.y + other.height && y + footprint.height > plan.y
  })
}

// A blocked completed reservation is held, not consumed, cancelled or moved.
// Time is the existing paused/speed-scaled simulation clock, never wall time.
// Once timed out, even clearing the obstruction leaves it held until a caller
// explicitly chooses a retry or the existing explicit cancellation path.
export function evaluateOrdinaryBlueprintReservation(blueprint, canPlace, simulationTime) {
  if (!isOrdinaryBlueprintReservation(blueprint)) return { status: 'not_reserved' }
  const reservation = blueprint.reservation
  if (reservation.timedOut) return { status: 'blocked_timeout', blockedSince: reservation.blockedSince }
  if (canPlace) return { status: 'ready', blockedSince: null }
  const now = Number.isFinite(simulationTime) && simulationTime >= 0 ? simulationTime : 0
  const blockedSince = Number.isFinite(reservation.blockedSince) && reservation.blockedSince >= 0 ? Math.min(reservation.blockedSince, now) : now
  return { status: now - blockedSince >= ORDINARY_BLUEPRINT_BLOCK_TIMEOUT_MS ? 'blocked_timeout' : 'waiting', blockedSince }
}

export function updateOrdinaryBlueprintReservation(blueprint, canPlace, simulationTime) {
  const state = evaluateOrdinaryBlueprintReservation(blueprint, canPlace, simulationTime)
  if (state.status !== 'not_reserved') blueprint.reservation = { ...blueprint.reservation, version: VERSION, blockedSince: state.blockedSince, timedOut: state.status === 'blocked_timeout' }
  return state
}

export function retryOrdinaryBlueprintReservation(blueprint) {
  if (!isOrdinaryBlueprintReservation(blueprint) || !blueprint.reservation.timedOut) return false
  blueprint.reservation = { ...blueprint.reservation, version: VERSION, blockedSince: null, timedOut: false }
  return true
}

// Existing save/queue representations are unchanged for legacy plans. Do not
// preserve arbitrary added properties or expose serialized owner/entity IDs.
export function serializeOrdinaryBlueprint(blueprint) {
  if (!blueprint || typeof blueprint !== 'object') return null
  const result = { type: blueprint.type, x: Number.isFinite(blueprint.x) ? blueprint.x : 0, y: Number.isFinite(blueprint.y) ? blueprint.y : 0 }
  if (isOrdinaryBlueprintReservation(blueprint)) result.reservation = {
    version: VERSION,
    blockedSince: Number.isFinite(blueprint.reservation.blockedSince) && blueprint.reservation.blockedSince >= 0 ? blueprint.reservation.blockedSince : null,
    timedOut: blueprint.reservation.timedOut === true,
    ...(validOwner(blueprint.reservation.owner) ? { owner: blueprint.reservation.owner } : {})
  }
  return result
}

// Until an authoritative multiplayer acknowledgement contract exists, any
// connected/connecting session is outside the experimental local foundation.
export function isLocalOrdinaryBlueprintReservationMode(state) {
  const session = state?.multiplayerSession
  return !state?.replayMode && !state?.replay?.recordingActive && (!session || (session.isRemote !== true && session.status === 'idle')) &&
    !(state?.partyStates || []).some(party => party.partyId !== (state.humanPlayer === 'player' ? 'player1' : state.humanPlayer) && (party.owner !== 'AI' || !party.aiActive || party.inviteToken || party.shortCode))
}

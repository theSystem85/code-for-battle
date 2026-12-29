// Presentation-only observation of the existing validated recipient account.
// A completed count is a monotonic ordinal within its match/owner/category.
// No new transport, authority, saved state or operational orbital effects.
import { CIVILIAN_ORBITAL_PAYLOADS } from './civilianOrbitalPayloads.js'
import { findOwnCivilianLaunchBase, recordCivilianOrbitalPayloadCompletionEvent } from './civilianOrbitalCompletionEvents.js'
import { getSimulationTime } from './time.js'
import { ORBITAL_RETURN_SEQUENCE_MS } from './orbitalReturnTiming.js'
import { ordinaryOrbitalLaneSupported } from './orbitalOrderView.js'

const payloads = Object.entries(CIVILIAN_ORBITAL_PAYLOADS)
const observed = new WeakMap()
// A valid live lane cannot finish more than its 20 queued items between
// ordinary snapshots. Suppress pathological gaps instead of flooding visuals.
const MAX_LIVE_TRANSITION = 20

// Undefined means non-guest; null means a guest without a current connection.
export function guestOrbitalLaunchConnectionEpoch(state) {
  const session = state?.multiplayerSession
  if (session?.localRole !== 'client') return undefined
  return ordinaryOrbitalLaneSupported() && session.isRemote === true && session.status === 'connected' &&
    Number.isFinite(session.connectedAt) && session.connectedAt > 0 ? session.connectedAt : null
}

export function resetGuestOrbitalLaunchObservation(state) {
  if (state) observed.delete(state)
}

// Called only after a recipient-bound, authenticated host projection passes
// the existing account validator and is accepted by the guest adapter.
// Initial or rejoined snapshots are a baseline, never historical launches.
export function observeOwnGuestOrbitalCompletion(state, account, returnRemainingMs) {
  const epoch = guestOrbitalLaunchConnectionEpoch(state)
  if (epoch == null || !state.gameStarted || state.gameOver || state.replayMode || state.mapEditMode || state.isSpectator ||
    account?.scope !== 'orbitalPurchaseAuthorityV1' || account.owner !== state.humanPlayer ||
    !account.counts || payloads.some(([, info]) => !Number.isSafeInteger(account.counts[info.category]) || account.counts[info.category] < 0)) {
    resetGuestOrbitalLaunchObservation(state)
    return
  }
  const prior = observed.get(state)
  if (!prior || prior.epoch !== epoch || prior.instance !== state.gameInstanceId || prior.session !== state.currentSessionId ||
    prior.map !== state.mapGrid || prior.matchId !== account.matchId || prior.owner !== account.owner) {
    observed.set(state, { epoch, instance: state.gameInstanceId, session: state.currentSessionId,
      map: state.mapGrid, matchId: account.matchId, owner: account.owner, counts: account.counts })
    return
  }
  // State snapshots may arrive again or out of date. Never lower the visual
  // high-water marks or emit from a mixed/regressed count vector.
  let total = 0
  for (const [, info] of payloads) {
    const delta = account.counts[info.category] - prior.counts[info.category]
    if (!Number.isSafeInteger(delta) || delta < 0) return
    total += delta
  }
  if (total === 0) return
  const previousCounts = prior.counts
  prior.counts = account.counts // Advance before notifying any listener.
  if (total > MAX_LIVE_TRANSITION) return
  const launchBase = findOwnCivilianLaunchBase(state, account.owner, true)
  // No usable base in the current authoritative view means no visual. Consume
  // the ordinal regardless, so a rebuilt base never replays old purchases.
  if (!launchBase?.id) return
  // Catch up the decorative timeline to the host's confirmed remaining
  // wait, instead of extending it by the initial snapshot delivery delay.
  const presentationStart = Number.isFinite(returnRemainingMs)
    ? getSimulationTime(state) - (ORBITAL_RETURN_SEQUENCE_MS - returnRemainingMs) : undefined
  const cargo = []
  for (const [type, info] of payloads) {
    const count = account.counts[info.category] - previousCounts[info.category]
    for (let i = 0; i < count; i++) cargo.push(type)
  }
  // Old snapshots had individual completions, but a live return window is one
  // decorative cargo trip. Never invent extra launch visuals on delayed data.
  if (cargo.length <= 10) recordCivilianOrbitalPayloadCompletionEvent({ type: cargo[0], cargo, owner: account.owner, state, launchBase, presentationStart })
}

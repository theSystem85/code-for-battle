import { getCivilianOrbitalOwnedCounts, isCivilianOrbitalLocalScope } from './civilianOrbitalPayloads.js'
import { readDedicatedOrbitalView } from './orbitalOrderView.js'

const normalizeOwner = owner => owner === 'player' ? 'player1' : owner
const CIVILIAN_POWER_UNITS_PER_ARRAY = 100
const guestDisplaySnapshots = new WeakMap()

function hasConnectedReceiver(state, owner) {
  return (state?.buildings || []).some(building =>
    building?.type === 'civilianReceiverStation' && normalizeOwner(building.owner) === normalizeOwner(owner) &&
    building.health > 0 && !building.isBeingSold && building.constructionFinished !== false && !building.powerDisconnected)
}

/** A private, presentation-only status receipt, not a power-grid or building-state mutation. */
export function makeOwnerReceiverDisplaySnapshot(state, recipient, authenticatedParty) {
  const runtime = state?.orbitalPurchaseRuntime
  const account = runtime?.accounts?.[recipient]
  if (state?.multiplayerSession?.localRole !== 'host' || recipient !== authenticatedParty ||
      runtime?.scope !== 'orbitalPurchaseRuntimeV1' || runtime.npcOnly ||
      typeof runtime.matchId !== 'string' || runtime.matchId !== state.gameInstanceId ||
      !account || account.owner !== recipient || account.matchId !== runtime.matchId) return null
  return { owner: recipient, matchId: runtime.matchId, online: hasConnectedReceiver(state, recipient) }
}

export function readOwnerReceiverDisplaySnapshot(state, view = readDedicatedOrbitalView(state)) {
  if (!state || state.multiplayerSession?.localRole !== 'client' || !state.multiplayerSession.isRemote || !view) return null
  const stored = guestDisplaySnapshots.get(state)
  return stored?.instance === state.gameInstanceId && stored.owner === state.humanPlayer && stored.matchId === view.matchId ? stored : null
}

export function applyOwnerReceiverDisplaySnapshot(state, projection, authenticatedHost) {
  if (!state || authenticatedHost !== true || state.multiplayerSession?.localRole !== 'client' || !state.multiplayerSession.isRemote) return false
  const view = readDedicatedOrbitalView(state)
  if (!view || projection?.owner !== state.humanPlayer || projection.matchId !== view.matchId || typeof projection.online !== 'boolean') {
    guestDisplaySnapshots.delete(state)
    return false
  }
  const previous = readOwnerReceiverDisplaySnapshot(state, view)
  if (!previous || previous.online !== projection.online) {
    guestDisplaySnapshots.set(state, { instance: state.gameInstanceId, owner: projection.owner, matchId: projection.matchId, online: projection.online })
  }
  return true
}

/**
 * Standalone fictional utility capacity. Never writes the shared grid,
 * powerSupplyByOwner, production multipliers or other gameplay state.
 * Derived from persisted holdings and ordinary placed building state so no
 * second save ledger or duplicate per-receiver contribution is necessary.
 */
export function getCivilianReceiverCapacity(state) {
  const owned = getCivilianOrbitalOwnedCounts(state).solar
  const installed = Math.min(Number.MAX_SAFE_INTEGER, owned * CIVILIAN_POWER_UNITS_PER_ARRAY)
  const dedicated = readDedicatedOrbitalView(state)
  const supported = !state?.replayMode && !state?.mapEditMode && !state?.isSpectator &&
    (isCivilianOrbitalLocalScope(state) || Boolean(dedicated))
  const online = Boolean(state?.humanPlayer && supported &&
    (state.multiplayerSession?.localRole === 'client'
      ? readOwnerReceiverDisplaySnapshot(state, dedicated)?.online
      : hasConnectedReceiver(state, state.humanPlayer)))
  return { installed, available: online ? installed : 0, online }
}

export function describeCivilianReceiverCapacity(state) {
  const { available, installed, online } = getCivilianReceiverCapacity(state)
  return `Orbital: ${available}/${installed} units · ${online ? 'online' : 'offline'}`
}

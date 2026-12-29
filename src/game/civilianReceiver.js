import { getCivilianOrbitalOwnedCounts, isCivilianOrbitalLocalScope, restoreCivilianOrbitalHoldings } from './civilianOrbitalPayloads.js'
import { ordinaryOrbitalLaneSupported, readDedicatedOrbitalView } from './orbitalOrderView.js'
import { buildingData } from '../data/buildingData.js'
import { effectiveBuildingGridPower } from './buildingPowerDisconnect.js'

const normalizeOwner = owner => owner === 'player' ? 'player1' : owner
export const CIVILIAN_POWER_UNITS_PER_ARRAY = 100
const guestDisplaySnapshots = new WeakMap()

function hasConnectedReceiver(state, owner, buildings = state?.buildings || []) {
  return buildings.some(building =>
    building?.type === 'civilianReceiverStation' && normalizeOwner(building.owner) === normalizeOwner(owner) &&
    building.health > 0 && !building.isBeingSold && building.constructionFinished !== false && !building.powerDisconnected)
}

// FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405): one completed
// fictional solar payload contributes 100 game MW through any one operational
// same-owner ground receiver. Never use an in-progress order or a guest view
// as an authoritative source. No physical transmission or military coupling.
function completedSolarCount(state, owner) {
  owner = normalizeOwner(owner)
  if (!state || !/^player[1-4]$/.test(owner) || state.replayMode || state.mapEditMode || state.isSpectator ||
      state.multiplayerSession?.localRole === 'client' ||
      (state.multiplayerSession?.isRemote && state.multiplayerSession.localRole !== 'host')) return 0
  const runtime = state.orbitalPurchaseRuntime
  const account = runtime?.accounts?.[owner]
  if (ordinaryOrbitalLaneSupported() && runtime?.scope === 'orbitalPurchaseRuntimeV1' &&
      typeof runtime.matchId === 'string' && runtime.matchId.length > 0 && runtime.matchId === state.gameInstanceId && (!runtime.npcOnly || owner !== normalizeOwner(state.humanPlayer))) {
    return account?.scope === 'orbitalPurchaseAuthorityV1' && account.owner === owner && account.matchId === runtime.matchId &&
      Number.isSafeInteger(account.counts?.solar) && account.counts.solar >= 0 ? account.counts.solar : 0
  }
  if (runtime?.scope === 'orbitalPurchaseRuntimeV1' && !runtime.npcOnly) return 0
  const deferredHost = runtime?.npcOnly === true && runtime.matchId === state.gameInstanceId &&
    state.multiplayerSession?.localRole === 'host'
  if (owner !== normalizeOwner(state.humanPlayer) || (!isCivilianOrbitalLocalScope(state) && !deferredHost)) return 0
  const ledger = restoreCivilianOrbitalHoldings(state.civilianOrbitalHoldings)
  return ledger?.owner === owner ? ledger.solar : 0
}

export function getCivilianReceiverGridFeed(state, owner, buildings = state?.buildings || []) {
  if (!hasConnectedReceiver(state, owner, buildings)) return 0
  return Math.min(Number.MAX_SAFE_INTEGER, completedSolarCount(state, owner) * CIVILIAN_POWER_UNITS_PER_ARRAY)
}

// The private guest HUD receipt uses exactly the owner's ordinary generation
// and consumption. No foreign account, guest-derived generation, or extra
// simulation state is accepted through this presentation-only projection.
function ownerGridTotals(state, owner) {
  let production = getCivilianReceiverGridFeed(state, owner)
  let consumption = 0
  for (const factory of state.factories || []) {
    if (normalizeOwner(factory.owner) === owner && factory.health > 0 && !factory.powerDisconnected) production += buildingData.constructionYard.power
  }
  for (const building of state.buildings || []) {
    if (normalizeOwner(building.owner) !== owner) continue
    const power = effectiveBuildingGridPower(building)
    if (power > 0) production += power
    if (power < 0) consumption -= power
  }
  return { production, consumption }
}

/** A private, presentation-only status receipt, not a power-grid or building-state mutation. */
export function makeOwnerReceiverDisplaySnapshot(state, recipient, authenticatedParty) {
  const runtime = state?.orbitalPurchaseRuntime
  const account = runtime?.accounts?.[recipient]
  if (state?.multiplayerSession?.localRole !== 'host' || recipient !== authenticatedParty ||
      runtime?.scope !== 'orbitalPurchaseRuntimeV1' || runtime.npcOnly ||
      typeof runtime.matchId !== 'string' || runtime.matchId !== state.gameInstanceId ||
      !account || account.owner !== recipient || account.matchId !== runtime.matchId) return null
  return { owner: recipient, matchId: runtime.matchId, online: hasConnectedReceiver(state, recipient), grid: ownerGridTotals(state, recipient) }
}

export function readOwnerReceiverDisplaySnapshot(state, view = readDedicatedOrbitalView(state)) {
  if (!state || state.multiplayerSession?.localRole !== 'client' || !state.multiplayerSession.isRemote || !view) return null
  const stored = guestDisplaySnapshots.get(state)
  return stored?.instance === state.gameInstanceId && stored.owner === state.humanPlayer && stored.matchId === view.matchId ? stored : null
}

export function applyOwnerReceiverDisplaySnapshot(state, projection, authenticatedHost) {
  if (!state || authenticatedHost !== true || state.multiplayerSession?.localRole !== 'client' || !state.multiplayerSession.isRemote) return false
  const view = readDedicatedOrbitalView(state)
  if (!view || projection?.owner !== state.humanPlayer || projection.matchId !== view.matchId || typeof projection.online !== 'boolean' || (projection.grid != null && (!Number.isFinite(projection.grid.production) || projection.grid.production < 0 ||
      !Number.isFinite(projection.grid.consumption) || projection.grid.consumption < 0))) {
    guestDisplaySnapshots.delete(state)
    return false
  }
  const previous = readOwnerReceiverDisplaySnapshot(state, view)
  if (!previous || previous.online !== projection.online || previous.grid?.production !== projection.grid?.production ||
      previous.grid?.consumption !== projection.grid?.consumption) {
    guestDisplaySnapshots.set(state, { instance: state.gameInstanceId, owner: projection.owner, matchId: projection.matchId, online: projection.online,
      grid: projection.grid ? { production: projection.grid.production, consumption: projection.grid.consumption } : undefined })
  }
  return true
}

/**
 * Fictional utility capacity display. The authoritative grid independently
 * derives its feed from completed owner holdings and placed receiver state, so no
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
  return `Orbital: ${available}/${installed} MW · ${online ? 'online' : 'offline'}`
}

import { isOrbitalReturnPending } from './orbitalReturnTiming.js'

// The existing invitation/peer transport is verified. Resumable builds are
// conservatively excluded until their separate restore protocol is tested.
export function ordinaryOrbitalLaneSupported() {
  return import.meta.env?.VITE_CFB_RESUMABLE_MULTIPLAYER !== '1'
}

// Read-only view shared by the existing four orbital production card labels.
// Host reads only its own account, guest only its validated private snapshot.
export function readDedicatedOrbitalView(state) {
  if (!ordinaryOrbitalLaneSupported()) return null
  const owner = state?.humanPlayer
  if (typeof owner !== 'string' || !/^player[1-4]$/.test(owner)) return null
  const session = state.multiplayerSession
  if (session?.localRole === 'client') {
    const stored = state.remoteOrbitalPurchaseView
    return session.isRemote && stored && stored.instance === state.gameInstanceId && stored.view?.owner === owner ? stored.view : null
  }
  if (session?.isRemote && session.localRole !== 'host') return null
  const runtime = state.orbitalPurchaseRuntime
  const account = runtime?.accounts?.[owner]
  return runtime?.scope === 'orbitalPurchaseRuntimeV1' && !runtime.npcOnly && account?.owner === owner && account.matchId === runtime.matchId ? account : null
}

export function countDedicatedOrbitalOrders(view, type) {
  if (!view) return 0
  let count = view.active?.type === type ? 1 : 0
  for (const item of view.queue) if (item.type === type) count++
  return count
}

// Compare the values actually presented in the owning sidebar. Host-only
// duplicate-tick bookkeeping cannot invalidate a frozen/idle display.
export function sameOrbitalOrderDisplay(a, b) {
  if (a === b) return true
  if (!a || !b || a.owner !== b.owner || a.matchId !== b.matchId || a.lastSequence !== b.lastSequence ||
    a.lastOutcome !== b.lastOutcome || a.returnReadyAt !== b.returnReadyAt || a.returnBlocked !== b.returnBlocked || a.paused !== b.paused || a.queue.length !== b.queue.length ||
    a.counts.solar !== b.counts.solar || a.counts.compute !== b.counts.compute ||
    a.counts.observation !== b.counts.observation || a.counts.broadband !== b.counts.broadband) return false
  for (let index = 0; index < a.queue.length; index++) {
    if (a.queue[index].sequence !== b.queue[index].sequence || a.queue[index].type !== b.queue[index].type) return false
  }
  if (a.active === b.active) return true
  return Boolean(a.active && b.active && a.active.type === b.active.type && a.active.sequence === b.active.sequence &&
    a.active.price === b.active.price && a.active.paid === b.active.paid && a.active.elapsedMs === b.active.elapsedMs &&
    a.active.durationMs === b.active.durationMs)
}

/** Host clock is authoritative; guests use only the recipient-bound host flag. */
export function ownOrbitalReturnPending(state) {
  const view = readDedicatedOrbitalView(state)
  if (view) return state.multiplayerSession?.localRole === 'client'
    ? view.returnBlocked === true : isOrbitalReturnPending(view, state.simulationTime)
  const ledger = state?.civilianOrbitalHoldings
  return ledger?.scope === 'civilianOrbitalHoldingsV1' &&
    ledger.owner === (state.humanPlayer === 'player' ? 'player1' : state.humanPlayer) &&
    isOrbitalReturnPending(ledger, state.simulationTime)
}

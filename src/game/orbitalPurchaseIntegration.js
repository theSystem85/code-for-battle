// Abstract in-game orbital economy integration for verified ordinary multiplayer.
import { activateOrbitalPurchaseRuntime, advanceOrbitalPurchaseRuntime, serializeOrbitalPurchaseRuntime } from './orbitalPurchaseRuntime.js'
import { ordinaryOrbitalLaneSupported } from './orbitalOrderView.js'
import { isMultiplayerActive } from '../pwa/liveUpdate.js'
import { recordCivilianOrbitalPayloadCompletionEvent } from './civilianOrbitalCompletionEvents.js'
import { recordReplayCommand } from '../replayCommandPrimitives.js'

export function runOrbitalAuthorityStep(state, factories, legacyQueue, deltaMs) {
  // Ordinary games retain the existing single-player production path. No
  // allocation or scanning in the hot loop when this candidate is disabled.
  if (!ordinaryOrbitalLaneSupported() || (!state.orbitalPurchaseRuntime && (!state.orbitalPurchaseLaneEnabled || !isMultiplayerActive(state)))) return
  if (!state.orbitalPurchaseRuntime) {
    if (activateOrbitalPurchaseRuntime(state, legacyQueue) !== 'active') return
    recordReplayCommand({ type: 'orbital-purchase-lane-init', runtime: serializeOrbitalPurchaseRuntime(state) })
  }
  const completed = advanceOrbitalPurchaseRuntime(state, factories, deltaMs)
  for (const receipt of completed) {
    // Host-local presentation only; foreign private receipts aren't broadcast.
    if (!state.replayMode && receipt.owner === state.humanPlayer) {
      recordCivilianOrbitalPayloadCompletionEvent({ type: receipt.type, owner: receipt.owner, state })
    }
  }
}

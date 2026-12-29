import { updatePowerSupply } from '../buildings.js'
// Abstract in-game orbital economy integration for verified ordinary multiplayer.
import { activateOrbitalPurchaseRuntime, activateNpcOnlyOrbitalPurchaseRuntime, promoteNpcOnlyOrbitalPurchaseRuntime, advanceOrbitalPurchaseRuntime, serializeOrbitalPurchaseRuntime, procureNominalNpcOrbitalOrders, procureNominalNpcOrbitalResearch } from './orbitalPurchaseRuntime.js'
import { ordinaryOrbitalLaneSupported } from './orbitalOrderView.js'
import { isMultiplayerActive } from '../pwa/liveUpdate.js'
import { recordCivilianOrbitalPayloadCompletionEvent } from './civilianOrbitalCompletionEvents.js'
import { recordReplayCommand } from '../replayCommandPrimitives.js'

export function runOrbitalAuthorityStep(state, factories, legacyQueue, deltaMs) {
  // Ordinary games retain the existing single-player production path. No
  // allocation or scanning in the hot loop when this candidate is disabled.
  if (!ordinaryOrbitalLaneSupported() || (!state.orbitalPurchaseRuntime && !state.orbitalPurchaseLaneEnabled)) return
  const periodic = Number.isSafeInteger(state.frameCount) && state.frameCount % 60 === 0
  if (!state.orbitalPurchaseRuntime) {
    if (isMultiplayerActive(state)) {
      if (activateOrbitalPurchaseRuntime(state, legacyQueue) !== 'active') return
    } else if (!periodic || activateNpcOnlyOrbitalPurchaseRuntime(state, factories) !== 'active') return
    recordReplayCommand({ type: 'orbital-purchase-lane-init', runtime: serializeOrbitalPurchaseRuntime(state) })
  } else if (state.orbitalPurchaseRuntime.npcOnly && isMultiplayerActive(state) && promoteNpcOnlyOrbitalPurchaseRuntime(state, legacyQueue)) {
    recordReplayCommand({ type: 'orbital-purchase-lane-promote', runtime: serializeOrbitalPurchaseRuntime(state) })
  }
  // One bounded nominal inquiry per sixty simulation frames, never a tactical
  // planner. Replay consumes the recorded accepted order, not a fresh choice.
  if (periodic) {
    for (const choice of procureNominalNpcOrbitalResearch(state, factories)) {
      recordReplayCommand({ type: 'perk-purchase', owner: choice.owner, payload: { actorId: choice.owner, perkId: choice.perkId, expectedCost: choice.expectedCost } }, { source: 'classic-ai', playerId: choice.owner })
    }
    for (const command of procureNominalNpcOrbitalOrders(state, factories)) {
      recordReplayCommand({ type: 'orbital-purchase', payload: command }, { source: 'classic-ai', playerId: command.owner })
    }
  }
  const completed = advanceOrbitalPurchaseRuntime(state, factories, deltaMs)
  if (completed.some(receipt => receipt.cargo?.includes('civilianSolarArray'))) updatePowerSupply(state.buildings, state)
  for (const receipt of completed) {
    // Host-local presentation only; foreign private receipts aren't broadcast.
    if (!state.replayMode && receipt.owner === state.humanPlayer && receipt.cargo?.length) {
      recordCivilianOrbitalPayloadCompletionEvent({ type: receipt.cargo[0], cargo: receipt.cargo, owner: receipt.owner, state })
    }
  }
}

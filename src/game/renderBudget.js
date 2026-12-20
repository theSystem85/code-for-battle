// PERF-a34bca27775f4d589354ab2168a28843 — opt-in, local presentation policy only.
const FRAME_MS = 1000 / 60
const RECOVERY_LIMIT = 30

export class RenderBudget {
  tickMs = 5
  tailMs = 4
  deferredFrames = 0
  recoveryFrames = 0
  lastRecoveryMs = 0
  debtMs = 0
  clampedMs = 0
  overloaded = false
  active = false

  eligible(state) {
    const session = state.multiplayerSession
    if (this.overloaded || state.replayMode || state.frameLimiterEnabled === false ||
        session?.isRemote || (session?.status && session.status !== 'idle')) return false
    const local = !state.humanPlayer || state.humanPlayer === 'player' ? 'player1' : state.humanPlayer
    const parties = state.partyStates
    for (let i = 0; i < (parties?.length || 0); i++) {
      const party = parties[i]
      if (!party.aiActive && party.partyId !== local) return false
    }
    return true
  }

  // Decaying peaks retain recent expensive frames without sorting or allocating.
  sampleTick(cost) {
    this.tickMs = Math.max(1, cost, this.tickMs * 0.95)
  }

  canFit(elapsed) {
    // Keep an extra millisecond for submission and scheduling uncertainty.
    return elapsed + this.tickMs + this.tailMs + 1 <= FRAME_MS
  }

  finish(now, tail, accumulator, step, clipped) {
    this.tailMs = Math.max(2, tail, this.tailMs * 0.95)
    this.clampedMs += clipped
    this.debtMs = Math.floor(accumulator / step) * step
    if (this.debtMs > 0) {
      if (!this.recoveryFrames) this.recoveryStart = now
      if (++this.recoveryFrames >= RECOVERY_LIMIT) this.overloaded = true
    } else if (this.recoveryFrames) {
      this.lastRecoveryMs = now - this.recoveryStart
      this.recoveryFrames = 0
    }
  }
}

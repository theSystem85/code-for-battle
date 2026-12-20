import { playSound } from '../sound.js'
import { showNotification } from '../ui/notifications.js'

const notices = new WeakMap()
const MESSAGE = 'AI Center capacity reached. Build another AI Center to activate offline vehicles.'
const normalize = owner => owner === 'player' ? 'player1' : owner

// Presentation only; callers signal transitions in simulation or authoritative snapshots.
export function notifyCrewlessCapacity(state, owner, now = performance.now()) {
  if (!state?.gameStarted || typeof document === 'undefined' || normalize(owner) !== normalize(state.humanPlayer || 'player1')) return false
  const previous = notices.get(state)
  if (previous != null && now >= previous && now - previous < 7000) return false
  notices.set(state, now)
  showNotification(MESSAGE, 6500)
  playSound('aiCenterCapacityReached', 1, 0, true)
  return true
}

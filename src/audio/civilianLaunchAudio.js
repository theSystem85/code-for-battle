// IMP-f5f6568459694eb793967f938a9757dc — client-only scripted visual cues.
// No simulation RNG, event data, targeting, or flight control.
import { playFixedPositionalSound, stopFixedSound } from '../sound.js'
import { benchmarkBlocksTutorial } from '../benchmark/tutorialGuard.js'

const EVENTS = Object.freeze({ departure: 'civilianLaunch', booster: 'civilianLanding', ship: 'civilianLanding' })

export function createCivilianLaunchAudio({ play = (...args) => playFixedPositionalSound(...args), stop = handle => stopFixedSound(handle), muted = () => benchmarkBlocksTutorial() } = {}) {
  let phase = null
  let handle = null
  let sequence = 0

  function clear() {
    if (phase === null && handle === null) return
    sequence++
    phase = null
    if (handle) stop(handle)
    handle = null
  }

  function cue(nextPhase, x, y) {
    if (!Object.hasOwn(EVENTS, nextPhase) || nextPhase === phase || !Number.isFinite(x) || !Number.isFinite(y)) return
    clear()
    phase = nextPhase
    if (muted()) return
    const token = sequence
    // Fixed playback is one event, no variation RNG. A superseded or stopped
    // preview releases even a buffer that finishes decoding late.
    Promise.resolve(play(EVENTS[nextPhase], x, y, .86)).then(result => {
      if (!result) return
      if (token !== sequence) stop(result)
      else handle = result
    }).catch(() => {})
  }
  return { cue, clear }
}

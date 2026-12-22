// IMP-bc847059a358410b86b22bac8823de71: count completed active-game frame intervals strictly above the threshold.
export const MICROSTUTTER_THRESHOLD_MS = 33.4
export const MICROSTUTTER_WINDOW_MS = 10000
// Counted intervals are non-overlapping and each exceeds the threshold, so this
// capacity exceeds the mathematical maximum number of events in the window.
const CAPACITY = Math.ceil(MICROSTUTTER_WINDOW_MS / MICROSTUTTER_THRESHOLD_MS) + 1

export class MicrostutterCounter {
  constructor() {
    this.timestamps = new Float64Array(CAPACITY)
    this.reset()
  }

  reset() {
    this.head = 0
    this.length = 0
    this.lastTimestamp = null
  }

  interrupt() {
    this.lastTimestamp = null
  }

  record(timestamp, active) {
    if (!active || !Number.isFinite(timestamp)) {
      this.interrupt()
      return
    }
    if ((this.lastTimestamp !== null && timestamp < this.lastTimestamp) ||
      (this.lastTimestamp === null && this.length > 0 && timestamp < this.timestamps[(this.head + this.length - 1) % CAPACITY])) {
      this.reset()
    }
    const previous = this.lastTimestamp
    this.lastTimestamp = timestamp
    if (previous === null || timestamp - previous <= MICROSTUTTER_THRESHOLD_MS) return
    this.prune(timestamp)
    this.timestamps[(this.head + this.length) % CAPACITY] = timestamp
    this.length++
  }

  prune(now) {
    const cutoff = now - MICROSTUTTER_WINDOW_MS
    while (this.length > 0 && this.timestamps[this.head] <= cutoff) {
      this.head = (this.head + 1) % CAPACITY
      this.length--
    }
  }

  count(now) {
    if (Number.isFinite(now)) this.prune(now)
    return this.length
  }
}

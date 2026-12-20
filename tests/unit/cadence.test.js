import { describe, expect, it } from 'vitest'
import { cadence, validateCapture, attributeCallbacks } from '../../scripts/performance/cadence.js'

describe('battle cadence diagnostics', () => {
  it('[U07541] distinguishes callback rate from actual presentation', () => {
    for (const hz of [60, 75, 120]) {
      const timeline = Array(3 * hz).fill(1000 / hz)
      expect(cadence(timeline)).toEqual({ worstRollingSecondCallbacks: hz, longestOverrunRun: 0, missedPresents: null })
      timeline[hz - 1] = 120
      expect(cadence(timeline).worstRollingSecondCallbacks).toBeLessThan(hz - 4)
      expect(cadence(timeline).longestOverrunRun).toBe(1)
    }
  })
  it('[U07542] charges long work to the previous callback and separates delayed entry', () => {
    expect(attributeCallbacks([[1, 0, 1, 41], [2, 42, 43, 44], [3, 164, 165, 190]])).toEqual([
      { id: 2, previousId: 1, timestampDelta: 42, entryDelta: 42, previousWork: 40, gap: 2 },
      { id: 3, previousId: 2, timestampDelta: 122, entryDelta: 122, previousWork: 1, gap: 121 }
    ])
  })
  it('[U07543] rejects fallback, mixed scheduling, missing evidence and inactive scenes', () => {
    const sample = { backend: 'webgpu', rendered: true, hardware: true, waterOnly: false, dpr: 2, width: 800, height: 600, units: 320, active: true }
    const capture = { counts: [{ ...sample, time: 0 }, { ...sample, time: 1 }], intervals: [16], monitor: { scheduler: { sources: { raf: 2 } } }, errors: [], invalid: [] }
    const check = () => validateCapture(capture, 'webgpu', 'paced', 2)
    expect(check()).toEqual([])
    capture.monitor.scheduler.sources.timeout = 1
    capture.intervals = []
    Object.assign(capture.counts[1], { backend: 'webgl', width: 0, active: false })
    expect(check()).toEqual(['scheduler', 'timing', 'battle', 'renderer', 'display'])
  })
})

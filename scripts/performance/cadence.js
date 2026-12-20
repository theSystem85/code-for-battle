// TEST-8ac6ddbd4a4c438e91581db78c78dff7
import { FRAME_DEADLINE_MS } from './benchmarkMetrics.js'

export function validateCapture({ intervals, counts, monitor, invalid, errors }, backend, pacing, dpr, waterOnly = false) {
  const failures = new Set(invalid)
  const sources = monitor?.scheduler?.sources || {}
  const expected = pacing === 'paced' ? 'raf' : 'timeout'
  if (!(sources[expected] > 0) || Object.entries(sources).some(([key, n]) => key !== expected && n > 0)) failures.add('scheduler')
  if (!intervals.length || intervals.some(ms => !Number.isFinite(ms) || ms <= 0)) failures.add('timing')
  if (!counts.length || !(counts.at(-1).time > counts[0].time) || counts.some(s => !s.units || !s.active)) failures.add('battle')
  for (const s of counts) {
    if (s.backend !== backend || !s.rendered || s.waterOnly !== waterOnly || (backend === 'webgpu' && !s.hardware)) failures.add('renderer')
    if (s.dpr !== dpr || !(s.width > 0 && s.height > 0)) failures.add('display')
  }
  if (errors.length) failures.add('page-error')
  return [...failures]
}

// TEST-2f5fbecf055d4f87baab6e41dd4ecae6 — minimum completed callbacks
// in any full rolling second. Evaluate just before each completion and at end.
export function cadence(intervals) {
  let elapsed = 0
  let left = 0
  let run = 0
  let longest = 0
  let worst = Infinity
  const ends = []
  for (const ms of intervals) {
    elapsed += ms
    run = ms > FRAME_DEADLINE_MS ? run + 1 : 0
    longest = Math.max(longest, run)
    while (left < ends.length && ends[left] < elapsed - 1000 - 1e-7) left++
    if (elapsed > 1000 + 1e-7) worst = Math.min(worst, ends.length - left)
    ends.push(elapsed)
  }
  while (left < ends.length && ends[left] <= elapsed - 1000 + 1e-7) left++
  if (elapsed >= 1000 - 1e-7) worst = Math.min(worst, ends.length - left)
  return { worstRollingSecondCallbacks: Number.isFinite(worst) ? worst : null, longestOverrunRun: longest, missedPresents: null }
}

// TEST-44c2c402a81e4b76805734d8a093faf4 — align entry-to-entry time
// with the callback that ran inside it. The gap has no inferred cause.
export function attributeCallbacks(rows) {
  return rows.slice(1).map(([id, timestamp, entry], i) => {
    const [previousId, previousTimestamp, start, end] = rows[i]
    return { id, previousId, timestampDelta: timestamp - previousTimestamp, entryDelta: entry - start, previousWork: end - start, gap: entry - end }
  })
}

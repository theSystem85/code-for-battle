import console from 'node:console'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import { FRAME_DEADLINE_MS, MIN_PRESENTED_FPS, summarizeFrameIntervals } from './benchmarkMetrics.js'

const [tracePath, option] = process.argv.slice(2)
const checkTraversal = option === '--check-60-fps=traversal'
const check = option === '--check-60-fps' || checkTraversal
if (!tracePath || (option && !check)) {
  throw new Error('Usage: node scripts/performance/report-unit-heavy-presentation.mjs TRACE_JSON [--check-60-fps[=traversal]]')
}

const { traceEvents } = JSON.parse(await readFile(tracePath, 'utf8'))
const hasMark = (event, label) => event.name === label && event.cat?.includes('blink.user_timing')
const start = traceEvents.find(event => hasMark(event, 'cfb-benchmark-start'))
const end = traceEvents.find(event => event.pid === start?.pid && hasMark(event, 'cfb-benchmark-end'))
if (!start || !end || end.ts <= start.ts) throw new Error('Trace is missing the game renderer measurement window')

const events = traceEvents.filter(event => event.ts >= start.ts && event.ts < end.ts)
const feedback = events.filter(event => event.pid === start.pid && event.ph === 'e' &&
  event.name === 'SwapEndToPresentationCompositorFrame')
// Chrome can record multiple compositor reporters for one presentation.
const frames = [...new Set(feedback.map(event => event.ts).filter(Number.isFinite))].sort((a, b) => a - b)
if (frames.length < 2) throw new Error('Chrome recorded too few presentation feedback timestamps to calculate cadence')

const microsecondsPerSecond = 1_000_000
// Chromium records feedback in whole microseconds. The raw deadline count
// remains available alongside the count at the trace's timestamp precision.
const traceDeadlineMs = Math.ceil(FRAME_DEADLINE_MS * 1000) / 1000
const frameIntervals = frames.slice(1).map((time, index) => ({ time, ms: (time - frames[index]) / 1000 }))

function summarizeWindow(startUs, endUs) {
  const durationSeconds = (endUs - startUs) / microsecondsPerSecond
  const presentations = frames.filter(time => time >= startUs && time < endUs)
  // Attribute a gap crossing a lap boundary to the lap where feedback resumes.
  const intervals = frameIntervals.filter(({ time }) => time >= startUs && time < endUs).map(({ ms }) => ms)
  const { p95FrameMs, p99FrameMs, maxFrameMs, missedDeadlineFrames } = summarizeFrameIntervals(intervals)
  const overTraceDeadline = intervals.filter(ms => ms > traceDeadlineMs).length
  const startGapMs = presentations.length ? (presentations[0] - startUs) / 1000 : null
  const endGapMs = presentations.length ? (endUs - presentations.at(-1)) / 1000 : null
  let firstInWindow = 0
  let minimumOneSecondFps = null
  // Count frames in [time - 1 s, time) just before each feedback event and at window end.
  for (const [index, time] of [...presentations, endUs].entries()) {
    if (time - startUs < microsecondsPerSecond) continue
    while (presentations[firstInWindow] < time - microsecondsPerSecond) firstInWindow++
    const count = index - firstInWindow
    minimumOneSecondFps = Math.min(minimumOneSecondFps ?? count, count)
  }
  const meetsCadenceGate = presentations.length >= 2 && minimumOneSecondFps >= MIN_PRESENTED_FPS &&
    overTraceDeadline === 0 && startGapMs <= traceDeadlineMs && endGapMs <= traceDeadlineMs
  return {
    durationSeconds, presentedFrames: presentations.length, averagePresentedFps: presentations.length / durationSeconds,
    minimumOneSecondFps, p95FrameMs, p99FrameMs, maxFrameMs, missedDeadlineFrames, overTraceDeadline,
    startGapMs, endGapMs, meetsCadenceGate
  }
}

const firstLapEnd = events.find(event => event.pid === start.pid && event.ts > start.ts &&
  hasMark(event, 'cfb-benchmark-first-lap-end'))
if (checkTraversal && !firstLapEnd) throw new Error('Trace is missing the first-traversal end mark')
const overall = summarizeWindow(start.ts, end.ts)
const phases = firstLapEnd ? {
  firstTraversal: summarizeWindow(start.ts, firstLapEnd.ts),
  repeatedTraversal: summarizeWindow(firstLapEnd.ts, end.ts)
} : null
const meetsCadenceGate = overall.meetsCadenceGate && (!phases || Object.values(phases).every(phase => phase.meetsCadenceGate))

function spanTiming(name) {
  const durations = events.filter(event => event.name === name && event.ph === 'X').map(event => event.dur / 1000)
  return {
    count: durations.length,
    maxMs: durations.length ? Math.max(...durations) : null,
    totalMs: durations.reduce((sum, value) => sum + value, 0)
  }
}

console.log(JSON.stringify({
  ...overall, phases, meetsCadenceGate,
  swap: spanTiming('SkiaOutputSurfaceImplOnGpu::SwapBuffers'),
  backpressure: spanTiming('CALayerTreeCoordinator::ApplyBackpressure'),
  raster: spanTiming('RasterDecoderImpl::DoRasterCHROMIUM')
}, null, 2))
if (check && !meetsCadenceGate) process.exitCode = 1

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

describe('presentation gap report', () => {
  const directories = []
  afterEach(() => {
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
  })

  function run(events, frames = [], assetTrace, presentationOptions = null) {
    const directory = mkdtempSync(join(tmpdir(), 'cfb-gap-report-'))
    directories.push(directory)
    const trace = join(directory, 'trace.json')
    const result = join(directory, 'result.json')
    writeFileSync(trace, JSON.stringify({ traceEvents: events }))
    writeFileSync(result, JSON.stringify({ cpuFrames: frames, assetTrace }))
    const args = presentationOptions
      ? ['scripts/performance/report-unit-heavy-presentation.mjs', trace, ...presentationOptions]
      : ['scripts/performance/report-unit-heavy-gaps.mjs', trace, result]
    return execFileSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  }

  const start = { name: 'cfb-benchmark-start', cat: 'blink.user_timing', pid: 1, tid: 2, ts: 1000000, args: { data: { startTime: 100 } } }
  const end = { name: 'cfb-benchmark-end', cat: 'blink.user_timing', pid: 1, ts: 4000000 }
  const feedback = (pid, ts) => ({ name: 'SwapEndToPresentationCompositorFrame', ph: 'e', pid, ts })

  it('[U07505] passes the trace cadence check at 60 Hz with microsecond timestamp rounding', () => {
    const firstLapEnd = { ...start, name: 'cfb-benchmark-first-lap-end', ts: 2000000 }
    const frames = Array.from({ length: 180 }, (_, index) => feedback(1, start.ts + Math.round(index * 1000000 / 60)))
    const report = JSON.parse(run([start, firstLapEnd, end, ...frames, frames[0], feedback(2, 2000001)], [], undefined, ['--check-60-fps=traversal']))
    expect(report.presentedFrames).toBe(180)
    expect(report.missedDeadlineFrames).toBeGreaterThan(0)
    expect(report.phases.firstTraversal).toMatchObject({ minimumOneSecondFps: 60, overTraceDeadline: 0 })
    expect(report.phases.repeatedTraversal).toMatchObject({ minimumOneSecondFps: 60, overTraceDeadline: 0 })
    expect(report.meetsCadenceGate).toBe(true)
    expect(() => run([start, end, ...frames], [], undefined, ['--check-60-fps=traversal'])).toThrow()
  })

  it('[U07506] keeps presentation gaps at the lap boundary and end of the capture visible', () => {
    const firstLapEnd = { ...start, name: 'cfb-benchmark-first-lap-end', ts: 2000000 }
    const frames = Array.from({ length: 180 }, (_, index) => index)
      .filter(index => index < 60 || (index > 61 && index < 175))
      .map(index => feedback(1, start.ts + Math.round(index * 1000000 / 60)))
    const events = [start, firstLapEnd, end, ...frames]
    const report = JSON.parse(run(events, [], undefined, []))
    expect(report.phases.firstTraversal.meetsCadenceGate).toBe(true)
    expect(report.phases.repeatedTraversal).toMatchObject({ maxFrameMs: 50, endGapMs: 100, meetsCadenceGate: false })
    expect(() => run(events, [], undefined, ['--check-60-fps'])).toThrow()
  })

  it('[U07211] deduplicates feedback and aligns game frames to the marked renderer', () => {
    const events = [start, end, feedback(1, 1500000), feedback(1, 1500000), feedback(2, 1700000), feedback(1, 2500000),
      { name: 'CALayerTreeCoordinator::ApplyBackpressure', ph: 'X', ts: 1600000, dur: 500000 }]
    const report = JSON.parse(run(events, [{ t: 700, updateMs: 20, renderMs: 3, simulationDeltaMs: 50 }]))
    expect(report.presentCount).toBe(2)
    expect(report.gaps[0].durationMs).toBe(1000)
    expect(report.gaps[0].gameFrameCount).toBe(1)
    expect(report.gaps[0].overlaps['CALayerTreeCoordinator::ApplyBackpressure'].longestOverlapMs).toBe(500)
    expect(report.gaps[0].overlaps['ProxyMain::BeginMainFrame'].longestOverlapMs).toBeNull()
  })

  it('[U07212] rejects missing marks and insufficient presentation data', () => {
    expect(() => run([start])).toThrow()
    expect(() => run([start, end, feedback(1, 1500000)])).toThrow()
  })

  it('[U07217] associates frame reports with overlapping renderer main-frame spans', () => {
    const main = { name: 'ProxyMain::BeginMainFrame', ph: 'X', pid: 1, tid: 2, ts: 1550000, dur: 200000, args: { begin_frame_id: 4, main_frame_pipeline: { main_frame_id: 7 } } }
    const report = JSON.parse(run([start, end, feedback(1, 1500000), feedback(1, 2500000), main], [{ t: 700, schedulerSource: 'raf', schedulerDelayMs: 12 }]))
    expect(report.gaps[0].mainFrames).toEqual([{ beginFrameId: 4, mainFrameId: 7, gameReports: 1 }])
    expect(report.gaps[0].schedulerSources).toEqual(['raf'])
    expect(report.gaps[0].maxSchedulerDelayMs).toBe(12)
  })

  it('[U07219] aligns asset activity to the presentation gap and excludes later events', () => {
    const events = [start, end, feedback(1, 1500000), feedback(1, 2500000)]
    const frames = [{ t: 550, terrainUploadBytes: 32 }, { t: 700, terrainUploadBytes: 96, chunkMisses: 2 }]
    const assetTrace = {
      textureUploads: [{ startMs: 590, endMs: 620 }, { startMs: 1600, endMs: 1601 }],
      spriteRequests: [{ startMs: 100, endMs: 500 }, { startMs: 750, endMs: 800 }]
    }
    const report = JSON.parse(run(events, frames, assetTrace))
    expect(report.gaps[0].assets).toMatchObject({ textureUploads: 1, spriteRequests: 1, chunkMisses: 2, terrainUploadBytes: 64 })
    expect(report.captureAssets.textureUploads).toBe(2)
  })
})

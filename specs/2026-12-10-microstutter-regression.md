# Microstutter regression test

The hardware test measures distinct Chrome compositor presentation feedback for a stationary battle and for the first and repeated full-map traversals. The first traversal starts as soon as the game and save report ready. It exercises camera movement at 3,600 logical pixels per second and retains live simulation, procedural water, selected layered tanks, and combat. The stationary view keeps the Apache-heavy battle in view. Use the same 200×200, four-party, roughly 500-unit fixture for both.

## Reproduce

Use an active physical display at 60 Hz or above, with Chrome visible and focused. Record the OS-reported refresh, browser version, adapter, active game backend, browser DPR, canvas CSS and backing dimensions, served revision and fixture SHA-256. Keep the viewport, effective DPR, audio, graphics settings, power mode and display constant. The capture checks Chrome's hardware rasterization before loading the game. Compare builds from fresh browser profiles and run them serially with no concurrent E2E or other load.

Use a previously generated fixture, or generate one once against a Vite development server with `BENCHMARK_CREATE_FIXTURE=1 BENCHMARK_UNITS_PER_PARTY=125 BENCHMARK_BATTLE_ONLY=1 BENCHMARK_OUTPUT=tmp/unit-heavy/reference node scripts/benchmark-unit-heavy.mjs`. The creation run also measures the scene. The acceptance runs use that same save through the production app's import path. Build and serve the intended revision in another shell.

```sh
npm run build
npm run preview -- --host 127.0.0.1 --port 4176 --strictPort
```

```sh
export BENCHMARK_URL=http://127.0.0.1:4176
export BENCHMARK_FIXTURE="$PWD/tmp/unit-heavy/reference/fixture.cfb"
export BENCHMARK_IMPORT_SAVE=1 BENCHMARK_COMPOSITOR_TRACE=1

BENCHMARK_BATTLE_ONLY=1 BENCHMARK_OUTPUT=tmp/unit-heavy/stationary node scripts/benchmark-unit-heavy.mjs
BENCHMARK_OUTPUT=tmp/unit-heavy/traversal node scripts/benchmark-unit-heavy.mjs

node scripts/performance/report-unit-heavy-presentation.mjs tmp/unit-heavy/stationary/compositor.json --check-60-fps
node scripts/performance/report-unit-heavy-presentation.mjs tmp/unit-heavy/traversal/compositor.json --check-60-fps=traversal
```

Use a new output directory each time. Keep `result.json` with the trace. For strict acceptance, require a valid game capture, active hardware backend, zero invalid-scene frames, a confirmed battle with visible firing and impacts, and both traversal phases present. Record the entity counts at start and end, selected count, actual laps and any workload differences between runs. Repeated laps in live combat can have different populations. Use the existing frozen-world route as a diagnostic to isolate that factor, with live runs for acceptance.

## Pass criteria and evidence

- Evaluate the complete recording plus the separate `firstTraversal` and `repeatedTraversal` windows. A gap crossing the lap boundary stays in the overall result and is attributed to the later phase. Record the independently observed presentation FPS, minimum rolling one-second count, p95/p99/max interval, intervals over 16.666… ms, and uncovered time at the capture edges.
- The trace gate requires at least 60 presentations in every complete rolling second, zero intervals over 16.667 ms at Chrome's one-microsecond timestamp precision, and capture-edge gaps within the same bound. The raw deadline count is exported separately. The command exits nonzero when cadence fails or presentation feedback is missing. A gap may require attribution to browser, environment or application. Trace timing alone cannot establish cause, and a backgrounded or throttled run cannot certify 60 FPS.
- Save CPU update and render submission times, simulation ticks per second, available GPU pass timings, long tasks and heap trend. Save a separate matched diagnostic with `BENCHMARK_PROFILE=1 BENCHMARK_ASSET_TRACE=1` for the CPU profile and asset events. Report trace-confirmed GC separately from heap drops. Compare cadence with and without profiling to check observer overhead. Keep at least three serial 60-second-or-longer captures per acceptance scene. Repeat on the reference iPhone Safari using physical-device presentation evidence for mobile acceptance.
- Unit tests `U07505` and `U07506` cover timestamp rounding, duplicate and foreign-renderer feedback, a dropped frame sequence across the first-lap boundary, and an end-of-capture stall.

## Improvement plan

1. Establish a repeatable current baseline. Capture both scenes and an always-animating browser control on the same display. Compare cold and repeated traversal at matched fixture, viewport, backend and settings. The previous hardware investigation identified compositor backpressure during a dense Apache battle, and earlier fixes reduced work from oversized ground-unit shadows and repeated spatial queries. Treat that evidence as leads until reproduced on this revision. [Previous hardware findings](../docs/performance/2026-11-18-next-performance-checklist.md)
2. Locate the first delay for each of the ten worst presentation gaps. Run `node scripts/performance/report-unit-heavy-gaps.mjs TRACE_JSON RESULT_JSON` to align the presentation timestamps with the main-thread frame, update/render timing, chunk misses, asset work, GPU swap and compositor waits. If a browser span lacks a matching frame ID, record it as a time overlap. Compare with adjacent healthy frames and the browser control.
3. Fix the measured cause with the smallest reversible change. For cold-only decode, upload or terrain misses, prepare the affected asset or page before gameplay within its byte budget. For periodic update or GC spikes, remove the measured repeated allocation or scan and verify tick replay, unit occupancy and targeting order. For raster or composition stalls, compare one isolated layer per diagnostic run and preserve draw order, alpha and DPR in the shipping fix. If presents meet cadence while unit motion still appears uneven, compare render-only interpolation to fixed-step motion with authoritative positions and replay results preserved.
4. Rerun the same scene and timing on the original and changed builds before each optimization is accepted. Require the 60 FPS gate, zero remaining application-caused misses, unchanged visual quality and no retained-memory growth over repeated traversal. Preserve visual checks for water motion and shorelines, fractional camera movement, selected sprites, weapons and effects. Leave gaps without enough attribution open and retain their trace evidence.

## Local hardware results

The compiled `cd6e65c1` game ran in headed Chrome 159.0.8154.58 with ANGLE Metal on the Apple M1, verified hardware rasterization and compositing, a 60 Hz CoreGraphics display, WebGPU terrain, and a 950 × 739 CSS canvas at DPR 2 (1900 × 1478 backing pixels). Both nominal 60-second captures passed the scene validity checks with no page errors. Both used the same saved fixture (`65acf030a1655055d1ed954fbdf9038919eb88e69e59b877f8427f33cdc7e1ce`), started with 500 units and 47 selected tanks, and ended with 422 units. The stationary view recorded up to 31 Apache rockets and 23 impacts in view. The traversal completed 2.94 map laps while the simulation and weapons stayed active.

| Scene | Presented FPS | Worst rolling second | Frame p95 / p99 / max (ms) | Intervals over 16.666… ms |
|---|---:|---:|---:|---:|
| Stationary battle | 59.03 | 38 | 20.59 / 27.95 / 346.48 | 1,745 |
| First traversal | 59.47 | 50 | 17.80 / 23.64 / 85.12 | 608 |
| Repeated traversal | 59.93 | 56 | 17.11 / 19.93 / 35.87 | 1,189 |

Both cadence commands exited 1. The capture records presentation intervals and leaves attribution to the trace investigation. Mean CPU update and render submission were 7.13 / 3.54 ms for the battle and 6.98 / 1.44 ms for the complete traversal. The sampled GPU pass p95 was 3.28 ms and 1.77 ms from 60 samples per capture. Sampled JS heap ranged from 76.9 to 158.4 MiB in battle and 76.9 to 183.4 MiB in traversal. Chrome recorded four and three long tasks, respectively. A matched CPU profile is still needed for GC attribution and repeated captures are needed to judge retained memory.

Start the next diagnostic capture with the first half-second after resuming the saved match. The longest gaps began about 14 ms into the stationary scene and 15 ms into the traversal. Their overlapping game frames contained CPU updates of 74.2 ms and 72.4 ms, respectively. The longest observed compositor backpressure span overlapping either gap was 0.002 ms. Compare the first update with a healthy tick and a browser-only control to identify the work that overruns the budget. The browser and game records share a time range, and the trace lacks the identifiers to assign the entire gap to a single stage.

Use the reproduction commands with `BENCHMARK_FIXTURE="$PWD/tmp/unit-heavy/checklist-movement-500-before/fixture.cfb"` for this save. The local artifacts are under `/tmp/cfb-microstutter.EqTBYu/` with the original trace, result and presentation JSON for each scene. Full hardware acceptance remains open. The fractional camera-alignment failure in E00073 also reproduced at the default localhost origin. Resolve or attribute that discrepancy alongside cadence so a passing presentation trace still requires smooth, aligned scrolling. [Local E2E audit](../docs/testing/2026-12-10-e2e-audit.md)

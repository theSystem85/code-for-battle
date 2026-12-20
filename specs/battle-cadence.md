# Silent battle cadence diagnostics

TEST-8ac6ddbd4a4c438e91581db78c78dff7
TEST-2f5fbecf055d4f87baab6e41dd4ecae6
TEST-44c2c402a81e4b76805734d8a093faf4
IMP-1aa9c0d25ade41f6993ae9f5cc45f379

Use installed hardware Chrome with the local dev server running. Set PLAYWRIGHT_EXECUTABLE_PATH to the Chrome binary if needed.

```sh
PERF_HEADED=1 PERF_BACKEND=webgpu PERF_PACING=paced PERF_PROFILE=0 PERF_CALLBACKS=1 PERF_SCENE=first node scripts/performance/microstutterBenchmark.mjs /tmp/first.json
```

Repeat with traversal for continuous sweeps or battle for the scenario camera. The default remains uncapped WebGL. Use PERF_FULL_TERRAIN=1 to require full GPU terrain. The default map uses CPU terrain with GPU water. Invalid captures leave JSON evidence and exit unsuccessfully. Browser automation and benchmark sessions suppress sound. The narration test explicitly enables decoding with browser output muted.

Each optional row contains callback ID, scheduler timestamp, entry, exit and remaining simulation accumulator in milliseconds. Retain the last 8192 callbacks. At 75 Hz this adds five numeric writes per callback, independent of unit count. Attribute entry intervals to the preceding work and the remaining gap. Long task observations do not identify GPU or GC causes. Keep physical presentation misses unknown until separately traced.

On Apple M5 Ultra, headed Chrome, seed 11, 320 units, DPR 2, hardware WebGPU water, profiler disabled, two preliminary 10-second battle runs without and with callback logging measured p99 14.4 and 14.3 ms, maxima 26.7 and 14.4 ms, and one and zero intervals above 16.67 ms respectively. The first sweep took 6.81 s with p99 14.3 ms and max 14.4 ms. These initial captures predate enforced audio suppression. They do not establish an overhead bound or improvement.

## Muted 60-second traversal

Chrome 159.0.8154.59 on the same M5 Ultra at 2380 × 2000 backing pixels, four completed route cycles, 320 starting units and 257 remaining. All 4490 scheduler samples were rAF. The 4489 intervals measured p95 14.3 ms, p99 14.4 ms and max 93.3 ms. Four exceeded 1000/60 ms with two consecutive overruns and a minimum 67 callbacks in a rolling second. CPU frame work p99 was 9.1 ms and max 29.2 ms. Sampled heap started at 147.7 MB and ended at 145.2 MB.

Browser long tasks of 53 and 103 ms coincided with gaps of 53.8 and 104.3 ms before entries 4147 and 4311. Previous callbacks took 7.3 and 1.5 ms. The scheduler timestamps showed the corresponding jumps one callback later. Browser tests were also running, so repeat in isolation before drawing conclusions. No physical presentation, GC attribution or hardware acceptance is claimed.

# Fire viewport culling: hardware comparison

PERF-105b7c67971d49099952532f4b7e75f1 — measured 2026-12-22/23. Baseline `d39da766`; render-only candidate `2609deb7`. Both ran in fresh isolated Chromium contexts through ANGLE Metal on the Apple M5 Ultra, with hardware rasterization, compositing and accelerated 2D canvas verified. The benchmark used a 100×100 game map, 80 moving benign service sprites, a 1030×800 CSS-pixel actual game canvas, and repeatable synthetic fire records. Environmental tick timing used a separate detached benign fixture; the existing tick behavior was not changed. The actual renderer was intercepted only within the diagnostic browser to time the fire call and optionally bypass its drawing. The normal game sources were not instrumented.

| DPR | Fire records | Mean visible | Renderer | Fire submission mean (ms) | Environmental tick mean (ms) |
| --- | ---: | ---: | --- | ---: | ---: |
| 2 | 0 | 0 | Baseline | 0.005 | 0.003 |
| 2 | 13 | 13 | Baseline | 0.056 | 0.025 |
| 2 | 64 | 64 | Baseline | 0.240 | 0.032 |
| 2 | 180 | 163 | Baseline, scrolling | 0.573 | 0.021 |
| 2 | 350 | 324 | Baseline, scrolling | 0.937 / 0.916 | 0.018 / 0.026 |
| 2 | 350 | 324 | Baseline, drawing bypassed | 0.001 | 0.036 |
| 2 | 13 | 13 | Candidate | 0.045 | 0.017 |
| 2 | 180 | 163 | Candidate, scrolling | 0.577 | 0.021 |
| 2 | 350 | 324 | Candidate, scrolling | 0.787 | 0.016 |
| 1 | 350 | 324 | Baseline, scrolling | 0.937 | 0.028 |

Each normal sample measured 150 frame intervals after 30 warmup frames. All matched runs presented ~60 FPS at the headless display cap with p99 16.8 ms and zero frames beyond 33.4 ms. At 350 records, candidate submission was about 15% lower (~0.14 ms absolute). At 180 records the difference was negligible. This is measured CPU submission time, not an uncapped FPS improvement or an M1 performance guarantee. Separate compositor/raster tracing showed longer raster batches with drawing on, but different event counts and batching prevent interpreting those durations as exclusive GPU frame time.

Pixel parity: 12 matched synthetic Canvas configurations, with three wind directions (including extremes), DPR 1/2, canvas translation and viewport-edge overlaps, produced identical complete-buffer hashes and alpha-pixel counts. U09272 additionally checks the fully offscreen stamp, a partially visible lower-edge plume, and fallback for non-axis-aligned transforms. Shared normal Dev save E09587 provides a dense environmental fire scene with 396 valid synthetic environmental records and two ordinary service units for manual viewport-edge inspection. The normal Release Notes load and three viewport samples passed E09587 (6.1 s); each sample contains visible flame pixels. Fixture size: 182,865 bytes compressed. Load the scenario from Release Notes, select high-detail fire, and pan horizontally across the scene; it starts paused to preserve the same snapshot.

The reported actual M1 reduction from 75 to 54 FPS is not reproduced by this M5 benchmark. The short detached environmental sample has no active fire engines or building interactions and cannot exclude other full-game costs; profile those separately on the M1 when available. Do not lower graphics quality based on this evidence.

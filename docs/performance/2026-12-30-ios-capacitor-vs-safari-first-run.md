# First physical iOS Capacitor vs. Safari comparison (2026-12-30)

## Observed results

These are raw, displayed values from two sequential runs of the existing 60-second **Map scroll benchmark** on the same physical iPhone 14 Pro Max (iOS 27.3.1), not independently measured presented FPS. Device Hub screen viewing was active for both runs; no simulator results are substituted. The owner closed other unnecessary applications before testing.

| Runtime | Displayed mean FPS | Displayed minimum FPS | Displayed maximum FPS | Duration |
| --- | ---: | ---: | ---: | ---: |
| Bundled Capacitor WKWebView, revised native UI candidate | 60.9 | 0.8 | 1000.0 | 60.0 s |
| Safari, hosted Dev 2d9179b1 | 52.5 | 1.3 | 166.7 | 60.0 s |

The displayed means differ by +8.4 FPS (+16.0% relative to Safari). This is an exploratory observation, **not an established performance improvement**. Both completed and displayed a result.

## Limitations

- The existing `benchmarkTracker.js` computes `mean(1000 / frameTime)` instead of elapsed-time frame count (`frames / elapsedSeconds`). The reported 1000 FPS maximum demonstrates why averages of instantaneous reciprocal intervals cannot establish actual presented frame cadence. The per-second chart uses frame counts, but the raw per-second series was not exported in this manual run.
- Both used the same displayed CFB version (0.164.284) and existing scenario, but native and hosted Dev commits differ in native shell UI/assets; the seed, exact graphics options, effective DPR, engine backend, and viewport were not independently recorded/locked. Safari's toolbar reduced the viewport. The Safari run showed a milestone video overlay not present in the same visible phase of the native run. Settings/sidebar transitions differed. Thermal state and display refresh were not measured; no CPU, RAM, GPU, loading-time or independent presentation metrics were taken.
- These were first illustrative runs, not three serial matched repetitions, and no 60-FPS acceptance claim is made. Do not compare raw min/max as evidence of stable rendering.

## Controlled follow-up

Use an identical version, fresh isolated neutral rendering fixture, fixed seed/map size, view size/effective density, camera route, backend and visual settings in both Safari and the installed offline shell. Suppress tutorial/milestone interruptions in the fixture, not effects or quality. Measure warm and cold startup separately. Record total rendered frames divided by actual elapsed time, interval FPS, p50/p95/p99/max frame intervals, counts above 16.667ms and longest hitches, with independent presentation cadence and targeted Instruments measurements where available. Run at least three alternating 60-second repetitions, log thermal/power/refresh conditions and retained quality, disclose any unavailable metrics. Repeat the same harness on the older iPad before deciding whether native rendering changes are worthwhile.

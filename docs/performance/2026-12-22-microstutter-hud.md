# Rolling microstutter HUD overhead diagnostic

TODO `IMP-bc847059a358410b86b22bac8823de71`. The P-key HUD counter observes its existing unclamped frame timestamp feed during active gameplay, breaks continuity at loading/visibility/pause transitions, and counts completed intervals strictly over 33.4 ms within the last ten seconds. Each event consumes one entry from a fixed 301-element timestamp ring; it cannot exceed this capacity with monotonic time and the threshold. Only the existing HUD refresh writes the new row. The count is presentation-only; it does not affect the simulation, saves, quality settings or player commands.

## Matched hardware diagnostic

On 2026-12-22, headed Chrome 159 on Apple M5 Ultra (actual ANGLE Metal WebGPU, rasterization enabled), viewport 1280×720, DPR 2, canvas 2060×1440, visible and focused. Each build ran its same map seed 11, 100 ordinary couriers, P-key HUD active, normal running game, serial 30-second samples. Baseline `adee6c89`; candidate active-frame code identical to the final change. The final candidate also initializes loading visibility once from the already-rendered boot screen; this does not change the measured active-frame path. No page errors.

| Diagnostic | Baseline | Candidate |
| --- | ---: | ---: |
| Presented callback FPS | 74.66 | 74.99 |
| p95 interval | 14.6 ms | 14.5 ms |
| p99 interval | 15.2 ms | 15.2 ms |
| instrumented FPSDisplay.updateFPS mean | 0.0128 ms | 0.0105 ms |
| intervals >33.4 ms | 2 | 0 |

No detectable overhead in this one matched pair; the modest differences are noise, not evidence that the extra counter improves FPS. This is a lightweight HUD-specific diagnostic, not full reference hardware acceptance or a general FPS claim. Reproduce against separate Vite checkouts on ports 4223/4224 using `node scripts/performance/benchmark-microstutter-hud.mjs` (hardware rasterization gate enforced). The functional P-key browser test deliberately inserts an 80 ms callback to prove active-game counting and paused exclusion; this is not a GPU benchmark.

Rebased on verified public Dev `d149a546`, without changing the measured HUD source or the parent ordinary-navigation runtime source. Final checks: 452 unit-test files / 6,352 tests, 35 focused tests, functional P-key browser regression 1/1, changed-file lint, TODO validation, version `0.123.176`, production build and service worker generation all passed.

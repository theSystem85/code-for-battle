# Ordinary ground movement route pacing

TODO: `PERF-13843f8c851e48f28e95debe837c1bd0`; partial coverage `PERF-41dc77aabcfe4c108485872819631483`.

Ordinary ground navigation excludes special unit control and other gameplay orders. Use fixed occupancy for initial navigation; local movable-occupant collision/avoidance stays responsible for transient congestion. A route is not reconsidered because it has aged or entered a close-radius zone. The existing per-step collision result starts a blockage episode only if movement was attempted and forward progress was prevented. A new waypoint/order, significant forward progress (quarter tile), or a deliberate stop clears the episode. After five simulation seconds without significant progress, one replacement request may include movable occupancy. Failure leaves the existing route intact and retries are spaced by the existing path calculation interval unless the start, destination or explicit map cache revision changes. All ordinary automatic requests share MAX_PATHS_PER_CYCLE; older waiting requests win, distance and unit-array order break ties. The cache for these requests uses simulation-time expiry. Direct manual group move commands remain synchronous for immediate validation/feedback; their route options now use fixed occupancy only.

## Verification

- `node node_modules/vitest/vitest.mjs run tests/unit/pathfinding.test.js tests/unit/movableOccupancyPathfinding.test.js tests/unit/routeSchedulerDiagnostic.test.js tests/unit/regressionRuntime.test.js tests/unit/movementCollision.test.js tests/unit/unifiedMovement.test.js tests/unit/unitCommands.test.js`: 286 passed on rebased Dev.
- Rebased on public Dev `adee6c89` with no change in measured runtime source. `npm run test:unit -- --maxWorkers=6`: 450 files, 6343 tests passed; after rebasing again on verified public `9db5be2`, 450 files and 6346 tests passed with no measured ordinary-navigation source changes. `npm run lint:fix:changed`, TODO validation, `npm run version:show` (0.123.174) and `npm run build` passed.
- 100 ordinary courier fixtures, 360 ticks: baseline repeated failed initial requests 36,015 computations, peak 105; candidate 300, peak 5; successful first requests 100/1 frame versus 100/20 frames; stale-but-valid 15 versus 0. No wall-clock benchmark from unit fixtures. These counts do not represent whole-game FPS.
- No display, asset, quality, movement physics, obstacle or action settings changed. A matched hardware-GPU diagnostic demonstrates lower scheduler load; full reference acceptance remains pending. Unit-object scheduling and blockage tracking are transient; existing save format and replay commands unchanged. Fresh fixtures are deterministic in simulation time, but save/restore of a partially queued route was not certified by these tests.
- Group-command mass submission remains separately tracked; this change does not cap the existing synchronous explicit group-order command itself.

## Hardware GPU diagnostic (2026-12-22)

Serial 60-second instrumentation-on samples, on the same personal Apple M5 Ultra, headed Chrome 159.0.8154.113, actual Metal WebGPU, rasterization enabled, 1280×720 viewport, DPR 2, canvas 2060×1440, visible and focused. Baseline `14d9a3ff`, candidate `1ba9611b`. Unchanged scene seed 11, 100×100 map and 100 visible ordinary couriers. Render the paused game while independently invoking the real ordinary scheduler on an identical fixed-divider 100-courier unreachable map once per presented callback. This is a deliberately severe scheduler diagnostic, not a representative live match, full map traversal or broad 60 FPS certification. One pair, no repeated alternate runs; instrumentation can add overhead. No page errors.

| Metric | Baseline | Candidate |
| --- | ---: | ---: |
| FPS | 35.52 | 74.90 |
| 1% low FPS | 22.51 | 58.79 |
| p95 frame time | 40.0 ms | 14.5 ms |
| p99 frame time | 40.6 ms | 15.2 ms |
| max frame time | 94.6 ms | 93.4 ms |
| frames >33.4 ms | 239 | 1 |
| frames >16.667 ms | 2125 | 1 |
| max searches/tick | 105 | 5 |
| mean scheduler time | 26.695 ms | 0.534 ms |
| A* searches (ticks) | 213190 (2131) | 3800 (4494) |

Reproduce with two separate local Vite checkouts on ports 4217 and 4218, then run `BENCHMARK_OUTPUT=tmp/ordinary-navigation-gpu-results.json node scripts/performance/benchmark-ordinary-navigation.mjs`. It verifies browser GPU/rasterization before any measurement. One long outlier remains. Full reference acceptance, including actual live gameplay, scrolling, group-order submission, memory/GC and multiple repeated samples, remains pending.

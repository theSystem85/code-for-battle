# Render-first scheduling pilot

PERF-a34bca27775f4d589354ab2168a28843 · #1308 · partially implemented

Enable with ?renderFirst=1 on a fresh page. Omit the parameter to restore baseline behavior. Only paced local games can use the policy. Lockstep, remote clients, non-idle sessions, other human parties and replay playback bypass it.

The first due tick runs in full. Before another tick, compare callback elapsed time plus decaying peak tick and post-simulation costs plus 1 ms of scheduling margin against 1000/60 ms. The post-simulation sample covers scrolling through scheduling the next frame. This estimates CPU work, not presentation. A single tick cannot be interrupted. The policy does not move AI or physics off thread or interpolate motion.

Deferred time stays in the existing accumulator. If deferring would overflow the legacy five-step cap, continue ticking up to the usual limit. The pre-existing 100 ms input clamp and accumulator ceiling still apply. In window.gameInstance.gameLoop.renderBudget, clampedMs counts excluded simulation time during active frames, debtMs counts whole pending steps, deferredFrames counts early exits and lastRecoveryMs measures elapsed wall time between first debt and recovery samples. After 30 consecutive active callbacks with debt, overloaded latches and the loop uses baseline scheduling until reloaded. Estimates and counters belong to the loop, outside saves and game state.

The policy adds constant work per callback and per tick, independent of DPR and entity count. At 60 callbacks/s and five ticks each, at most 300 tick timing pairs/s, no entity traversal, allocations per tick or additional pixels. Eligibility checks only the small party list. A single budget object is created for the opt-in loop.

## Verification

Run npm run test:unit -- tests/unit/gameLoop.test.js for timer-controlled regressions. Use npm run dev and compare /?seed=11&size=100&players=4&heavyBattle=1&battleUnits=320&benchmarkDurationMs=30000&renderFirst=0 and the same URL with renderFirst=1. Use a headed hardware browser, 1440 × 1000 at DPR 2. Wait for the loop and WebGPU, then set window.gameState.frameLimiterEnabled = true because heavy battle disables pacing. After 80 animation frames, subtract 40 then 120 ms from window.gameInstance.gameLoop.lastFrameTime between callbacks at 1x and 2x, allowing 25 callbacks after each injection. Count simulation time advanced divided by the fixed step. These synthetic delays exercise admission without blocking the browser.

On Apple M5 Ultra Metal, baseline first-callback tick counts were 3, 5, 5, 5 and pilot counts were 3, 3, 2, 5. All four pilot samples had less than a full step pending after 25 callbacks. At double speed with 120 ms injected, clipping protection took precedence. This short diagnostic does not establish a performance improvement across runs. Full-quality cold/warm traversal, synchronized presentation and input latency, overhead, same-tick hashes, pause/resume and sustained-load acceptance remain pending before default rollout. Use #1307 for frame attribution.

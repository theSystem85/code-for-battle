# 2026-12-16T23:08:20Z · Codex GPT-6

Implement as much of the attached frame-review handoff as possible within the remaining quota, finish and push to dev, update open TODOs and ensure all described TODOs are tracked. Ensure tests and benchmarks run with audio off by default.

Continuation prompt
Continue working on Code for Battle, using the latest dev branch. Previous work was completed by GPT-6.3 Astra through commit f1f4e08f.

Read AGENTS.md, the existing TODO records tagged frame-review, their acceptance criteria, implementation notes, specifications and my replies before starting. Check whether anything has progressed since this prompt was written.
Primary objective
Achieve consistently smooth 60 FPS after initial loading, minimize micro-stutters, and prioritize rendering over AI, physics and other computational work without compromising gameplay correctness, multiplayer synchronization or replay determinism.

The game uses WebGPU. Use actual hardware-accelerated browser testing where possible.
Outstanding TODOs
Phase 1 — Performance measurement and inexpensive optimizations
TODO	Task	Recommended model
#1305	Benchmark actual WebGPU frame pacing, including backend verification and realistic frame scheduling.	Qwen4-35B-A3
#1306	Separate first traversal, sustained battles and actual presentation benchmarks. Investigate intermittent frame drops during longer runs.	Qwen4-35B-A3
#1307	Attribute late frames to the correct animation callback, including previously unmeasured work.	GPT-6.2-Sol
#1310	Eliminate repeated terrain canvas memory calculations on unchanged frames.	Qwen4-35B-A3
#1311	Avoid rebuilding unchanged unit command history every simulation tick.	Qwen4-35B-A3


Phase 2 — Rendering and simulation architecture
TODO	Task	Recommended model
#1308	Finish the render-first scheduler prototype. Currently available through ?renderFirst=1. Verify simulation consistency, frame attribution, state hashes and presentation improvements before enabling by default.	Astra
#1309	Implement smooth visual interpolation between fixed simulation ticks without affecting authoritative gameplay state.	Astra
#1312	Bound initial pathfinding requests when issuing mass movement orders. Avoid synchronous bursts affecting frame deadlines.	GPT-6.2-Sol
#1313	Reduce collision detection allocations, particularly temporary sets, string pair identifiers and spatial queries. Preserve physics behavior.	GPT-6.2-Sol
#1314	Separate optional AI planning from rendering deadlines. Replace unreliable previous-frame headroom assumptions with explicit scheduling budgets.	Astra
#1315	Prototype worker-based planning with bounded result queues, initially in shadow mode. Verify correctness before moving authoritative computations off the main thread.	Astra


Phase 3 — Terrain and environment
#1316 — Natural cliff formations — partially implemented
- Preserve the original tall cliff heights. I explicitly preferred them over the shorter version.
- Further reduce repetitive rock faces and stretched corners.
- Improve continuous geological strata, irregular silhouettes, fractures, weathering, shadows and rubble.
- Preserve biome-specific plateau surfaces, climbable ramps and elevation gameplay.
- Compare seed 301 ramps and seed 17 long cliff walls.
- Verify visual quality and rendering cost on desktop and mobile.
- Use the previously uploaded photorealistic cliff reference. Ask me to reattach it if unavailable.
Recommended model: Astra.

#1317 — Connected rivers and playable crossings — partially implemented
- Review the existing optional winding river implementation and recently completed bridge architecture.
- Verify river connectivity, navigability and generated road networks across many seeds.
- Test multiplayer consistency and long-running battle performance.
- Validate ship clearance, particularly larger vessels and narrow channels.
- Verify that designated river crossings and at most one central lake bridge are generated. Prevent crossings over other lakes and open sea.
- Investigate edge cases involving multiple adjacent destroyed bridge sections, recovery tanks, saved games, pathfinding and simultaneous ground/naval traffic.
Recommended model: Astra, with Qwen handling automated regression tests.
Already implemented — preserve these features
- Tutorial suppression during benchmarks.
- Climbable cliff edges and elevated combat positions.
- One tile of additional attack range per elevation level downhill and one tile less uphill.
- Yellow elevated-range overlay with 0.2 opacity.
- Black lake rendering fix.
- #1318 — GPU river currents with calmer banks.
- Photorealistic bridges with road transitions, shadows and perspective-dependent pillars.
- Independently destructible bridge sections with collapse and sinking animations.
- Ships passing beneath bridges with permanent pillar collision.
- Recovery tank bridge repairs, currently taking 12 seconds from complete destruction.
Regression-test these features where relevant.
Additional open review questions
- Should bridge repair duration remain 12 seconds?
- Should central lake bridges have an independent map-generation toggle?
- Is one simulation tick of visual interpolation latency acceptable?
- Which AI computations should be deferred first during overload?
- Which worker-based computation offers the greatest measurable benefit?
- Which hardware and benchmark preset should define performance acceptance?
Check my existing TODO replies before asking these questions again.
Working instructions
- Start with #1305, #1306 and #1307, establishing reliable performance measurements before further architectural changes.
- Then complete #1308 and prioritize subsequent work according to measured bottlenecks.
- Use local pi with Qwen4-35B-A3 for bounded implementation tasks, test generation, benchmark execution and code analysis. Its tokens cost me nothing.
- Astra should remain responsible for architecture, difficult implementations, orchestration, code review and final verification.
- Use Graphify MCP where useful and report whether it provides measurable research benefits.
- Be economical with OpenAI tokens. Run focused tests instead of repeatedly running the entire suite.
- Update existing TODOs rather than creating duplicates. Mark newly proposed items with needs-review and frame-review, including acceptance criteria, recommended models and manual test instructions.
- Keep the in-game TODO reply feature useful for unresolved design decisions.
- Commit and push validated changes directly to dev. Do not push to production.
- Report measured before/after results, remaining risks, verification limitations and commit hashes.
- Preserve approximately 25% of my available quota for my parallel AI-lab project.
- Do not claim guaranteed zero micro-stutters without evidence. Measure frame-time distributions, missed presentation deadlines, long tasks and worst-case behavior.
Begin by inspecting the current implementation and TODO records, then propose a prioritized execution plan and start working autonomously.
My recommendation: Start the new thread with the performance measurement phase. The most important unfinished architectural work is #1308, but reliable measurement will make it much easier to determine whether subsequent optimizations genuinely improve gameplay smoothness.
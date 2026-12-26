# Ordinary recovery tow gap

Request (English summary): Finish the previously selected flexible strap visual B for the recovery vehicle. Show a natural mounting point and clearly separated vehicle silhouettes on the actual map.

Scope: same-owner attached ordinary service wrecks use 40 logical pixels rearward spacing on clear ground, versus the previous 25.6. A bounded check retains compact spacing around existing blockers and map edges. Ordinary service wreck artwork faces the carrier heading; calibrated hull anchors and the original olive-grey bowed webbing preserve design B. Existing other recovery behavior, pathfinding and collision logic are unchanged.

- Worktree started: 2026-12-26T09:05:30Z (measured start of task; worktree created moments later).
- Verification complete: 2026-12-26T09:15:42Z (measured last browser result; approximately 10m12s elapsed, including test runs and waits). Active coding time and token metrics unavailable.
- Harness: OpenAI Dot coding subagent; exact model/effort not exposed.
- Added 10 unit cases (5 declarations) and 2 browser cases. 122 focused service/rendering cases, 7,026 full unit+integration tests, both new actual Chrome map flows (9.0s final open-ground rerun), and both legacy strap Chrome flows passed. Source alpha measurements and screenshots were inspected; no performance benchmark or new weapon behavior was exercised.
- Dev deployment pending independent integration; no remote push from this worktree.

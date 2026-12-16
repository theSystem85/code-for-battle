# Optional rivers and road crossings

FEAT-d9ea68bcf1fe49e989fe0f510bbc79f2 · #1317 · review open

Enable **Winding river with road crossings** in map settings, then apply. The default is off. Old saves retain their tile data. The host transmits the option alongside the shore and lake settings. Joiners need the same generator version.

## Layout

A separate seeded stream chooses an axis and six smooth bends. Each cross-section advances at most one tile sideways and contains three to seven water tiles. The planner tries both axes before abandoning a blocked or undersized route. No failed attempt writes to the grid. The river consumes part of the ordinary water target before any filler water. Existing explicit lake and shore settings can independently exceed that target. Zero budget disables the river.

Before ordinary roads, search near each quarter point for a pair of adjacent spans with dry land on both banks. Limit each span to a quarter of the transverse dimension or 14 tiles, whichever is smaller. Skip a crossing if no short span fits. The normal road network can add further crossings and still connects the bases and their ore routes. Biomes, minimap, collision and saves use the existing water and street types. Planning allocates no retained river state and adds no work to the game loop.

## Review layouts

Use four players, 120 × 120, eight ore fields, 10% water and rock, all shores and the center lake.

- Seed 17 runs west to east. Check the western crossing beside the rock band.
- Seed 42 runs west to east. Inspect the eastern bend and central road junction.
- Seed 301 runs north to south. Inspect the southern ford and the road across the lake.

Ground vehicles cross a street at normal road speed. Ships cannot travel through it. A bridge would need a separate road deck and water underpass, clearance checks for ships, routing and occupancy on both levels, renderer ordering and versioned save and network data. Keep that decision separate. A continuous shipping lane would require rerouting the standard roads too.

## Validation

The layout suite covers 48 × 64, 120 × 120 and 150 × 90 with four seeds each. It flood-fills four-neighbor land and streets after ore placement. Each start must share one component and have reachable ore within 38 tiles. This checks generated terrain before later decoration and dynamic obstacles.

Run the paired test alone in a foreground Chrome window on a 60 Hz display.

```sh
PLAYWRIGHT_HEADED=1 RIVER_BENCHMARK=1 npx playwright test tests/e2e/riverFramePacing.test.js --workers=1
```

The test alternates off, on, on, off in clean contexts. Each pass warms for 120 animation callbacks and samples the next 300. Gaps use animation timestamps when the game frame counter advances. Misses estimate lost 60 Hz intervals by rounding to the nearest refresh period. These are browser scheduling observations, not GPU presentation timestamps. Heap and tracked GPU bytes are end samples. Review the attached JSON before drawing conclusions. Manual checks remain for minimap fidelity, multiplayer topology parity, naval clearance, and long battles.

## Local sample on 2026-12-16

Headed Chrome on Apple M5 Ultra, WebGPU terrain, 1280 × 720, seed 301. Each run recorded 300 intervals and 7,564,336 bytes tracked by the renderer. The latter excludes untracked device allocations.

| River | Estimated misses | p99 (ms) | Max (ms) | JS heap (MiB) |
| --- | ---: | ---: | ---: | ---: |
| Off | 0 | 17.6 | 17.7 | 67 |
| On | 0 | 17.6 | 17.7 | 66 |
| On | 0 | 17.6 | 17.7 | 43 |
| Off | 0 | 17.5 | 17.7 | 68 |

The short sweeps found no extra missed intervals with rivers enabled. Heap usage fluctuates with garbage collection. These samples cannot establish a memory saving or guarantee smoothness under sustained load.

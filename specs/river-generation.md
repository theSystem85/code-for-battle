# Optional rivers and road crossings

FEAT-d9ea68bcf1fe49e989fe0f510bbc79f2 · #1317 · review open

Enable **Winding river with road crossings** in map settings, then apply. The default is off. Old saves retain their tile data. The host transmits the option alongside the shore and lake settings. Joiners need the same generator version.

## Layout

A separate seeded stream chooses an axis and six smooth bends. The river normally spans three to seven tiles. On sufficiently large maps with water to spare, a tapered reach near the first quarter can widen to 14 tiles. If neither axis works the generator leaves the grid untouched.

## Destructible crossings

FEAT-a9fb1efbbe2b453daed726b690d3ec0c · review open

Reserve two adjacent lanes between dry banks near each river quarter. Skip strips already covered by lake or sea. Independently allow at most one straight crossing through the original central lake footprint with at least ten wet tiles and suitable approaches. Keep other lakes, filler water and sea free of crossings. Roads use dry routes or these reserved decks.

Each section covers three to seven tiles along the road and starts at 300 HP. Explosion damage applies to each section within the blast. At zero HP, both lanes close immediately and the center falls and sinks over 1.58 seconds. Ground vehicles on the failed section are lost. Remaining sections keep their own health. Ships can pass below the roadway between permanent end piers if their hull fits. The deck masks the ship sprite.

Select a recovery tank and click a damaged section. It approaches a reachable end and rebuilds from zero in 12 seconds. A gap stays impassable to ground units until completion. Rebuild adjacent losses from the outside inward. Saves and host snapshots retain section health and closure separately so a partially rebuilt span stays closed. Old saves without bridge records retain ordinary streets.

## Review layouts

Use four players, 120 × 120, eight ore fields, 10% water and rock, all shores and the center lake.

- Seed 17 runs west to east. Check the western crossing beside the rock band.
- Seed 42 runs west to east. Inspect the eastern bend and central road junction.
- Seed 301 runs north to south. Inspect the southern bridge and the road across the lake.

## Validation

The layout suite covers 48 × 64, 120 × 120 and 150 × 90 with four seeds each. It flood-fills four-neighbor land and streets after ore placement. Each start must share one component and have reachable ore within 38 tiles. This checks generated terrain before later decoration and dynamic obstacles.

Run the paired test alone in a foreground Chrome window on a 60 Hz display.

```sh
PLAYWRIGHT_HEADED=1 RIVER_BENCHMARK=1 npx playwright test tests/e2e/riverFramePacing.test.js --workers=1
```

The test alternates off, on, on, off in clean contexts. Each pass warms for 120 animation callbacks and samples the next 300. Gaps use animation timestamps when the game frame counter advances. Misses estimate lost 60 Hz intervals by rounding to the nearest refresh period. These are browser scheduling observations, not GPU presentation timestamps. Heap and tracked GPU bytes are end samples. Review the attached JSON before drawing conclusions. Manual checks remain for minimap fidelity, multiplayer topology parity, naval clearance, and long battles.

Audit evidence: [Qwen batch 8](../docs/spec-audit-qwen-batch8.md) row 18 sampled the river axis planning, the abandon-if-impossible rule and the legacy-layout preservation for disabled/zero-budget/undersized channels against `src/game/riverTerrain.js` (`planRiver`, `paintRiver`, `addRiverFords`) and the U07515/U07518/U07516 assertions at commit `81e1a980a9782e5d956f80163178b1a07bbedee2`; the `riverRoute` save field is source-traced in `src/saveGame.js`. Status: partial for the sampled clauses. The destructible-crossing mechanics and the ship navigation/current sections were skipped as out of scope; the E00310/E00313 pacing figures are historical claims and no performance target is claimed met here. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report. Independent review: Old-save restore is source-only; axis/disabled tests do not establish the entire smooth-bend and persisted-route contract.

## Local sample on 2026-12-16

Headed Chrome on Apple M5 Ultra, WebGPU terrain, 1280 × 720, seed 301. Each run recorded 300 intervals and 7,564,336 bytes tracked by the renderer. The latter excludes untracked device allocations.

| River | Estimated misses | p99 (ms) | Max (ms) | JS heap (MiB) |
| --- | ---: | ---: | ---: | ---: |
| Off | 0 | 17.6 | 17.7 | 67 |
| On | 0 | 17.6 | 17.7 | 66 |
| On | 0 | 17.6 | 17.7 | 43 |
| Off | 0 | 17.5 | 17.7 | 68 |

The short sweeps found no extra missed intervals with rivers enabled. Heap usage fluctuates with garbage collection. These samples cannot establish a memory saving or guarantee smoothness under sustained load.

## Downstream ripples (#1318)

IMP-04f1d4e991c04ec08229cd048ac9665e

For new rivers the visual downstream direction follows increasing strip index, east or south. No height drop is defined, so there are no waterfalls. Navigation, street crossings, generation randomness and CPU water remain unchanged. The new optional riverRoute save field holds signed integers. Positive selects east and negative selects south. Magnitude is eight times the first tile coordinate plus strip width. Missing or invalid routes restore ordinary water.

The retained route takes two bytes per strip. On water preparation or terrain revision, derive a center, half-width and mouth fade at each shared strip boundary in eight bytes. The cached shore field supplies actual bank distance after edits. The field follows the original route through edits, and newly dug channels outside it get ordinary water. For 120 strips, the shared route uses 240 bytes plus 968 bytes per active renderer, excluding JS object overhead. Reuse the water UV slot for both triangles and the clipped shoreline. Neither instance stride nor GPU resource count changes. Interpolate two travelling waves in channel coordinates, with less motion close to shore. Return to the regular wave pattern in deep open water and over four strips at map edges.

### Hardware check, December 16

Chrome, Apple M5 Ultra, Metal. E00310 at 1280 × 720, seed 301, 120 tiles, four players and eight ore fields measured four 300-interval sweeps after warmup. River off/on/on/off p99 was 14.3/14.1/14.3/14.0 ms and maximum was 14.4/14.3/14.3/14.3 ms. No interval exceeded 16.67 ms. Heap samples were 35/43/63/38 MiB. Median reported terrain pass time was 0.131 ms. Terrain allocation stayed at 7,564,336 bytes with zero topology uploads during each measured sweep.

A second paired run kept rivers enabled and panned the same northern bend on both builds at 1110 × 800. For frames 0 through 420, center the camera near tile (65 + 4 sin(frame/50), 21 + 8 sin(frame/42)), using screen offsets (430,400). Ignore the first 120 frames.

| Build | p99 / max ms | Over budget | Median terrain pass ms | JS heap MB |
| --- | --- | --- | --- | --- |
| 40af1bbf | 14.1 / 14.2 | 0/300 | 0.131 | 106.6 |
| With current | 14.3 / 14.3 | 0/300 | 0.066 | 101.2 |

The frame intervals come from animation callbacks gated by game frame advances. They do not measure display scanout. GPU timestamps are quantized and heap figures are snapshots. The samples do not demonstrate a speedup or guarantee sustained combat performance. E00313 compares GPU pixels, downstream travel, bank motion, clipped crossings, open water, pan stability and route removal.

## Ship navigation and current

BUG-d82e921ccfc643a6ad06f903f9ae1c6b: Naval route searches accept river tiles where the hull fits along the local channel tangent, while keeping full turning clearance elsewhere. A ship with a waypoint behind its bow reverses when its turning circle is obstructed. River flow follows the animated positive axis: movement downstream is up to 25% faster and upstream up to 25% slower, with the effect scaled by alignment. The same movement calculation applies to remote control. Physical hull collision and bridge piers remain active.

The turn check runs only for ships with a waypoint behind them and scans a bounded hull-sized area (at most about 121 tiles for a carrier, or 38,720 checks per tick for 320 reversing carriers). Current lookup is constant work per moving ship per tick. Both are independent of display DPR. Qualifying hardware 60 FPS acceptance remains pending.

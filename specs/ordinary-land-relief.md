# Ordinary land relief

FEAT-0a09eb999bf5412eae0003d7b348e245 · #1397 · experimental feature branch only

## Player reference

In **Map Settings**, drag **Land flattening** and choose **Apply map settings**. At 100% (default), ordinary land stays flat. Cliffs remain independent. At 50% the generator requests half as many regions as at 0%, rounded up. Water, bases and road corridors can reduce the final area. The slider applies to the next generation. Loading a saved map restores its actual terrain.

Open **Edit Mode** and toggle **Terrain elevation**. Draw to raise by one step, hold Shift or check **Lower land** to lower by one step. The three levels are hollow, ordinary land and hill. One stroke affects a tile once. Use **Undo elevation stroke** to reverse up to 64 strokes during this editor session. On a portrait phone choose **Draw on map** and use Raise, Lower or Undo above the map. Paint a broad area to leave a flat interior for buildings. A one-tile perimeter slopes toward the surrounding land. The brush leaves water, shores, streets, bridges, cliffs and occupied building sites alone.

Selected service vehicles show their usual service boundary. A triangle below the selection marks a rise or hollow. Gold and orange strokes identify elevated and depressed terrain. The line weight changes where the boundary crosses levels. The colours describe terrain, not a change to the unit's abilities.

## Implementation and limits

- A separate seeded stream reserves skewed oval masks in the map transaction before rock, water and street generation. Rock and filler water honour reservations. River planning tries the exclusions first. Fixed shores, the central lake, necessary crossings and otherwise unreachable road endpoints take priority in conflicts. These can trim or split a proposed mask. Only dry ordinary cells survive, with a one-cell water buffer. City streets and decorations cannot cover the resulting cells. Default generation consumes no additional draws from the original stream.
- Optional tile field `landLevel` is -1 or +1. Absence means flat. The eight-neighbour mask defines slopes on the inside. Construction checks every footprint tile against one level and rejects slopes. Street and airstrip pavement remain at grade. No new units, production paths, prerequisites, economy, AI, navigation or collision rules.
- Static terrain uses a bounded procedural shading cache with 512 possible masks per density, 2 MiB at 1× and 8 MiB at 2×, refreshed on map publication and local brush changes. The same smooth field drives a centre-based directional sprite transform. HUD and shadow positions stay anchored. No frame-based gameplay state, timers, simulation commands or gameplay RNG changes. At 60 Hz with 100 visible vehicles there are 6,000 centre checks per second. Each visible selected ring samples 96 perimeter points. DPR 2 multiplies raster area by four. No area fill is added.
- Ordinary land has no existing separate high or reduced numerical range. Requirements 5 and 8 are partial. The renderer reuses available baseline, service and existing cliff-adjusted radii, with colour and weight per sampled terrain segment. It does not derive additional distances. The 96 angular samples approximate intersections. Combat code is unchanged.
- Schema 21 adds the flattening setting to the saved game state and accepts old maps as flat. Signed tiles travel in the existing map snapshot, including the allowlisted restored map payload. Seeded client regeneration takes the host setting. Editor strokes are local preparation. No new live multiplayer editing or replay commands. Live peer resync and replay parity remain unverified.

## Checks

Use `npm run test:unit`, `npm run test`, and `npx playwright test terrainElevationFixture --grep-invert @perf`. The browser tests enter the real game, save and reload signed terrain, and restore the synthetic E11283 service truck via the release UI. The historical decorative fixture and its opt-in query were retired.

Run `RELIEF_GPU=1 npx playwright test terrainElevationFixture -g @perf --workers=1 --reporter=line` only after verifying hardware. Local headless Chrome reported ANGLE Metal Apple M5 Ultra, WebGPU, DPR 1. Neutral seed 212 at 64×64, paused, 120 animation-frame intervals per pass. The diagnostic used fractional scrolling and no combat. Times in ms.

| Pass | RAF FPS | p95 | p99 | Max | Intervals over 16.6667 ms |
|---|---:|---:|---:|---:|---:|
| First | 59.02 | 16.8 | 33.3 | 33.4 | 74 |
| Repeat | 60.00 | 16.8 | 16.8 | 16.8 | 72 |
| Repeat | 60.00 | 16.7 | 16.8 | 16.8 | 74 |

353 loop reports averaged 0.049 ms update and 0.996 ms render. Heap samples rose from 88,226,753 to 146,594,378 bytes. Interval counts include browser timestamp quantization. No independent GPU or GC trace. Headed 60 FPS acceptance, high-DPI worst-case traversal and full reference workload remain pending. No deploy authorized.

## Local evidence

Started at 1bf429cd216a6930765c13469bec9033fffd6778. The caller supplied dbfaffc1554e1f5335421cbee2375d083fb70611 as the public baseline. No branch fetch, push, merge or deployment. Local Chrome ran with a muted isolated profile and a Vite server on localhost:5221.

- U11284–U11290 cover seeded relief, footprint constraints, migration, projection, clipping, prepared drawing and brush exclusions. U09230 and U09233 cover the scenario build boundary.
- E11281–E11283 exercise regeneration and persistence, desktop and touch editing, and normal scenario restoration. E11283 observes the canvas transform and colour. A follow-up run captured the 390×844 viewport at DPR 1.5 with browser zoom requested at 1.125×. Phone brush coverage uses DPR 2.
- Local comparison screenshots are in `/tmp/terrain-1397/` on the test host. The old query fixture is in `before.png`. See `generated.png`, `relief.png`, `desktop-controls.png`, `phone-editor.png`, `service.png` and `service-phone.png` for current views. These are transient QA artifacts.

## Implementation report

Measured UTC window through the pre-commit report: 2026-12-26T00:39:41+00:00 to 2026-12-26T01:00:38+00:00, 20m57s elapsed. Approximately 17 minutes active coding, review and documentation. Remaining 3m57s approximately attributable to tooling and waits. Tests overlapped editing and each other and are not additive. Codex CLI, caller-reported GPT-6.3 Astra Medium. Parent SHA 1bf429cd216a6930765c13469bec9033fffd6778. Local feature branch only. Dev and preview checks pending by instruction.

- npm run lint:fix:changed and npm run lint passed. npm run test:ids:assign assigned new IDs. All 6,860 declarations have unique IDs. node scripts/todo.mjs validate passed for 1,417 records, including #1397 revision 2. #1398 remains cancelled.
- npm run test:unit passed 6,761 tests in 27.94 s. npm run test passed 6,847 including integration in 23.08 s. The last browser-only adjustment verified the actual portrait screenshot dimensions.
- npm run test:e2e:smoke -- --workers=3 --reporter=line passed 20 in 3.9 minutes including save import/export. The original worker lingered in teardown. A second run was initiated for individual results.
- npx playwright test terrainElevationFixture riverTerrain plateauAccess mapInputControls lakeRegeneration organicTerrain terracedCliffs --grep-invert '@perf|@quarantine' --workers=3 --reporter=line passed 24, skipped opt-in E00086, 50.3 s. E11283 rerun passed with portrait capture. E11284 ran separately in 10.7 s. See the spec for results. The broad changed-file selector was inspected with --dry-run only. No push.
- The mobile toolbar fix isolates rapid taps from viewport double-tap prevention. Shader-free procedural masks, placement checks, setting and saved tile state are implemented. HUD requirements 5 and 8 remain partial because the ordinary tiers have no pre-existing independent numerical values. No new combat calculations. Headed performance acceptance and live network verification remain open.

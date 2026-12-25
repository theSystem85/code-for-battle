# Oil trail arcade status

TODO `FEAT-ab812e8e21be481eb8d04867a3f084db`

This is a fictional game-state effect. A qualifying living mobile ground vehicle
may enter a leaking state after losing HP. The chance and finite durations are
abstract game constants. A leak doubles the ordinary fuel debit while moving.
It adds visible, small oil markers automatically on occupied tile changes; full
repair clears the leak flag but does not instantly remove existing markers.

There is one marker per tile with a hard limit of 192; older markers expire.
An existing generic in-game impact event or fire tile activates the finite
orange visual status on an oil marker. Adjacent markers light at discrete
simulation intervals. Only ground entities occupying active markers incur the
fixed abstract game HP debit. Nothing changes terrain, occupancy, pathfinding,
or physical properties. The existing fire renderer and fire simulation are
unchanged. A distinct dedicated fictional effect unit with map path marking
is not part of this first implementation.

## State and verification

Optional oil marker records, leak status and last occupied tile are written
to normal saves and multiplayer host snapshots. Old saves have no markers and
initialize their previously observed health without an artificial damage event.
Snapshot application remaps the marker's simulation clock to the local clock.
The renderer culls the world viewport and fogged tiles. A paused game freezes
the visual progression, which uses simulation time only.

The simulation adds a constant-time health check in an existing unit pass (at
60 simulation ticks/s, one check per eligible unit per tick). When markers are
present the status loop examines no more than 192 markers with bounded direct
tile lookups. The renderer submits one compact opaque pool stamp per visible
marker plus at most one bounded centre-to-centre stroke path (four segments
or fewer), no large translucent areas, gradients, or texture caches. No
baseline quality settings are changed.

- Unit tests: `tests/unit/oilTrails.test.js`
- Actual browser: `E09588`; a synthetic normal save with a damaged tanker
  and three markers, distributed via the Dev release QA-scenario UI.
- Performance: real GPU frame-rate acceptance pending; no software FPS result
  is treated as hardware evidence.
- Multiplayer wire state uses existing host snapshot flow; live two-browser
  fixture acceptance and complete replay comparison remain to be verified.

## Smooth single-track connector artwork

TODO `IMP-6b8dce91b2744f5fa7171525c30b058f`

Connected decorative markers are linked by one smooth visual track through
the mark centres, in the style of the sand/dirt ground track renderer
(`src/game/trackMarks.js` / `src/rendering/trackMarksRenderer.js`), instead of
stair-stepped per-tile connector stamps. Each visible edge is drawn once as a
straight centre-to-centre segment with round caps and joins; diagonal edges
use the same connectivity rules as before (one edge per canonical direction,
diagonal edges omitted when an orthogonal neighbour exists), so the displayed
path is unchanged. The dark ink matches the stamps it replaces and is identical
for lit and unlit marks; ignition only adds the existing separate flame
overlay. Carpet marks, fog, trees, buildings and viewport culling behave as
before. Only rendering changed: no oil placement/state, ignition, damage,
movement, pathfinding, targeting, weapons, AI or simulation code, and no new
asset. No shared visual path interpolator existed, so the renderer draws the
bounded segments directly like the ground track renderer.

- Unit: `tests/unit/oilTrailArtwork.test.js` U09921, U09929–U09931.
- Browser: `tests/e2e/oilTrailArtwork.test.js` E09926 (continuity probes for
  horizontal, vertical, diagonal and turn patterns with attached image
evidence, camera-scroll shift) and E09927 (unchanged flame overlay);
  `tests/e2e/oilTrailGame.test.js` E09863 covers linked pixels and band
  width at all prepared densities.

## 2026-12-23 local reference measurement

`E09589` synthetic same-build A/B comparison, Chromium verified by CDP:
ANGLE Metal Renderer Apple M5 Ultra (27.2.1 / 26B131), 2× DPR, 1280×720,
396 existing environmental fire tiles, 192 oil records (half active).
Repeated 150-frame scrolling passes per arm, paused simulation. Actual
hardware renderer, headless timing limited to 60 FPS; **not** presented-FPS
hardware certification, simulation CPU and physical M1/iPhone remain open.

| Pass | rAF FPS | p95 ms | p99 ms | max ms | >17.5ms | entity CPU mean ms | effects CPU mean ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline first | 60.00 | 16.7 | 16.8 | 16.8 | 0 | 0.18 | 0.30 |
| Active first | 60.00 | 16.7 | 16.8 | 16.8 | 0 | 0.18 | 0.27 |
| Active repeated | 60.00 | 16.7 | 16.8 | 16.8 | 0 | 0.22 | 0.47 |
| Baseline repeated | 60.00 | 16.8 | 16.8 | 16.8 | 0 | 0.22 | 0.54 |

No observable capped-rAF regression. Heap deltas varied between passes
(+37.6, +16.4, −75.7, +15.5 MB), showing garbage collection across passes;
not a standalone memory-retention benchmark. GPU timing was unavailable.

Run with `CFB_OIL_HARDWARE_BENCHMARK=1 PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=<Chrome executable> npm run test:e2e -- --project=chromium --workers=1 -g E09589`. The test skips instead of sampling when no verified Metal hardware adapter is detected.

## Fire-engine cleanup

The existing water-service hover and click action recognizes visible oil markers
as one-tile service destinations. A real environmental fire remains the highest
priority for engines within their existing game service radius. If no such
fire is in reach, the same water consumption and hose animation clears either
a lit marker or an unlit stain. Suppression is retained in saves/snapshots and
suppresses marker propagation while service is active. The engine's existing
ownership, movement, crew, fuel and water checks are unchanged.

`E09590` loads a synthetic normal save with a fire engine and two ground
markers, then uses the existing hover/click interaction and simulation to clear
both forms of marker.

## Refuelling service clears the leak status

TODO `IMP-69c026f4cdcc463fbd1549c9810fba19`

The ordinary service/refuelling lifecycle clears the generic vehicle
resource-leak status as soon as a successful fuel replenishment occurs, for
both ordinary gas-station service and tanker-truck service. One shared helper
(`clearOilLeakOnFuelService` in `src/game/oilTrails.js`) performs the same
bounded field reset the existing full-repair clearance uses: the leak flag,
the spill accumulator and the last occupied tile. It is called only after an
actual positive fuel transfer (station delivery into `gas` or into a tanker
truck's `supplyGas`, tanker delivery into the recipient's `gas`); a mere
service request, a full tank, an out-of-area unit, a zero-length frame or an
empty tanker supply transfers nothing and clears nothing.

The operation never restores HP, never removes or alters existing decorative
oil marks, and never alters other unit statuses (for example the finite burn
badge or the emergency-fuel flags). Leak triggers and rates are unchanged: a
later damage roll can start a new leak, and the existing full-repair clearance
in `observeOilLeak` remains. No combat, weapon, targeting, ignition, damage,
pathfinding or movement code is touched, and no new persisted state is added,
so saves, host snapshots and replays keep their existing shape.

- Unit tests: `tests/unit/oilLeakRefuelService.test.js` U09932–U09938, U09940–U09941 (station
  and tanker clearance, no clearance without a transfer, unchanged HP and
  marks, preserved repair and workshop-service clearance).
- Manual QA pending.

## Fictional Zippo Flame Tank and Flame Carpet

The provisional original olive/orange icon and in-game sprite represent an
abstract game piece, not an engineering depiction or real-world weapon model.
The normal Vehicle Factory / Fire Department prerequisite unlocks the game
build card. The normal production queue and factory exit deliver the unit.

Select an owned Zippo, long-press an empty map tile to open the existing
context menu, choose **Flame Carpet**, then drag a pointer over a short map
path. Releasing the left pointer commits the stroke; Escape cancels. The
existing path draft supplies a preview. The action accepts at most 24
game-board cells, limits the painted area to the nearby game-board region,
and has a game-time cooldown. The cells contain finite orange status markers.
An ordinary hostile game-unit or game-building click routes a single board
point through that same action. There are no additional projectile,
trajectory, autonomous targeting or weapon-specific physical mechanics.

Existing generic simulation health handling applies the small temporary
status to ordinary visiting ground units and game buildings; the water-service
system clears a marker. A destroyed Zippo receives the existing generic
destruction animation and leaves a bounded neighboring game status, using the
same HP effect as the carpet. Normal saves retain the optional cooldown and
board state; replay records only the ordinary human game-board action, and a
remote guest command is checked for current party ownership by the host.

- `E09591` normal-save UI: stroke on left release, ordinary entity/building
  clicks, finite status and generic destruction.
- `E09592` normal production card and factory spawning.
- `E09593` actual isolated local host/guest marker command and host ownership
  check; no public services or externally exposed test ports.
- Unit coverage includes checked-in game prerequisites, bounded points,
  cooldown, state restoration, abstract HP impact and actual replay dispatcher.

A leaking sprite that encounters a luminous oil marker gains a short game-time
visual burn badge and the same finite abstract HP status; moving away does not
immediately clear that finite status, and a unit standing on a marker is not
charged twice. Full repair or timer expiry clears it. Diagonal markers
participate in the bounded arcade progression, so diagonal visual trails do
not leave arbitrary gaps in the game status.

Historical visual styling and final game balancing are provisional: the art is
a deliberately original geometric placeholder rather than a physical weapon
depiction. The two-dimensional board interaction has no real-world targeting or
ballistics functionality.
- `E09594` records an ordinary game-entity click from the normal QA save,
  loads the actual replay and verifies the identical marked game-board cell.

### Final repeat with sprite glow and 256-vehicle CPU sample

Same verified Apple Metal adapter, DPR and 396 + 192 stress scene:
| Pass | rAF FPS | p95 ms | p99 ms | max ms | >17.5ms | entity CPU mean ms | effects CPU mean ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline first | 59.60 | 16.7 | 16.8 | 33.3 | 1 | 0.24 | 0.37 |
| Active first | 60.00 | 16.7 | 16.8 | 16.8 | 0 | 0.25 | 0.36 |
| Active repeated | 60.00 | 16.8 | 16.8 | 16.8 | 0 | 0.20 | 0.31 |
| Baseline repeated | 60.00 | 16.8 | 16.8 | 16.8 | 0 | 0.19 | 0.32 |

Heap deltas +36.2, −70.2, +15.6, −11.3 MB across sequential arms. A separate
matched synthetic CPU-only update sample within the same hardware-backed
browser (256 game vehicles, 180 simulation updates) measured mean 0.009 ms
with no markers, 0.049 ms with 192 marker records active; p95 both 0.1 ms,
p99 0.1 vs 0.2 ms, max 0.1 vs 0.7 ms. The candidate adds approximately
0.04 ms per measured update of this isolated helper sample; clock granularity
limits interpretation. No claim of faster whole-game rendering or physical
M1 hardware acceptance.

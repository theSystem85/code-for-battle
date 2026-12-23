# Zippo combat and oil slicks

IMP-68b867fc5169434cb0c3c4eb42967307 and FEAT-ab812e8e21be481eb8d04867a3f084db

## Playing and testing

Use the shared Dev release saves E09591 (also linked from E09820), E09588 and E09590. They exercise normal restore including migration from the earlier unit configuration. The production artwork, Map C layers and fallback, Button B, Fire Department unlock, factory, explosion, voice alternatives, fire cue and shared ambience remain in place. No restricted audio or new external art is distributed.

- Select Zippo and click a distant enemy. Movement closes to five tiles. The turret tracks the target and the jet sweeps along its in-range route. Space fires in the turret direction under remote control. The ground menu still offers Flame Carpet. Drag and release to paint up to 24 cells. A successful burst costs one of twelve charges with an eight-second cooldown. Refill from an ammunition truck or factory. Removing the gunner prevents firing.
- First contact takes 240 simulation milliseconds, followed by one impact every 80 ms and a 420 ms tail. The jet uses a tapered core, overlapping environmental flame frames and three short additive light ellipses. The host resolves impacts independently of frame rate. Saves and snapshots preserve the remaining cooldown, sweep cursor, aim and pending cells. Schema 20 equips old Zippos. Normal attack commands and Flame Carpet retain their existing replay paths.
- Buildings and vegetation enter the normal fire system with normal growth, spread, damage multipliers and burnout. Open ground including oil receives one 20-second painted fire. Each four seconds its grade increases from 1 through 5. Damage is 2 HP per second per grade on painted ground. Each adjacent source adds 25% of its own direct damage, including diagonal sources. Normal fire wins on overlap. Fuel vehicles can carry a 4.5-second burn away from painted ground and ignite oil or vegetation.
- Classic AI builds fire protection once established or when fires appear. It fields a Fire Engine before a Zippo. Active enemy harvesters get an eight-tile targeting preference. The burst includes nearby ore or unlit footprints belonging to the target owner. On the next decision the AI skips burning targets even while they stand.
- Each observed loss of at least one HP rolls once until a leak starts. Chance is 25% divided by armor, capped at 100%. Unrated support vehicles use 0.5 and standard tanks use 1. Moving leaks double normal consumption. Stationary leaks drain 0.5% of tank capacity per game second. Every two seconds they renew the center and spill onto one of eight surrounding tiles in rotation, skipping blocked ground. Empty tanks stop spilling and full repair ends the leak.
- Settings → Runtime Config → Oil trail lifetime (seconds) controls new and refreshed unlit oil from 5 to 180 seconds, default 45. Existing expiry timestamps stay fixed. Lit oil uses the separate 4.5-second timer. Saved games and host snapshots include lifetime, idle progress and direction. Fire Engines can clear cold and burning oil. Expired markers cannot consume service resources.

## Regression coverage

Use npm run test:unit, npm run test, npm run lint, npm run test:e2e:smoke and npm run test:e2e:changed. Run the separate signaling check with npm run test:e2e:multiplayer:headless -- multiplayerFlareCarpet --timeout=45000.

- E09591, E09594, E09820, E09861 and E09862 cover attack orders, replay input, jet rendering, expiry, remote gunner, ammo and pursuit. E09593 checks guest authorization, replicated lifetime, fuel fire, painted fire and ammunition.
- E00298 covers closing Settings by touch after editing a numeric input. E09588, E09590, E09863 and E09864 exercise normal save loading, cleanup, three prepared pixel densities, paused animation, the settings control and restored spill progress. Unit coverage includes inverse armor rolls, depletion, obstacles, all grades, AI selection, route interpolation, multi-building sweeps, resupply and migration.
- E00240 follows the established ordinary navigation contract in specs/2026-12-22-ordinary-navigation.md and includes Zippo. Initial ordinary moves ignore mobile occupants. Attack and naval occupancy remain separate. E09820 compares fractional remaining milliseconds with numerical tolerance and still checks actual expiry.

## Cost and measurements

The maintenance pass observes health once per eligible unit per tick. At 256 units and 60 steps per second this is 15,360 observations per second. A fully active overlay checks up to 2,304 occupied and adjacent cells per step for 256 units, plus up to 192 × 8 marker neighbours. An idle leak probes at most eight neighbours per two seconds. The AI compares units and buildings once per specialist decision. Each launch samples at most 24 route nodes or an 11 × 11 neighbourhood. No added map scan.

U09874 checks foreground occlusion and E09863 measures the visible stroke at DPR 1, 2 and 3. Oil links are approximately one tread wide (4 logical pixels). The ground pass draws small oil flames and smoke before shadows, buildings and units. Baked trees and blocked terrain suppress both the stamp and any links to it. This leaves simulation, tile coverage and full-size environmental fire unchanged.

Oil uses three prebuilt 384 × 144 logical atlases at DPR 1, 2 and 3, totaling 3,096,576 RGBA bytes before browser overhead. One visible pool and up to four connecting drips per marker use cached sprites. Each visible jet draws at most seven flame samples and three light ellipses. Twelve five-tile jets at DPR 2 bound ellipse overdraw by 12 × 3 × 160 × 38 × 4 backing pixels per frame before elliptical clipping.

Reproduce on verified Apple Metal hardware with the same installed Chrome and settings on d698a5d9 and this revision.

```sh
export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
CFB_ZIPPO_VISUAL_HARDWARE_BENCHMARK=1 npx playwright test zippoFirePresentationPerformance --reporter=line
CFB_OIL_HARDWARE_BENCHMARK=1 npx playwright test oilTrailPerformance --reporter=line
```

Headless Chrome, ANGLE Metal Apple M5 Ultra, 1280 × 720, DPR 2, 150 animation intervals per pass. Paused scrolling scene with 396 fires plus 192 painted cells or 192 oil markers, half lit for oil. The added selected pass includes twelve firing tanks and grade-five painted cells. Times in ms, heap deltas in decimal MB.

| Scene | FPS | Mean | p95 | p99 | Max | Above 17.5 | Effects CPU | Entity CPU | Heap change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Painted before | 60.00 | 16.67 | 16.7 | 16.8 | 16.8 | 0 | 0.62 | 0.30 | -4.18 |
| Painted after | 60.00 | 16.67 | 16.7 | 16.8 | 16.8 | 0 | 0.43 | 0.25 | -70.57 |
| Painted repeat after | 60.00 | 16.67 | 16.7 | 16.8 | 16.8 | 0 | 0.38 | 0.19 | +20.23 |
| Selected jets after | 60.00 | 16.67 | 16.8 | 16.8 | 16.8 | 0 | 0.34 | 0.50 | -1.30 |
| Oil before | 60.00 | 16.67 | 16.7 | 16.8 | 16.8 | 0 | 0.49 | 0.27 | +18.88 |
| Oil after | 60.00 | 16.67 | 16.7 | 16.8 | 16.8 | 0 | 0.35 | 0.52 | -9.29 |
| Oil repeat after | 60.00 | 16.67 | 16.8 | 16.8 | 16.8 | 0 | 0.32 | 0.47 | -67.17 |

First traversal without the additional overlay averaged 59.6 FPS before with one long frame of 33.3–33.4 ms. The final painted control reached 60 FPS on first traversal. The final oil control averaged 59.21 FPS with one 49.9 ms cold interval. Repeated traversal averaged 60.0. In the revised painted test 94/150 active, 97/150 repeat and 89/150 selected intervals exceeded exactly 1000/60 ms, compared with 91/150 in the repeated control. Browser timestamps alternate around that threshold. The 256-unit oil CPU sample averaged 0.072 before and 0.074 after, p95 0.20 for both. It exercises marker updates and health observation, excluding active idle spills. Heap changes include collection. GPU timings and GC events were unavailable. Headless measurements do not certify presented 60 FPS during a full live battle with movement and water. That hardware check remains outstanding.

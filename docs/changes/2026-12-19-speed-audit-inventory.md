- [x] Add an on-demand follow-up batch for standard Playwright cases: `npm run test:e2e:speed-audit -- --batch E00105 E00279`. The no-argument batch still selects the flat/elevated Rocket Tank pair. There is no Nightly activation or default-speed change.
- **Aircraft delivery, E00279 (chromium):** compare actual air travel and ground arrival for the factory-built Apache and F-35, including positions, altitude, health, destination and parking assignment, at the same completed simulation tick.
- **Field servicing, E00105 (chromium-slow):** compare concurrent fuel/ammunition service activation and the relevant unit, facility and refill state at the first qualifying simulation tick.
- **Hospital travel, E00030 (chromium):** audit starts before the first game tick and compares AI destination, service admission and crew restoration with exact state. The original control showed an off-by-one starting phase; the ordinary case is unchanged.
- **Line of sight, E00016 (chromium):** compare the no-fire interval to tick 480, then remove the obstructions and compare exact damage, ammunition and position at the completed tick when both hits land. Audit-only seeded damage is necessary because the map seed alone does not seed ordinary single-player combat rolls.
- **Next candidate:** E00278 (streets and aircraft delivery) needs its interactive road edits pinned to the same simulation tick. Do not silently substitute synthetic production completion for a timed production test.
- **Not evidence for slider acceleration:** E00205, E00234 and E00255 manually step subsystems; E00214–E00217 force production completion while the loop is stopped. Save import/export E00102 has no clock-defined gameplay checkpoint. Preserve ordinary runs and keep unverified/network/render/audio cases at default speed.

| Local audit case | Equivalent state tick | 1× controls (s) | Native 5× (s) | Current disposition |
| --- | ---: | --- | ---: | --- |
| E00279 | 440 | 7.338 / 7.326 | 1.506 | Faster; review required |
| E00105 | 1 | 0.057 / 0.023 | 0.060 | Keep normal; no gain |
| E00030 | 829 | 13.834 / 13.844 | 2.925 | Faster; review required |
| E00016 | 503 | 8.436 / 8.461 | 2.103 | Faster with an audit-only RNG seed; review required |

These are sampled simulation intervals, not full CI wall-clock durations. A review-required result is not approval to speed up Nightly. Source receipts: aircraft and field servicing `bdc9b8f9`; hospital `222d2055`; line of sight `3e41e804`.

Spec: none (extension of the existing manual speed-audit fixture).

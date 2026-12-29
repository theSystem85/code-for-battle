# Tideglass

FEAT-0bc73cc0df9545619bd5c657e0170916 · [Story and objectives](../src/missions/tideglass.js) · [Local production book](../docs/tideglass-shots.md)

## Play

Save the current map before switching. In **Save/Load Game → Campaign · Tideglass**, choose an unlocked chapter. In portrait expand the bottom strip with ☰ and open Menu. **Find & play** centers a relevant place or vehicle and uses the tutorial highlight for the next applicable control. Open **Check log** to review work, receive a story update and unlock the next chapter. Checks use the current world, so wait for construction or repairs to finish. There is no countdown. Restart discards work in this chapter. Save under a new label to resume the map later. The chapter list starts fresh copies and always keeps earlier replays available.

Nell, a printer in Glassport, and her brother Kit, aboard the last island ferry, trace a stopped clock to an old community tide service. They need a fresh reading from the keeper and a way to share it before the ferry returns. The new district maps are separate assignments. Buildings and money do not carry across.

| Chapter | Required outcome | Practice |
| --- | --- | --- |
| 1 · The Last Bell | Ambulance at least three tiles from its start | Select, move, pan and recenter |
| 2 · Lamp Street | Finish a Power Plant | Queue and place near the yard |
| 3 · Silver Silt | Finish a Refinery and produce a Harvester | Observe automatic collection and income |
| 4 · A Broken Hand | Full Power Plant health | Wrench and repair cost |
| 5 · The Long Hose | Gas Station and Tanker Truck | Explore refueling the low-fuel ambulance |
| 6 · Names at Roll Call | Hospital and Ambulance | Read crew indicators and try a named save |
| 7 · Between Two Tides | Ambulance on the far bank, x ≥ 42 | Follow the street across the inlet |
| 8 · Borrowed Light | Three plants and positive power | Recover from a deficit |
| 9 · The Quiet Frequency | Research Center and positive power | Inspect ★ research and tutorial voice settings |
| 10 · A Clock for Everyone | Full receiver health, positive power and a Harvester | Inspect the nearby Spaceship Factory |

Practice activities are optional. No speech, research spending or orbital launch is required. The satellite is narrative. All three original built-ins remain in Save Games.

## Implementation and verification

Run `node scripts/generateTideglass.mjs` to regenerate the standard CFBZ worlds. Each uses the current schema and existing session ID, seed and one human party. Ordinary save imports and named saves pass through existing validation, migration and restoration. Only a matching campaign ID pair and one party select the exception to the usual two-party minimum. Device unlock count is separate from the world under `cfb.tideglass.completed.v1`. Replaying an earlier chapter cannot lower it. Imported progress is trusted locally. Session-only unlocks work if storage throws. No new schema fields, networking, authoritative commands, timers, AI plans, units, production paths or tech prerequisites. Existing simulation timing and save/replay handling apply. The log reads state on demand and records no simulation events. There are no new canvas layers or per-entity checks. Party normalization uses a scalar guard and a module-level chapter index, independent of entity count and DPR. Hardware acceptance remains pending.

The actual ten authored public missions are the reproducible worlds for this feature. No private, synthetic Dev-only or duplicate QA snapshot is needed. Use `npx vitest run tests/unit/missions/tideglass.test.js tests/unit/saveMigration.test.js`. For compiled checks run `CFB_LIVE_UPDATE=1 npm run build`, then `npm run preview -- --host 127.0.0.1 --port 4217 --strictPort`. With that server running use `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4217 PLAYWRIGHT_SKIP_WEB_SERVER=1 npx playwright test --workers=2 --reporter=line tests/e2e/tideglass.test.js tests/e2e/productionStartup.test.js`. Set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH to installed Chrome if necessary.

| Coverage | Stable IDs |
| --- | --- |
| Schema, footprints, initial goals, CFBZ and plain input, invalid progress, media | U99981, U99982, U99983, U99984 |
| Real desktop progression through ten maps, mobile restart, reload and unlock persistence, CFBZ and legacy import | E99981, E99982, E99983, E99984 |
| Existing compiled startup and legacy receipts | E15221, U99904 |

## Local media

FEAT-4c74b66c3fd5487aa1c6b5816900668c remains blocked on model selection and verified distribution rights. Each of the twenty [manifest entries](../src/missions/tideglassClips.json) has a matching 16-second script. The log uses a at opening and b on successful in-map review. Text is always present. Only a cleared entry requests its local file and exposes optional playback. Missing media never gates progression. Keep dialogue, ambience and spot effects isolated for the future edit. See the production book for continuity, captions and assembly. No model or media was installed or run.

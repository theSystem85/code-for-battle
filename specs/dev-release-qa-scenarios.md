# Dev release QA scenarios
TODO: FEAT-d822be2e2a5d416fbb84a10dfc8a9aaa

World-dependent browser tests for new graphics or UX features should start from a committed synthetic normal-save fixture if meaningful manual verification would otherwise require setup. Save-independent menus, settings, sidebar changes and other UI-only changes do not need a fixture. The Dev release index, archive and update digest display a button for each associated E2E scenario via stable TODO identifiers.

Generate the fixture using a new isolated test browser and the normal export flow. Compress the exact normal JSON export losslessly with `gzip -n -9`; store it under `tests/fixtures/dev-scenarios/<E2E-ID>.json.gz`, outside both `src/` and `public/`. `.gitattributes` marks these compressed binary files as generated test data, not source LOC; the existing `npm run count:locs` (`countLocs.js`) enumerates only `src/` and therefore excludes this directory without changes. Future source statistics must likewise exclude the fixture directory. The allowlisted manifest maps scenario IDs to TODO IDs. Multiple references reuse a single file; the build additionally deduplicates identical compressed bytes by SHA-256. Dev serves only manifest assets on the same origin; the loader fetches on demand, verifies the compressed bytes against their SHA-256, decompresses using the browser's native gzip stream and opens the normal loading-screen/save restoration flow. Loading requires explicit confirmation, does not insert a named fixture into Save Games, and must not overwrite any named save. Production/preview builds emit an empty scenario module and no scenario files, and Dev does not precache the fixture.

## Measured representative synthetic saves
Fresh browser-generated synthetic worlds, no personal saved games or credentials. All sizes below are bytes; comparison gzip uses Node zlib level 9 and Brotli quality 9.

| Map | JSON | JSON gzip | JSON Brotli | CFB2 gzip | CFB2 Brotli |
| --- | ---: | ---: | ---: | ---: | ---: |
| 64×64 rescue | 4,688,364 | 182,081 | 124,626 | 210,127 | 141,094 |
| 100×100 | 5,793,344 | 198,198 | 129,139 | 214,641 | 144,248 |
| 200×200 | 10,902,462 | 274,590 | 139,878 | 221,731 | 149,023 |

The exact selected fixture uses the normal JSON export and deterministic gzip command output of 182,428 bytes, SHA-256 `0b34d86ac686dbd1981b421ff1b0bc4d69bad844fe10bfb160b2d2c28eeee1b2`. It includes three synthetic friendly support units, two initial construction yards and the operational Hospital, Helipad and Power Plant; the source has empty automation records. Existing CFB2 compact format is not consistently smaller for these scenes. Brotli is smaller but gzip is natively streamable in the supported browser and avoids additional decoder dependency; no fixture content is embedded in the initial JS.

E08952 restores this exact normal save through its Release Notes button, checks cancel and confirm behavior, preserves a separately named synthetic save, then exercises the rescue queue, save/load and replay behavior. No tests are executed by the UI.

The other necessary new AGF scenes are independent synthetic 64×64 normal exports, E08953 at 182,545 bytes and E08954 at 182,565 bytes. Together all three gzip fixtures consume 547,538 bytes in the repository. E08954 uses a paved synthetic service area, curated in the serialized export before compression, avoiding terrain-decoration fixed occupancy that normal save restoration correctly rebuilds. Its exact compressed SHA-256 is `c6b101ec2a94e64593e5640335c0433c7fb9f4bcc163f712f50fa2efb43b1386`. No test-time terrain mutation is used. E08953/54 link to the AGF bug and shared QA feature, each E2E loads the same fixture from Release Notes. Existing unrelated historical browser tests are not retroactively converted. Active multiplayer sessions cannot be replaced by a test fixture.

E09225 reuses the exact E08952 save (same airborne rescue unit at tile 20,20 with initial heading zero and altitude 32), through an alias entry in the manifest, not another binary copy. The heading test applies its rendering sample sequence after restoring that world.

E09226 uses the exact normal synthetic save from its fire-engine test setup, including an owned burning building, an unburning owned building, an opposing burning building, a ready fire engine and station, and a paved service corridor. E2E starts by restoring the shared save, then selects the engine and validates the real cursor and extinguishing operation. It links to the existing fire-service cursor bug, not a duplicate feature record. Archive: 182,011 bytes; SHA-256 `116155b28844920a67ddd7ba4a4753eb1a8f8616297a68eb15f689ed5a4b5d3b`.

With E09227 (selected-only status bars), the active registry now has six E2E scenario links pointing to five unique gzip saves, totaling 911,809 bytes; E09225 aliases E08952.

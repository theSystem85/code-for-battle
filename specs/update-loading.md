# Update loading time

IMP-e4bb4bd188af45a6bcf46e104bb52804

Compare Workbox's exact revision keys against the current boot cache once. Fetch up to six missing keys concurrently. Count only expected keys and completed writes, preserve install failure propagation and leave activation to the existing client handoff. Keep the existing Workbox cache name so returning players can reuse previous installations.

For bulk sync, check up to eight revision headers at once and reuse the result when selecting missing files. Keep the separate readiness verification. Staged snapshots must remain independent of other tabs. Reuse an exact Workbox revision or a fingerprinted chunk URL, then check saved snapshot and offline revisions. Changed files must bypass the running worker's boot route.

## Reproduction

Run `npm run test:e2e:update-loading` with hardware acceleration, Chrome, and a visible desktop. The npm build updates the generated src/version.json. For comparison, copy scripts/performance/update-loading.mjs into a checkout of 616feaed, build with Vite and run `node scripts/performance/update-loading.mjs` there. Each trial uses a new browser context, a local production server, a real service worker with twelve older cursor SVGs, and a 100 ms delay per changed file. A fixed 64-tile map uses seed 41. The previous version is set to 0.120.157. The test requires the compact release panel and Generating the map text to appear together. The original shows version 0.120.158 and the updated build shows 0.120.159. Startup now constructs player danger maps once in src/game/gameOrchestrator.js. The benchmark checks the updated bytes, duplicate requests, and activation. It separately populates a bulk cache, marks one entry obsolete, and asserts exactly one asset fetch.

## Measurements on 2026-12-17

Headed Chrome on Apple M5 Ultra, ANGLE Metal, 1280 × 800. Times in milliseconds, in trial order.

| Measurement | Before | After | Median before → after |
| --- | --- | --- | --- |
| Loading screen shown to hidden, DOM markers | 3831, 3802, 3808 | 2976, 2978, 2981 | 3808 → 2978 |
| Update check inside that interval | 1359, 1351, 1349 | 491, 501, 488 | 1351 → 491 |
| World setup including terrain preparation | 833, 831, 827 | 836, 835, 856 | 831 → 836 |
| Separate 928-file bulk sync | 2738, 2755, 2788 | 74, 75, 110 | 2755 → 75 |

Both versions requested 12 changed cursors and one changed bulk file. Each game load recorded 267 local requests including ordinary game traffic. The bulk timing excludes initial population and subsequent offline readiness checks. Do not add it to visible time. The benchmark uses a controlled same-build worker transition. Results may differ on mobile, over a CDN, or when a newer build requires a document reload. This is a startup test and does not establish gameplay FPS.

Follow-up IMP-315cfa7a4dae49049d98f8bdfe2b965c covers stable-name sprite sheet requests across deployments and iOS verification.

PERF-b425e21f769a49b5ae449c7d44aa74dd tracks map preparation separately. This sample showed no measurable map speedup.

Audit evidence: [Qwen batch 4](../docs/spec-audit-qwen-batch4.md) row 6 sampled the single revision-key comparison, six-way concurrency, completed-write counting and the eight-header bulk check against `src/pwa/sw.js` (`reportPrecacheProgress`), `src/pwa/offlineAssetDownload.js` and `scripts/performance/update-loading.mjs` at commit `9501dfcbee05237a753df191861a0e9a4018848d`. Status: partial. Open findings: the boot-route bypass and readiness-reuse claims were not traced; the e2e script requires headed Chrome on non-software GPU and was not executed; the 2026-12-17 measurements remain historical claims. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed.

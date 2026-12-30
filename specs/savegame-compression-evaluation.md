# Lossless save compression evaluation

Local experiment on base `df1a43c0`. Adoption awaits Patrick's decision. No runtime import, default change, migration, new dependency, release entry, push or deployment.

**Recommendation** — Offer a versioned gzip wrapper over the exact selected export bytes first. The default 100×100 download went from 5,479,524 to 237,420 bytes, **95.67% smaller**. Legacy JSON on that map fell from 5,774,330 to 210,770 bytes. Neither inner format always wins. Wrapping either avoids reinterpreting state. Keep the existing compressed QA assets as they are unless a common packaging format is worth a migration.

## What occupies the space

- [saveGame.js](../src/saveGame.js) builds a snapshot with a stringified state. Download Save bypasses storage. The default is UTF-8 CFB2 text in a .cfb file. Debug .json uses pretty outer JSON with the escaped state string. Exporting an existing entry normalizes it through the current decoder. Import reads file text, dispatches compact, JSON or replay, normalizes saves and persists CFB2. [saveFormat.js](../src/saveFormat.js) also reads legacy compact JSON marked `code-for-battle-save`. Compact version 2 and game schema 30 are independent.
- CFB2 uses tables, custom nested values, escaping and tile palette runs. It has no general byte compression. The gameState data row alone measured 5,105,346 / 5,105,348 / 5,105,351 bytes at 64 / 100 / 160. In corresponding JSON, re-stringifying just mapTopologySheets yielded 3,356,599 bytes each, and mapTileState yielded 786,202 / 1,629,697 / 3,851,271 bytes before outer escaping. Repeated sheet metadata explains a large fixed cost. Tiles grow with area. Keep both intact. The legacy compact writer handles some map keys specially, so transcoding old JSON through it would be inappropriate for byte preservation.
- Named saves synchronously encode into the string cache of [indexedDbStorage.js](../src/storage/indexedDbStorage.js), with asynchronous writes and a legacy storage path. Periodic checkpoints already use a worker or cooperative encoder. [Dev scenarios](../src/ui/releaseScenarios.js) and [resume transfer](../src/network/resumeWorldTransfer.js) separately use gzip. None of these paths was changed.
- Inventory from tracked files and [mission registry](../src/missions/index.js) includes mission_01.js, mission_full_base_test.js and mission_demo.js. All lack state.schemaVersion and load as schema 1. Rows below use UTF-8 JSON.stringify of the entire exported mission object including metadata and original state string. JS source and locale files stay intact. The 13 tests/fixtures/dev-scenarios/*.json.gz files listed below have schema 19 and a separate manifest. No tracked .cfb downloads found. Browser storage setup, locale JSON and the landing .cfbl automation script are outside the save corpus.

## Chrome measurements

macOS, Apple M5 Ultra reported by System Information, installed headless Google Chrome 159.0.8154.113, local Vite, one worker, isolated contexts. No personal saves. E99902 pauses ordinary seed 41 maps, takes both actual Download Save downloads before reload, reads their files, and routes the bytes back to the same browser locally. E99901 uses the repository corpus. Each row runs one warm-up then five serial pack/unpack pairs. Times are median wall milliseconds from performance.now() including Blob creation, hashing and stream work. They exclude comparison, game serialization, browser transfer, storage and rendering. Sizes use Blob.size, MiB = bytes / 1,048,576, factor = input / output. Output includes 41 bytes beyond the gzip stream. Timestamps and generated state can vary across runs.

Every pair compared every output byte to input. All six restored downloads went through importSaveGameFromFile as Files. Complete returned state strings and labels matched direct legacy decode. loadGame restored deliberately changed money and matched the seed after waiting for preparation. The map height assertion uses the decoded snapshot. This checks real loading without claiming exhaustive post-load behavior, persistent restart or a UI file-picker test. Historical scenarios and missions were tested at the byte boundary only.

| Input | Bytes | Wrapped bytes | MiB | Wrapped MiB | Factor | % smaller | Pack ms | Unpack ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 64 compact v30 | 5435434 | 234549 | 5.184 | 0.224 | 23.17 | 95.68 | 18.9 | 7.4 |
| 64 json v30 | 4750291 | 198174 | 4.530 | 0.189 | 23.97 | 95.83 | 18.8 | 4.9 |
| 100 compact v30 | 5479524 | 237420 | 5.226 | 0.226 | 23.08 | 95.67 | 19.2 | 6.4 |
| 100 json v30 | 5774330 | 210770 | 5.507 | 0.201 | 27.40 | 96.35 | 22.0 | 6.7 |
| 160 compact v30 | 5554470 | 242703 | 5.297 | 0.231 | 22.89 | 95.63 | 19.0 | 6.5 |
| 160 json v30 | 8471002 | 247696 | 8.079 | 0.236 | 34.20 | 97.08 | 27.5 | 6.1 |
| Mission_01 | 118239 | 3101 | 0.113 | 0.003 | 38.13 | 97.38 | 0.6 | 0.5 |
| Full_Base_Test | 119169 | 4740 | 0.114 | 0.005 | 25.14 | 96.02 | 0.5 | 0.5 |
| demo | 785545 | 12401 | 0.749 | 0.012 | 63.35 | 98.42 | 1.7 | 0.8 |
| E08952 | 4688364 | 194742 | 4.471 | 0.186 | 24.07 | 95.85 | 13.8 | 4.2 |
| E08952.gz | 182428 | 178197 | 0.174 | 0.170 | 1.02 | 2.32 | 2.6 | 3.0 |
| E08953 | 4694644 | 194864 | 4.477 | 0.186 | 24.09 | 95.85 | 13.7 | 3.9 |
| E08953.gz | 182545 | 178285 | 0.174 | 0.170 | 1.02 | 2.33 | 2.6 | 2.7 |
| E08954 | 4695663 | 194877 | 4.478 | 0.186 | 24.10 | 95.85 | 13.7 | 4.3 |
| E08954.gz | 182565 | 178331 | 0.174 | 0.170 | 1.02 | 2.32 | 2.7 | 3.1 |
| E09226 | 4686774 | 194412 | 4.470 | 0.185 | 24.11 | 95.85 | 14.1 | 4.8 |
| E09226.gz | 182011 | 177711 | 0.174 | 0.169 | 1.02 | 2.36 | 2.7 | 2.6 |
| E09227 | 4689221 | 194646 | 4.472 | 0.186 | 24.09 | 95.85 | 13.8 | 4.8 |
| E09227.gz | 182260 | 178108 | 0.174 | 0.170 | 1.02 | 2.28 | 2.9 | 3.0 |
| E09230 | 4728438 | 196055 | 4.509 | 0.187 | 24.12 | 95.85 | 13.8 | 4.1 |
| E09230.gz | 183349 | 178245 | 0.175 | 0.170 | 1.03 | 2.78 | 2.6 | 2.8 |
| E09236 | 6669762 | 229139 | 6.361 | 0.219 | 29.11 | 96.56 | 17.3 | 5.1 |
| E09236.gz | 229098 | 220570 | 0.218 | 0.210 | 1.04 | 3.72 | 3.3 | 3.4 |
| E09276 | 5884560 | 213574 | 5.612 | 0.204 | 27.55 | 96.37 | 16.0 | 4.8 |
| E09276.gz | 213533 | 206653 | 0.204 | 0.197 | 1.03 | 3.22 | 3.1 | 3.1 |
| E09277 | 5731027 | 204240 | 5.466 | 0.195 | 28.06 | 96.44 | 15.3 | 4.5 |
| E09277.gz | 204199 | 196748 | 0.195 | 0.188 | 1.04 | 3.65 | 3.2 | 3.4 |
| E09587 | 4713638 | 195667 | 4.495 | 0.187 | 24.09 | 95.85 | 13.9 | 4.4 |
| E09587.gz | 182865 | 178536 | 0.174 | 0.170 | 1.02 | 2.37 | 2.7 | 2.9 |
| E09588 | 4700815 | 195568 | 4.483 | 0.187 | 24.04 | 95.84 | 13.6 | 4.0 |
| E09588.gz | 195527 | 190772 | 0.186 | 0.182 | 1.02 | 2.43 | 2.9 | 3.2 |
| E09590 | 4700721 | 195541 | 4.483 | 0.186 | 24.04 | 95.84 | 14.2 | 4.2 |
| E09590.gz | 195500 | 190761 | 0.186 | 0.182 | 1.02 | 2.42 | 2.9 | 3.3 |
| E09591 | 4703741 | 195851 | 4.486 | 0.187 | 24.02 | 95.84 | 13.9 | 4.1 |
| E09591.gz | 195810 | 191058 | 0.187 | 0.182 | 1.02 | 2.43 | 2.9 | 2.9 |

Bare E IDs measure the exact gunzipped JSON. The .gz rows wrap the already compressed tracked files. For E09236, the 96.56% gain applies to 6,669,762 decoded bytes. The existing 229,098-byte asset is already 41 bytes smaller than wrapping that JSON. Compressing the existing asset again saves only 3.72%. DEFLATE already removed most repetition. Different encoders and settings can produce different sizes, and another layer can even increase size. No double compression is recommended.

## Container and limits

[Experiment](../tests/experiments/saveEnvelope.js) accepts a nonempty Blob. CFBZ ASCII magic, one version byte (1), a big-endian unsigned 32-bit original length, a native gzip stream and a 32-byte SHA-256 digest of header plus compressed data. Inner format markers, whitespace, unknown fields, Unicode, numeric spellings and metadata survive unchanged. The outer filename and OS file attributes are outside the payload. No parse/rewrite, procedural regeneration or field filtering occurs in the codec.

Reject unknown versions, bad magic, invalid lengths, digest mismatches and invalid gzip. Cap incoming container at 65 MiB and declared output at 64 MiB before allocation. Feed 8 KiB slices to inflation, check every emitted chunk before copying and require exact completion. Limits bound accepted data, not peak process memory. Hashing, stream buffers, output and Blob copies can coexist. The digest detects accidents and provides no authentication. Intentionally valid envelopes can carry arbitrary data. Before adoption validate the inner format, schema, nesting, map dimensions and expansion counts independently before any write or game mutation. Never retry a damaged recognized wrapper as a legacy file. Keep legacy export available for larger saves and establish real worst-case limits before switching defaults.

## Adoption and rollback proposal

1. After approval, add a read-first adapter for file input, drag/drop, editor, missions and scenario loaders. Inspect magic before file.text(), unwrap once, then use established format detection and migrations. Retain compact v1, CFB2, plain JSON and replay routing. Publish the reader before introducing an optional .cfbz writer. Keep both historical exporters and provide exact unwrapping for older clients. Keep the existing default until compatibility is proven.
2. Feature-detect Blob streams, gzip in both directions and secure-context Web Crypto using an offline round trip. Test physical iPadOS 16 WKWebView, Safari, Android WebView and desktop browsers including offline PWA and native file share. None of those targets beyond desktop Chrome was tested. Do not assume support across 16.x. If unavailable, keep legacy writes and use an audited bundled offline fallback or a native bridge before requiring compressed reads. No CDN. Test cancellation, bad files, quota pressure, peak memory, save completion before suspension and user activation for downloads. Measure end-to-end latency on device. The added encode time alone can exceed one frame. Use a worker, ordered generations and explicit awaited completion. Avoid delaying unload checkpoints or racing newer writes.
3. Treat IndexedDB separately. Use a versioned binary Blob/ArrayBuffer store with a small metadata index and explicit async reads. Existing String coercion would damage binary. Base64 requires 4 × ceil(bytes / 3) characters, adding about one third before string overhead. Preserve synchronous listing/cache contracts and recovery, resume bindings and hashes over original bytes. Copy on successful read or next save only after approval. Verify read-back byte equality in a staged record before atomic promotion. Keep the old record and fail safely on quota or interruption.
4. Freeze an inventory and byte hashes of all three complete mission objects and all 13 original and decoded scenarios above, plus any new fixtures at adoption. Generate sidecars in staging without running state migrations. Preserve IDs, metadata, ordering, locales and exact state strings. Prefer retaining existing .json.gz assets behind dual readers. If standardizing all files, wrap their exact decoded bytes once, archive originals, and update manifest hashes, paths, build validation, offline inclusion, dev-only serving and E2E consumers together. Require byte and metadata comparisons for every item, legacy versus new loader state equivalence after normal schema migration, playable mission loads, scenario regressions and production exclusion checks. Preserve legacy test inputs to guard backward compatibility. No schema bump for wrapping alone.
5. Roll back by disabling writes first, keeping the dual reader and exact extraction tool available. Restore original asset references and manifests, verify original hashes, and revert the storage pointer after recovering any newer saves from their verified inner bytes. Never discard newer records or require users to regenerate maps.

## Reproduction and verification

Run from the root with existing dependencies, Node 26.15.0 and local Chrome. The runner option avoids temporary config writes through the linked node_modules. E2E is opt-in. The application never imports the experiment.

```sh
node_modules/.bin/vitest run tests/unit/saveEnvelope.test.js --configLoader runner
CFB_SAVE_EXPERIMENT=1 \
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
PLAYWRIGHT_BASE_URL=http://localhost:5289 \
PLAYWRIGHT_WEB_SERVER_COMMAND='VITE_HEADLESS_E2E_MUTE_AUDIO=1 npm run dev -- --port 5289 --strictPort' \
node_modules/.bin/playwright test tests/e2e/saveEnvelope.test.js --workers=1 --reporter=list
npm run test:unit -- --configLoader runner
npm run lint:fix:changed
node_modules/.bin/eslint tests/experiments/*.js tests/e2e/saveEnvelope.test.js tests/unit/saveEnvelope.test.js
npm run lint
npm run test:ids
```

U99901–U99903 passed (focused run 0.74 s). E99901–E99902 passed (46.2 s including server lifecycle). All five IDs were unused. Changed-file lint and direct ESLint passed. Full unit run took 32.51 s with 7,080 passing and 22 failing. Removing experiment code from discovery reproduced the identical 22 failures with 7,077 passing in 30.94 s. Affected suites were advancedResearchBuildings, commandSync, enemyPowerDisplay, inputHandler, oilTrails, preparedSpriteImageRenderers, terrainWarmQueue and testIds. Both runs also reported two remoteControlState exceptions. Only the candidate run reported an additional deviceLifecycle timer exception in inputHandler. Full lint failed in both runs on the missing final newline in quadcopterWaitAttack.test.js. Separate ID checks flagged the same three dynamic titles in ordinaryServiceCompletionMatrix and serviceApproachStopping. No existing tests or runtime files were edited to address these unrelated issues.

Dev deployment and frame performance acceptance remain unverified. This storage-only experiment has no simulation, rendering, AI, controls, multiplayer or gameplay schema changes. No GPU or frame benchmark was performed.

## Work log

Codex using GPT-6. Measured local work through report completion on 2026-12-28 from 23:03:55 to 23:09:44 UTC (5m 49s). Approximately 310 seconds of direct investigation, implementation, verification and reporting, about 35 seconds waiting on tools. Browser and suite runs overlapped other work and are counted once. Local commit bookkeeping follows this interval. Dev verification pending by design.

Audit evidence: [Qwen batch 9](../docs/spec-audit-qwen-batch9.md) row 13 sampled the container and rejection clauses against `src/saveEnvelope.js` (CFBZ magic, 64 MiB output cap, SHA-256 digest, inflation overflow guard) and U99901–U99903 at commit `f4302bc6dd6bc25ddb573f0d83dee5eee3affcf4`. Status: partial — the rejection and inflation-enforcement assertions were inspected (source only). This document is a stale evaluation snapshot: the envelope is now runtime code imported by `src/saveGame.js` (download wrapping), `src/ui/saveOverview.js`, `src/ui/saveEditorFormat.js`, `src/ui/releaseScenarios.js` and `src/missions/decodeMission.js`, and the `tests/experiments/saveEnvelope.js` path no longer exists. Recorded; this evaluation prose was not rewritten. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report.

# CFB ordinary specification audit — batch 4 (Qwen)

Base SHA observed: `9501dfcbee05237a753df191861a0e9a4018848d` (branch
`agent/cfb-spec-audit-qwen-04`, worktree checkout). Batch 1
[docs/spec-audit-qwen-batch1.md](spec-audit-qwen-batch1.md) reviewed 33
requirements at `c088e34c`; batch 2
[docs/spec-audit-qwen-batch2.md](spec-audit-qwen-batch2.md) reviewed 23
requirements at `bb00b65e`; batch 3
[docs/spec-audit-qwen-batch3.md](spec-audit-qwen-batch3.md) re-verified the
batch-2 references at `11a71a7b` and sampled 8 further specs, deferring their
evidence-link paragraphs to a later batch. Their reconciled claims are not
repeated here. This batch (a) adds the deferred short, non-normative evidence
links to the eight batch-3 specs, and (b) samples 10 ordinary user-facing
update-reliability and app-shell specs.

Method: read-only source and test-source inspection with `git`, `grep`, file
reads and one `git diff --stat` at the base SHA above. **No tests were
executed in this session; every test citation is source evidence only and no
pass is claimed.** No runtime, browser, performance, hardware, lint or build
commands were made. No TODO records were read or changed; canonical IDs cited
inside the specs below were recorded but not validated against the backlog.
Scope exclusions per the batch order: no combat, weapon-specific, AI
control/targeting, attack-drone, missile or automation-actions inspection;
spec 108 was audited only for its documentation landing/release UI, not its
automation grammar or actions. Line numbers refer to the base SHA.

Statuses: **source-aligned** = written requirement matches observed code and
relevant test-assertion evidence exists; **partial** = some of the requirement
path is unspecified, untested, stale in the spec or not inspected;
**spec-gap** = spec prose contradicts or overreaches the shipped code;
**unverified** = available evidence cannot settle it. Claims whose behavior or
relevant assertion was not inspected are recorded as partial.

## Batch-3 evidence links (deferred item, now landed)

`git diff --stat 11a71a7b..9501dfcb` touches only `benchmark/`, `docs/` and
`specs/` Markdown: no source or test file referenced by the batch-3 table
changed since `11a71a7b`, so the batch-3 snapshot keeps its line numbers
valid and its references were not re-derived. A short non-normative "Audit
evidence" paragraph was appended to each of the eight batch-3 specs stating
the sampled row, both base commits, the row's recorded status and the
no-tests/no-manual-QA limits. No row was re-scored; partial rows stay
partial:

- `specs/072-game-performance-monitor.md` (row 1, partial)
- `specs/069-rendering-preparation-contracts.md` (row 2, partial)
- `specs/082-terrain-source-webp.md` (row 3, source-aligned)
- `specs/080-terraced-cliff-rendering.md` (row 4, partial)
- `specs/terrain-cache-recovery.md` (row 5, partial)
- `specs/terrain-preview.md` (row 6, partial)
- `specs/terrain-intersections.md` (row 7, partial)
- `specs/player-driven-tutorial.md` (row 8, partial)

## New sample — 10 update-reliability / app-shell specs

| # | Spec requirement (sampled) | Source evidence (path:symbol:line) | Test evidence (path / ID, assertion level, source only) | Status | Findings / limitations |
|---|---|---|---|---|---|
| 1 | 119-startup-update-digest: small startup entry checks/waits/activates worker updates before importing game systems, reload-loop guard, offline/failure/timeout fallbacks; versioned release-note JSON with skipped-release comparison; loader highlight pacing with a 10 s fallback; storage failures never block startup (none) | `src/startup.js`:28–47 (game import deferred until update preflight completes; `installSessionErrorReport()` before game), `src/pwa/startupUpdate.js`:28 (`UPDATE_RELOAD_GUARD`), :74–99 (bounded register/update/install/activate, forced-offline and first-install guards), `src/pwa/sw.js`:112 (never skipWaiting on install), `src/ui/releaseDigest.js`:84–100 (`completeBoot`), `src/ui/loadingScreen.js`:19 (`|| 10000` fallback) | `tests/unit/startupUpdate.test.js` U04205 (activate + reload before startup), U04206 (update found during check), U04207 (offline/unchanged/registration-failure startup), U04208 (no repeated reload), U04209 (bounded stalled install), U04210 (first install is not an update), U07446–U07447; `tests/unit/releaseDigest.test.js` U03640 (skipped releases, excludes previous/future), U03641 (features priority), U03643 (shared component), U03644 (duration + manual diff), U03645 (storage denied), U05251; `tests/unit/loadingReleaseDigest.test.js` U02378–U02379 | partial | Spec says the loader "stores that device's last duration locally"; `completeBoot` actually stores the **average of the last five** successful boots (`releaseDigest.js`:91–94, asserted by U05251 "rolling average of five successful boots"). Wording drift recorded; no explicit superseding acceptance found, spec not weakened. The "Verified in the managed environment" paragraphs are historical claims, not re-run |
| 2 | background-game-update-handoff: seamless updates off by default, one-use preserved frame bound to the target commit, duplicate clicks ignored, isolated staging cache, multiplayer deferral, failed startup keeps the battlefield and offers ordinary reload (none) | `src/pwa/updateHandoff.js`:60 (45 s idle abort), `src/pwa/seamlessUpdateSettings.js`, `src/pwa/stagedUpdateRequest.js`, `src/pwa/updateRecovery.js`, `src/pwa/sw.js`:39–45 (staged navigation match via `cfb-shell` commit parameter) | `tests/unit/updateHandoff.test.js` U06998 (simulation runs through download, duplicate clicks rejected, save only after pausing), U07000 (human join defers without pausing/saving), U07001 (every manifest file in an isolated cache), U07002 (foreign deploy manifest rejected), U07014 (default ordinary saved reload), U07015 (actions hidden immediately + top bar), U07056–U07057; `tests/unit/seamlessUpdateSettings.test.js` U07177 (explicit opt-in); `tests/unit/stagedUpdateRecovery.test.js` U07011–U07013; `tests/e2e/backgroundUpdateHandoff.test.js` E00238 (download while playing, frozen battlefield across restart, save restored, manual reload intact), E00239 (startup error → ordinary reload recovery), E00245 | partial | Core handoff requirements match code and behavior-level assertions. The "regression coverage includes all three navigation cache modes" claim was only partially traced (U07012 covers ordinary navigation; the `no-cache`/`reload` classification claim was not traced per mode). "Recorded validation" paragraphs are historical claims; hardware GPU/Safari acceptance stays pending per the spec itself |
| 3 | verified-live-update: identical core/schema/static-signature gate, integrity checks with same-origin preloads, failed check keeps old commit and offers recovery, peer join defers, 45 s staging abort, no live schema conversion (IMP-a47b059d3c7f4de3a9648a7faad01119 quoted in spec) | `src/pwa/liveUpdate.js`:367 (identity recheck after imports settle, before atomic swap), `src/pwa/liveSwapScheduler.js`, `src/pwa/liveModuleRegistry.js`, `src/pwa/swappable/updateNotice.js`, `src/pwa/updateHandoff.js`:60 (45 s abort) | `tests/unit/liveUpdate.test.js` U98971 (external stylesheet rejected before link insertion), U98972 (later compatible deploy supersedes failed preparation, no stale consent, no reload), U98975 (changed static assets require checkpoint); `tests/unit/liveSwapScheduler.test.js` U98973 (missing compiled-dependency integrity refused before import), U98974 (cleanup of rejected activation even when disposal throws); `tests/e2e/compiledUpgrade.test.js` E99951–E99955 and E98971–E98976 all present with behavior-level titles (slow install, notice+CSS swap under continuous play, deploy change during imports, invalid staged shell stays playable and retries, paused stays paused, consecutive swaps retain game/canvas, interrupted download discards styles, corrupt module never executes, peer join defers, activation rejection restores, future schema requires consent) | source-aligned | Sampled assertions confirm the rejection/recovery/deferral behaviors at source level. The "Earlier two-build Chrome results" and "Revision 3 local evidence" measurement paragraphs are historical claims and were not re-run; the compiled reproduction script was not executed; native/Safari/hardware acceptance remains pending per the spec itself |
| 4 | dev-release-descriptions: every release entry requires a nonempty description; uncategorized Dev deployments keep a verified-commit description; 27 empty historical records backfilled; Index/Releases/digest display consistently without empty categories or zero counts (none) | `scripts/dev-release-descriptions.mjs`:4 (frozen `historicalDeploymentDescriptions`), :37 (`fillMissingDeploymentDescriptions`), `src/ui/releaseDigest.js` (shared digest) | `tests/unit/devReleaseDescriptions.test.js` U11200 (backfills all 27 known empty records), U11201 (preserves categorized descriptions and TODO links, drops blank rows), U11202 (future deployments use the verified commit subject or a truthful fallback), U11203 (index, full archive and compact loading digest without zero counts), U11204 (no invented categories) | source-aligned | Every spec claim has a matching assertion. The batch index already records this area as Covered (#1415); no deployment was queried and the frozen history table's individual summaries were not audited line by line |
| 5 | release-notes-dialog: merged `releaseEntries` data shared with the digests, keyboard-accessible Index/Releases tabs, stable local anchors, index selection switches to Releases and scrolls into view, close on control/backdrop/Escape, focus containment and restore; archive DOM built once during deferred UI startup with no loop work (none) | `src/ui/releaseNotes.js`:1–2 (imports `createReleaseDigest`/`releaseHistoryEntries` from `releaseDigest.js`), :227 (backdrop click closes), :230 (Escape), :239–240 (focus trap), :186 (`returnFocus`), `index.html`:2589–2596 (`role="dialog"`, `aria-modal`, tablist), `src/game/gameOrchestrator.js`:1007–1015 (`initReleaseNotes` inside `setupDeferredStartupTasks`/`scheduleAfterNextPaint`) | `tests/unit/releaseNotes.test.js` U06995 (semantic-version ordering, stable anchors `release-<ver>[-<cat>-<n>]`), U06996 (shares the digest renderer, indexes every release entry, per-category anchors), U06997 (open/close aria state, index link switches to Releases, focus restored to the trigger button) | partial | Performance acceptance says the archive DOM "is built once during deferred UI startup", but U06997 asserts both panels are empty until first open — content is built lazily on open while only the binding is deferred. Wording drift recorded, spec not weakened. Escape/backdrop close paths exist in code but U06997 asserts only the close-control path; "responsive modal" CSS was not traced |
| 6 | update-loading: compare Workbox exact revision keys against the boot cache once, fetch up to six missing keys concurrently, count only expected keys and completed writes, preserve install-failure propagation and leave activation to the client handoff, keep the Workbox cache name; bulk sync checks up to eight revision headers at once (IMP-e4bb4bd188af45a6bcf46e104bb52804 quoted in spec) | `src/pwa/sw.js`:79–108 (`reportPrecacheProgress`: opens the boot cache once, filters exact keys, `Math.min(6, pending.length)` concurrent downloads, `done++` only after `handleAll` resolves, install `waitUntil` preserves failure propagation), :82 (reuses `boot.strategy.cacheName`), `src/pwa/offlineAssetDownload.js`:76–77 (8-key revision-header inspection chunks), `scripts/performance/update-loading.mjs` (assertions: 12 old cursor revisions, updated bytes, no duplicate requests, no waiting worker after activation, obsolete-asset rejection, bulk delta `changed === 1`; hardware-GPU gate :29–30), `package.json`:52 (`test:e2e:update-loading`) | `tests/unit/offlineMode.test.js`:528–530 (structural: install handler wires `reportPrecacheProgress`, regex on the sw.js source, not behavior); `tests/unit/updateWorker.test.js` U99951–U99954 cover `activateWaitingServiceWorker`, the separate client-handoff path | partial | Core precache-progress and bulk-chunk mechanics traced and consistent with the spec prose. "Changed files must bypass the running worker's boot route" and the reused readiness verification were not traced; the 2026-12-17 measurement table is a historical single-run claim; the e2e script requires headed Chrome on non-software GPU and was not executed |
| 7 | browser-error-report: sidebar button after About the Game, capture before game initialization, up to two error sessions with 80 entries each, consecutive-entry counts, 24-event document/visibility/loading timeline, IndexedDB persistence, report context snapshot (FEAT-64a941a2…/IMP-d696109c… quoted in spec) | `src/pwa/sessionErrors.js`:4 (`MAX_ERRORS = 80`), :6 (`MAX_TIMELINE_EVENTS = 24`), :58–73 (IndexedDB `cfb-session-errors`, `previous` + `latest` sessions), :108–120 (`console.error` and `unhandledrejection` hooks), :128 (loading-screen milestone events), `src/startup.js`:1/:32 (`installSessionErrorReport()` before game import), `index.html`:1326 (sidebar button) | `tests/e2e/browserErrorReport.test.js` E00303 (@smoke: Safari-style rejection message and stack preserved across reload, loading-screen timeline entries, session context line with loading phase/frame/renderer/terrain bytes/Swipe-to-Code state, navigation type) | partial | Spec places the button "after **About the Game**"; no "About the Game" element exists anywhere in the repository at the base SHA — the button is the last bottom-sidebar item after the landing link. Stale placement wording recorded as a finding; spec not weakened. The two-session/80-entry caps exist as constants but no inspected assertion covers the caps themselves; no unit test file for `sessionErrors` was found |
| 8 | capacitor: bundled local-only shell (no .env, no remote fonts, no manifest/SW/update check/live polling), icon generation from the favicon, min API 24/target 36, background pause semantics, offline shell boundaries (none) | `vite.native.config.js`:13–17 (`envDir: false`, `envPrefix: []`, `CFB_BUNDLED`), :41 (strips remote font links and manifest), `scripts/native-assets.mjs`:26–41 (Sharp generates launcher slots from `public/favicon-512x512.png`), `android/variables.gradle`:2/:4 (`minSdkVersion = 24`, `targetSdkVersion = 36`, matches the spec table) | `tests/unit/nativeAssets.test.js` U98420 (four local Rajdhani faces + OFL license), U98421 (launcher art from favicon); `tests/unit/nativeShell.test.js` U99825 (containers restricted to bundled game and secure local origins), U99826 (offline play only in native shell without changing saved preferences), U99827 (pauses once on background, never toggles a paused match on return); `tests/e2e/nativeShell.test.js` E99821 (bundled startup hides offline controls and multiplayer, no SW registrations, no `/build-info.json` or `/sw.js` requests), E98412 (portrait layout), E98420 (bundled fonts offline) | partial | Matches the batch index's prior Unverified classification: packaging and shell-boundary evidence cannot certify installed offline startup on a device. Gradle 8.14.3 / Xcode 26+ / Node 26.15.0 toolchain claims were not verified; the iOS Swift package pins were not inspected; the "First physical iOS qualification" paragraph is a historical claim |
| 9 | 017-startup-map-initialization-bugfix: destructive `mapGrid`/`factories` clear-and-push sync removed from the startup/reset paths; random map present on load, at least one factory, no immediate DEFEAT, multiplayer regeneration non-empty (none) | `src/game/gameOrchestrator.js`:843 (`setupGameWorld`), :1618 (`resetGameWithNewMap`), :1751 (`resetGame`), :1977 (`regenerateMapForClient`), :1973–1975 (`gameState.mapGrid`/`gameState.factories` assigned to the module arrays); repo-wide grep finds no `push(...mapGrid)`/`push(...factories)` destructive sync left in `src/` (remaining `factories.length = 0` sites are intentional regeneration followed by `initFactories`) | `tests/integration/browserConsoleSmoke.test.js`:101–102 (`window.gameInstance` truthy, zero startup failures); `tests/e2e/integratedStartupSheets.test.js` E00053 (map generated with `cities > 0` after persisted sheets apply) | partial | The fix intent is preserved in code, but the spec still attributes the logic to `src/main.js`, which no longer contains these functions after the module split (batch-3 notes `b841c4c5a`) — stale attribution recorded. The spec has no Verification section; no test found asserting "no immediate DEFEAT" or non-empty multiplayer client regeneration, so acceptance criteria 3–4 lack behavior-level test evidence |
| 10 | 108-automation-documentation-landing-and-release (documentation landing/release UI scope only): Automation section/nav in EN/DE landing, four genuine WebP screenshots (desktop DAV, desktop ATV, phone portrait, defence), reachable guide links, release evidence recorded (none) | `src/landing/landingContent.js`:12 (`'automation'` section), `src/landing/en.html`:49/:180+ and `de.html`:49/:180+ (nav anchor and section with identical structure), `src/landing/locales/en.json`+`de.json` (automation keys), `public/images/landing/automation/` (buttons-desktop.webp, cfbl-desktop.webp, cfbl-phone.webp, defence-live.webp plus defence-status.json and source-fixture.cfbl), `docs/automation-release-evidence.md` present as referenced by the spec status line | No landing-section test cited by the spec within this scope; existing landing suites were not inspected for automation-specific assertions in this pass | partial | The four required screenshot subjects map to existing WebP files, but quality-85 encoding, provenance metadata contents and deployed-site link reachability were not verified; EN/DE equivalence was spot-checked only at section/nav level; automation grammar/actions, CFBL reference content and cross-package automation behavior are explicitly out of this batch's scope; the release-evidence document was confirmed to exist but not audited |

## Sample counts and notes

- New specs sampled: **10 rows across 10 specs**. Status totals:
  **source-aligned 2** (rows 3–4), partial 8, spec-gap 0, unverified 0.
  Source alignment is source-and-assertion inspection, not manual QA.
- Evidence links added to the eight batch-3 specs: **8** (no re-scoring;
  seven partial rows stay partial, one source-aligned row stays as recorded).
- Findings recorded without spec edits (no explicit superseding acceptance
  proven; unresolved drift stays open): 119 "last duration" vs rolling
  five-boot average; release-notes-dialog "built during deferred UI startup"
  vs lazy first-open build; browser-error-report "after About the Game"
  placement (element absent from the repo); 017 stale `src/main.js`
  attribution and missing verification section; update-loading boot-route
  bypass and readiness-reuse claims untraced; handoff "all three navigation
  cache modes" claim partially traced; capacitor installed-device launch
  unverifiable from packaging evidence; 108 screenshot provenance/quality
  unverified.
- No TODO record was read or changed; no ID was invented. The canonical IDs
  quoted inside the sampled specs (IMP-e4bb4bd…, IMP-a47b059…,
  FEAT-64a941a2…, IMP-d696109c…, FEAT-77361c9a… and others) were recorded
  as citations only. The dev-release-descriptions row reuses the already
  linked #1415 area from the batch index without re-reading records.
- The batch index in [docs/spec-audit-2026-12-30.md](spec-audit-2026-12-30.md)
  lists this batch. No earlier snapshot row was re-scored or rewritten.

## Execution limits

- Read-only inspection only; no unit, integration, E2E, browser, performance,
  lint or build commands were run for this report (docs-only output, per the
  task's explicit no-test constraint and the batch-3 precedent; per the
  docs-only rule no test commands apply). All "passed" statements quoted from
  specs remain historical claims.
- Time-boxed to 20 minutes (approximate wall duration; no separately
  measured active/wait split). Deferrals inside this batch: the 108 landing
  suite assertions and release-evidence contents, the update-loading boot
  route bypass, the capacitor iOS package pins and toolchain versions, and
  per-mode tracing of the handoff navigation cache claim.
- Line numbers and symbols were read at
  `9501dfcbee05237a753df191861a0e9a4018848d`; they shift with any further
  commit. Unchanged references can reuse this source review; changed or
  missing references require a focused recheck.
- The changes of this batch are documentation Markdown only; the working tree
  is left for the job runner to commit (scoped docs, no push).
# CFB ordinary specification audit — batch 3 (Qwen)

Base SHA observed: `11a71a7b8718170f87de3d69f604243d08c01ec6` (branch
`agent/cfb-spec-audit-qwen-03`, worktree checkout). Batch 1
[docs/spec-audit-qwen-batch1.md](spec-audit-qwen-batch1.md) reviewed 33
requirements at `c088e34c`; batch 2
[docs/spec-audit-qwen-batch2.md](spec-audit-qwen-batch2.md) reviewed 23
requirements across 10 specs at `bb00b65e`. Their reconciled claims are not
repeated here. This batch (a) re-verifies the batch-2 references and adds the
durable, non-normative evidence links to the ten batch-2 specs, (b) performs
the two explicitly authorized reconciliations plus one descriptive repair,
and (c) samples 8 further ordinary renderer/cache/terrain-visual/tutorial-UI
specs.

Method: read-only source and test-source inspection with `git`, `grep`, file
reads and one static WebP header read at the base SHA above. **No tests were
executed in this session; every test citation is source evidence only and no
pass is claimed.** No runtime, browser, performance, hardware, lint or build
commands were made. No TODO records were read or changed; canonical IDs cited
inside the specs below were recorded but not validated against the backlog.
Scope is limited to renderer, cache, terrain-visual, performance-monitor and
ordinary tutorial-UI paths; no weapon/combat/targeting/attack-drone or
gameplay tactics/control paths were inspected. Line numbers refer to the base
SHA.

Statuses: **source-aligned** = written requirement matches observed code and
test-source evidence exists; **partial** = some of the requirement path is
unspecified, untested or stale in the spec; **spec-gap** = spec prose
contradicts or overreaches the shipped code; **unverified** = available
evidence cannot settle it.

## Batch-2 reference re-verification and evidence links

`git diff --stat bb00b65e..11a71a7b` touches only `styles/aia.css` and three
AIA test files. Every source/test reference in the batch-2 evidence table is
therefore unchanged and was not re-derived; the batch-2 snapshot keeps its
line numbers valid. A short non-normative "Audit evidence" paragraph stating
the base commit, row range and the no-tests/no-manual-QA limits was appended
to each of the ten batch-2 specs:

- `specs/112-map-control-preferences.md` (rows 1–3)
- `specs/057-map-generation-terrain-controls.md` (rows 4–7; rocks-default
  finding row 7 stays open)
- `specs/022-mobile-portrait-sidebar-expand-button.md` (rows 8–9; garbled
  fragments repaired, see below)
- `specs/050-sidebar-floating-label-inputs.md` (rows 10–11; Seed+Players
  bullet stays open)
- `specs/057-tablet-landscape-desktop-sidebar.md` (row 12)
- `specs/036-frame-limiter-performance-widget.md` (rows 13–14)
- `specs/037-sidebar-performance-toggle-button.md` (rows 15–16; tooltip
  wording stays open)
- `specs/040-sidebar-gradient-polish.md` (rows 17–18)
- `specs/062-map-settings-expand-scroll-alignment.md` (row 19)
- `specs/2026-10-25-decoration-count-settings.md` (rows 20–23; defaults
  reconciled, see below)

## Reconciliation (explicitly accepted or factual errors only)

### 1. `specs/2026-10-25-decoration-count-settings.md` — woodland/tree defaults

Authorized because commit `bb56a63b` (2026-12-26, "feat(map): increase
new-map woodland defaults fivefold") explicitly accepts and ships the change:
its diff sets `PART_DEFAULTS.singleTreeCount` 80→400 and `woodsCount` 10→50
in `src/game/decorationSettings.js`, the `index.html` input values 80→400,
10→50 and the Decorative tiles default 112→472, adds
`tests/e2e/treeDensityDefaults.test.js`, and updates
`tests/unit/decorationCountSettings.test.js` (U05498/U15250 assert the 400/50
budgets) and E00107 (asserts total 472). The current code
(`src/game/decorationSettings.js:33-38`) and `index.html` ship 400/50/472.

Prior wording (Controls table):

- `| Decorative tiles | Sum of the five counts below | 34 |`
- `| Single trees | One-tree sprites (footprint span under 3) | 11 |`
- `| Woods | Clustered trees drawn as one sprite (span 3 or more) | 1 |`

New wording:

- `| Decorative tiles | Sum of the five counts below | 472 |`
- `| Single trees | One-tree sprites (footprint span under 3) | 400 |`
- `| Woods | Clustered trees drawn as one sprite (span 3 or more) | 50 |`

plus a note under the table citing `bb56a63b` and recording the open drift.
The old 11/1/34 values matched the 3%-scaled defaults of `c81371d5`
(2026-10-25: `Math.round(350*0.03)=11`, `Math.round(20*0.03)=1`, sum 34);
`e4adf39b2` (2026-11-22) moved trees/woods to fixed 80/10 and lakes to 18.

Kept open (no explicit acceptance; spec not weakened):

- Lakes row "110, about 30% of the legacy open-map count (365)" vs shipped
  `LAKE_DEFAULT_SCALE = 0.05` → default 18 (`decorationSettings.js:28/:49`);
  drift introduced by `e4adf39b2` without an explicit spec acceptance.
- Wood clusters row "4" vs shipped default 8 (`decorationSettings.js:52`);
  same origin.
- The Placement formula bullet `Math.round(365 * 0.3)` and the sentence
  "`GAME_STATE_SCHEMA_VERSION` is 4" (current value 30,
  `src/gameStateSchema.js:7`; migration 4 itself still present and fills the
  decoration fields) — recorded findings, text unchanged.

### 2. `specs/136-map-settings-apply-button.md` — Stones default

Authorized because a later canonical commit and spec clearly establish the
scaling: `c81371d5` (2026-10-25, "feat: add map decoration count settings")
introduced `DECORATION_DEFAULT_SCALE = 0.03` and `DECORATION_FULL_REFERENCE`,
making the applied `DECORATION_SETTINGS.stoneCount` default
`Math.round(40 * 0.03) = 1` (`src/game/decorationSettings.js:27/:33/:51`,
range min 0 max 400 at `:51`), and the canonical
[2026-10-25-decoration-count-settings.md](../specs/2026-10-25-decoration-count-settings.md)
already records "Stones | 1 (3% of the previous default of 40)". The 136
section was written at `23d1bdbf` (2026-10-18), when the applied default
really was 40 (`git show 23d1bdbf:src/game/decorationSettings.js` shows
`stoneCount: { default: 40, min: 0, max: 400 }`). This closes the batch-1 row
30 / batch-2 cross-batch finding.

Prior wording:

- "- `stoneCount` (Stones, default 40, 0–400) is part of `DECORATION_SETTINGS`
  and is applied with the Apply button like the city/ruin settings."

New wording:

- "- `stoneCount` (Stones, default 1 — the applied 3%-scaled value of the
  full reference 40 — range 0–400) is part of `DECORATION_SETTINGS` and is
  applied with the Apply button like the city/ruin settings." plus a
  provenance sentence citing `c81371d5`, `23d1bdbf` and the decoration spec.

The range 0–400 is unchanged and still matches `decorationSettings.js:51`.
Batch-1 row 31 and batch-2 rows 30–31 evidence (U02714/U02715,
`src/ui/mapSettingsApply.js`) is unaffected.

### 3. `specs/022-mobile-portrait-sidebar-expand-button.md` — descriptive repair

Garbled, non-normative text repaired (no requirement changed):

- Prior: `2. **index.html**mobilePortraitActions\` container (above condensed bar)`
  → New: `2. **index.html** — \`mobilePortraitActions\` container (above
  condensed bar)`
- Prior fragment `- Inherits styling from existing action button classesnce`
  plus a duplicated `- Set display rules for portrait condensed mode only`
  bullet → New: `- Inherits styling from existing action button classes`
  with the duplicate removed.

A descriptive "Current location note" was appended: the expand-button state,
initialization and click handler now live in `src/ui/mobileLayout.js`
(`mobileLayoutState`, element lookup, `setSidebarCondensed` toggle with
portrait guard) and `styles/base.css`
(`body.mobile-portrait.sidebar-condensed`, `order: -2`); `src/main.js` was
split into orchestrator/mobile-layout/device-lifecycle modules by `b841c4c5a`
(2026-01-31). The original Files Modified attribution is preserved.

### 4. Explicitly left unresolved (not superseded; spec never weakened)

- **057 rocks default** (batch-2 row 7): spec requirement 0 says 5% rocks;
  `index.html` ships `value="10"` and `src/gameSetup.js:sanitizePercent`
  falls back to 10. The value was already 10 when the control was added in
  `2bcd7597` (2026-03-25); no explicit acceptance exists. Unresolved.
- **050 Seed+Players row bullet** (batch-2 row 11): normative "must share one
  horizontal row" wording; shipped layout differs
  (`mapSeed` shares its row with `mapOreFieldCount`). Unresolved, not edited.
- **037 tooltip wording** (batch-2 row 16): the requirement quotes the exact
  user-facing string "Toggle performance widget"; the button has shipped
  `title="Toggle FPS overlay"` since its creation in `125d7125` (2026-02-19,
  the same commit that added the spec text). A quoted user-facing string is
  treated as a normative requirement, so it stays unchanged. Unresolved.
- **015 instant-save semantics** (batch-1 row 2): "immediately write" vs the
  1 s pause-observer poll; not explicitly superseded. Unresolved.
- **070 direct Web Storage uses** (batch-1 row 16): unchanged. Unresolved.

## New sample — 8 ordinary specs

| # | Spec requirement (sampled) | Source evidence (path:symbol:line) | Test evidence (path / ID, source only) | Status | Findings / limitations |
|---|---|---|---|---|---|
| 1 | 072-game-performance-monitor: `?monitor` gate, red record button above bottom-right help control with explicit dimensions, JSON snapshot with Copy, `window.getPerformanceMonitorReport()` (none) | `src/performance/performanceMonitor.js`:45 (`URLSearchParams(...).has('monitor')`), :386 (button class), :405 (dialog + Copy/Close), :412 (`window.getPerformanceMonitorReport`); `styles/sidebar.css`:718–727 `#actions #performanceMonitorButton` fixed with `env(safe-area-inset-*)`, 44×44 px, `#b42318`, :729–733 `.recording` pulse | `tests/unit/performanceMonitor.test.js` exists (IDs not sampled) | partial | "Red circular": red confirmed; no `border-radius` in the monitor-specific block (base `icon-button` class not re-checked). Bounded aggregate-counter internals and the absent-when-no-`monitor` guarantee not traced line by line; tests not executed |
| 2 | 069-rendering-preparation-contracts: the seven frozen contract modules plus the P00 profiler exist as named; contracts stay out of game state (none) | `src/rendering/prepared/renderRevisionStore.js`, `preparedMap.js`, `preparedSpriteRegistry.js`, `renderByteBudget.js`, `frameViewport.js`; `src/performance/profilerIds.js`, `renderDiagnostics.js`, `renderProfiler.js`, `functionTiming.js` all present | `tests/unit/renderingPreparationContracts.test.js`, `renderProfiler.test.js`, `functionTiming.test.js`, `performanceDialog.test.js`, `performanceMonitor.test.js` all exist | partial | Module/test existence verified; halo invalidation, transaction publication, byte-budget and ring-buffer internals, and the M10 producer inventory were not traced; 2026-09-19 microbenchmark numbers are historical claims |
| 3 | 082-terrain-source-webp: WebP-only sources in `public/images/terrain/source` (meadow, soil, snow, sand) and `assets-src/terrain/`; compiler scripts reference WebP; no PNG rasters | `public/images/terrain/source/` contains exactly `meadow.webp`, `sand.webp`, `snow.webp`, `soil.webp`; `find` for `*.png` in both directories empty; `assets-src/terrain/` holds the build-only WebP set; `scripts/build-terrain-details.mjs`:21/:71 open `.webp` sources; the 2026-10-15 move out of `public/` is commit `1fd9c72ea` | Spec's own verification steps (grep/lint/unit) not executed here | source-aligned | `soil.webp`/`snow.webp` were briefly deleted (`732172995`, 2026-09-14) and are present again; current state matches the spec enumeration. Quality-85 encoding of each file not re-encoded/verified |
| 4 | 080-terraced-cliff-rendering: `cliffTerrain.js` topology, 4096×5376 quality-85 atlas with schemaVersion 3, offline compiler scripts, plateau-only 3×3 rule (none) | `src/rendering/cliffTerrain.js` present; `public/images/terrain/terraced-cliffs.webp` VP8X header reads 4096×5376 exactly; `public/images/terrain/terraced-cliffs.json` `"schemaVersion": 3`; `scripts/build-terraced-cliffs.mjs`, `scripts/build-terrain-details.mjs`, `scripts/measure-cliff-joins.mjs` present | `tests/unit/cliffTerrain.test.js`, `tests/e2e/terracedCliffs.test.js` exist | partial | Atlas byte size/layout constants and the JSON rectangle coordinates not cross-checked cell by cell; all FPS/combat benchmark figures in the spec are historical single-run claims; hardware 60/75 FPS acceptance remains pending per the spec itself |
| 5 | terrain-cache-recovery: context-loss invalidation, viewport pin, staging preemption, iOS startup recovery, with the cited U/E IDs (none beyond the BUG IDs quoted below) | `tests/unit/mapRendererTerrainCache.test.js`: U07003:554, U07004:577, U07005:603, U07037:629, U07041:648, U07272:297; `tests/unit/terrainWarmQueue.test.js`: U07038:308, U07039:328, U07040:339; `tests/e2e/terrainCachePressure.test.js`: E00244:3; `tests/e2e/retinaCanvasRecovery.test.js`: E00272:5; `tests/e2e/iphoneTerrainStartup.test.js`: E00316:6 | as listed (source only) | partial | All cited IDs exist. Note for reviewers: U07038–U07040 live in `terrainWarmQueue.test.js`, not in the spec's focused `mapRendererTerrainCache.test.js` command; the spec text does not misattribute them. The quoted BUG-fd1b1fff…/BUG-da071d65… IDs were recorded, not validated (TODO records out of scope). Validation-result paragraphs are historical claims; not re-run |
| 6 | terrain-preview: isolated drawing fixture (64 rim samples, quarter-tile levels, cap, quadratic arcs), live 0.09-radian lean on three prepared/legacy vehicle images, schema stays 30 (FEAT-0a09eb999bf5412eae0003d7b348e245 quoted in spec) | `src/rendering/terrainPreview.js`:102 clamps the lean term to ±0.09 radians (`Math.max(-0.09, Math.min(0.09, (dy - dx) * 0.1))`); `src/gameStateSchema.js`:7 `GAME_STATE_SCHEMA_VERSION = 30` | `tests/unit/terrainSelection.test.js`, `tests/unit/terrainPreview.test.js`, `tests/unit/landRelief.test.js`, `tests/e2e/terrainPreview.test.js`, `tests/e2e/landRelief.test.js` all exist | partial | The 64-point sampling/arcs and the "three prepared or legacy vehicle images" selection were not traced symbol by symbol; the quoted FEAT ID was recorded, not validated; the spec's vitest/Playwright commands were not executed |
| 7 | terrain-intersections: benchmark script, atlas rebuild scripts and cliff-join measurement script exist; twelve-panel visual review workflow (IMP-027cac2c…, TEST-4e4a06ea…, IMP-18cc3a34…, FEAT-a9fb1efb… quoted in spec) | `scripts/performance/terrainIntersections.mjs`, `scripts/build-terrain-details.mjs`, `scripts/build-terraced-cliffs.mjs`, `scripts/measure-cliff-joins.mjs` all present | No test file cited by the spec; the script's PNG/JSON output was not generated | partial | Script existence only; captures, rAF-interval JSON and the December 17 desktop observations are historical claims and were not reproduced. The four quoted canonical IDs were recorded, not validated |
| 8 | player-driven-tutorial: guidance never dispatches input except the explicit Skip/crew-exception paths; $20,000 grant; existing silent crew tutorial exception; 1167 ms guidance pauses; Skip interrupts narration (none) | `src/ui/tutorialSystem/guidance.js`:26 (`gameState.money += 20000`), :217–224 (crew lesson uses a scoped existing tutorial exception and crew-marker lifecycle); `src/ui/tutorialSystem.js`:417 `skipTutorial`, :439 `skipStep` (with `skipping` guard), :733 `await sleep(1167)` | `tests/unit/tutorialOnboardingFlow.test.js`, `tutorialPlayerActions.test.js`, `tutorialNarration.test.js`, `tutorialInputMethods.test.js`, `tutorialRecordedNarration.test.js`, `tutorialToggleVisibility.test.js`, `tutorialMobileGestures.test.js`, `tests/e2e/tutorialPlayerActions.test.js` exist | partial | The 0.5 s cursor-transition timing (previously 0.15) and the green recoloring were not individually attributed in this pass; the "never dispatches input" prohibition was verified only at the Skip/crew boundary, not exhaustively; tests not executed |

## Sample counts and correction notes

- New specs sampled: **8 rows across 8 specs**. Status totals:
  **source-aligned 1**, partial 7, spec-gap 0, unverified 0. Independent review classified rows with untraced assertions or missing behavior-level evidence as partial; source alignment is not manual QA.
- Reconciliations committed as spec edits: **2** (decoration woodland/tree
  defaults incl. derived total; 136 Stones default) plus **1 descriptive
  repair** (022 garbled fragments and current-location note). Explicitly
  unresolved: 057 rocks default, 050 Seed+Players bullet, 037 tooltip
  wording, 015 instant-save semantics, 070 direct Web Storage uses,
  decoration lakes/wood-cluster/schema-version findings.
- Old snapshots preserved: batch 1 keeps its original table and correction
  note (a bracketed batch-3 update now points at this reconciliation); batch
  2 keeps its table and gains an "Update (batch 3)" section; the batch index
  in [docs/spec-audit-2026-12-30.md](spec-audit-2026-12-30.md) lists this
  batch. No snapshot row was re-scored or rewritten.
- No TODO record was read or changed; no ID was invented. The canonical IDs
  quoted inside the sampled specs were recorded as citations only.

## Execution limits

- Read-only inspection only; no unit, integration, E2E, browser, performance,
  lint or build commands were run for this report (docs-only output). All
  "passed" statements quoted from specs remain historical claims.
- Time-boxed to 20 minutes (approximate wall duration; no separately measured
  active/wait split). Deferrals inside this batch: per-bullet attribution for
  the 080 atlas layout constants, the 072 bounded-counter internals, the
  terrain-preview sampling arithmetic and the player-driven-tutorial cursor
  timing/recoloring; evidence-link paragraphs for the eight newly sampled
  specs are deferred to a later batch.
- Line numbers and symbols were read at
  `11a71a7b8718170f87de3d69f604243d08c01ec6`; they shift with any further
  commit. Unchanged references can reuse this source review; changed or
  missing references require a focused recheck.
- The changes of this batch are documentation Markdown only; per the
  docs-only rule no test commands apply. The working tree is left for the job
  runner to commit (scoped docs, no push).

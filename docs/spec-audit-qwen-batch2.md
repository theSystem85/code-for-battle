# CFB ordinary application specification audit — batch 2 (Qwen)

Base SHA observed: `bb00b65e12a3d1d23a9c3bca58da525fde90dc7e` (branch
`agent/cfb-spec-audit-qwen-02`, worktree checkout, level with `origin/dev`).
Batch 1 [docs/spec-audit-qwen-batch1.md](spec-audit-qwen-batch1.md) reviewed 33
requirements at `c088e34c3435bf4b9e30fbe655f28a10f80df6bb`; its reconciled
claims are not repeated here. This batch adds durable, non-normative evidence
links to the batch-1 specs (see "Spec evidence links" below) and audits a
second bounded ordinary set of 10 specs.

Method: read-only source and test-source inspection with `git`, `grep` and file
reads at the base SHA above. **No tests were executed in this session; every
test citation is source evidence only and no pass is claimed.** No runtime,
browser, performance or hardware checks were made. Line numbers refer to the
base SHA. Scope is limited to ordinary UI, map decoration, preferences,
accessibility/render-performance and test-source paths; no gameplay
tactics/combat/weapon/targeting/control paths were inspected. No TODO records
were read or changed; no IDs were invented (none of the 10 specs cites a
canonical TODO ID, so every "ID" column entry is a test ID or "none").
Findings are recorded here; no spec requirement text was weakened or changed.

Statuses: **source-aligned** = written requirement matches observed code and
test-source evidence exists; **partial** = some of the requirement path is
unspecified, untested or stale in the spec; **spec-gap** = spec prose
contradicts or overreaches the shipped code; **unverified** = available
evidence cannot settle it.

## Evidence table

| # | Spec requirement (ID if known) | Source evidence (path:symbol:line) | Test evidence (path / ID, source only) | Status | Findings / limitations |
|---|---|---|---|---|---|
| 1 | 112: remove hand/pan action button, drag-pan mode, interception and cursor CSS; keep secondary-drag/wheel/touch pan; update copy (none) | No `handMode`/`dragToPan`/"Drag to pan" symbol in `src/`, `index.html`, `docs/user-documentation.html` or locale files (grep empty) | `tests/e2e/mapInputControls.test.js` E00066:12, E00067:45 ("secondary drag still pans without adding a pan action button") | source-aligned | Copy update checked by grep only; E2E not executed |
| 2 | 112: keyboard default 8→32 ref px/frame (1,920 px/s), field ceiling 32→128, accel 1,200 / reversal 2,400 / release brake 1,200 px/s² (none) | `src/config.js:KEYBOARD_SCROLL_SPEED=32`:915, `KEYBOARD_SCROLL_ACCELERATION=1200`:921, `KEYBOARD_SCROLL_DECELERATION=2400`:922, `KEYBOARD_SCROLL_AUTO_BRAKE=1200`:923; `src/configRegistry.js:keyboardScrollSpeed` min 1 max 128:1030–1039 (description "32 = 1920 pixels/second") | `tests/unit/keyboardCamera.test.js` U02275:16, U02276:27, U02278:42; `tests/e2e/keyboardCameraPedals.test.js` E00056:3 | source-aligned | Approximate 1.6 s ramp arithmetic not recomputed; live tuning covered by E00056 per its title |
| 3 | 112: "Invert Touch/Trackpad Map Panning" default off, reverses both axes of touch and wheel pan, read per gesture, mouse/keyboard unchanged (none) | `src/config.js:INVERT_TOUCH_MAP_SCROLL=false`:924–927; `src/configRegistry.js:invertTouchMapScroll` category Controls:1049–1053; read per wheel event at `src/input/mapPanning.js`:44; axis inversion in `src/input/panSurface.js:normalizePanWheel`:2–6 and touch branch:84 | `tests/unit/mapPanning.test.js` U02656:69 ("reverses both wheel axes…"), U02655:58; `tests/e2e/mapInputControls.test.js` E00069:118 | source-aligned | "No per-frame allocations" claim not traced in render code |
| 4 | 057 terrain: Water %/Rocks % inputs, four shore toggles, big center lake toggle (none) | `index.html:mapWaterPercent`:1192, `mapRockPercent`:1196–1197, `mapShoreNorth/West/East/SouthCheckbox` all `checked`:1220–1232, `mapCenterLakeCheckbox` checked:1236 | `tests/unit/gameSetup.test.js` U01716:420, U01718:452 (see rows 5–6) | source-aligned | — |
| 5 | 057 terrain: deterministic regeneration with active seed; `water% + rock% <= 50` with overflow auto-reduction; shore depth scales with water (none) | `src/gameSetup.js:seededRandom`:99, `mixSeed`/`hashUnitFloat`:255–266, budget clamp `safeWaterPercent`/`safeRockPercent`:875–881, `shoreDepthScale`:922; `src/game/gameOrchestrator.js:normalizeTerrainPercents`:297–321 wired at :1183 | `tests/unit/gameSetup.test.js` U01708:265 (same seed identical), U01709:280 (different seeds differ), U01716:420, U01717:443 (budget ≤ 50), U01719:477 (line/chain formations) | source-aligned | Tests not executed; overflow-reduction direction (water↔rock) asserted via U01717 title/body scope only |
| 6 | 057 terrain validation bullets: shore depth varies/gradual, corner blend, lake radius varies by angle, lake one connected component containing center (none) | `src/gameSetup.js:valueNoise1D`/`periodicValueNoise`:270–292, `smoothMin`:291, `buildShoreDepthProfile`:297, `shoreCornerClaimsTile` blend:322–326, `applyOrganicShoreWater`:352–364, `organicLakeRadius`:394–409, `stampOrganicLake`:411–426 | `tests/unit/gameSetup.test.js` U01735:873 (corner rounding), U01738:954 (organic seed reproducibility) | partial | Depth-variation, gradual-transition and lake single-component/connectivity assertions were not attributed to named tests in this pass; source implements them, test coverage unconfirmed |
| 7 | 057 terrain req 0: fresh-install defaults 200×200, 4 players, **5% rocks**, all shores, center lake, 20,000 money (none) | `index.html:mapWidthTiles`/`mapHeightTiles` value 200:1181/1185, `playerCount` value 4:1003–1009, shores/lake checked (row 4), `startMoney` value 20000:1088; but `mapRockPercent` value **10**:1196 and `src/gameSetup.js:sanitizePercent(gameState.mapRockPercent, 10)`:875 | No test found asserting a 5% rocks fresh-install default in sampled scope | spec-gap | **Finding:** shipped rocks default is 10 (HTML input and sanitize fallback), not the 5 stated in req 0; water default is 10 (spec silent). Spec text left unchanged; recorded as a finding |
| 8 | 022: portrait expand button in `#mobilePortraitActions`, toggles `sidebar-condensed`, visible only in portrait condensed, leftmost, sized to action grid (none) | `index.html:mobilePortraitActions`:1391, `mobileSidebarExpandBtn` (class `action-button icon-button`, aria-label):1393; `src/ui/mobileLayout.js:mobileLayoutState`:49–50, element lookup:251–253, click handler toggling `setSidebarCondensed` with portrait guard:308–321; `styles/base.css` display only for `body.mobile-portrait.sidebar-condensed` with `order: -2`:2394–2397, hidden otherwise:2399–2401, `--mobile-action-size` sizing:2860–2863 | `tests/e2e/buildGridResize.test.js`:44/111 clicks the button as setup; `tests/e2e/mobilePortraitActions.test.js` E98405:6 covers the portrait action row | source-aligned | No dedicated E2E assertion of the toggle transition found (grep over `tests/` shows only buildGridResize usage) |
| 9 | 022: `expand-from-bar` swipe removed; pre-init first-paint fallback for coarse-pointer portrait (none) | No `expand-from-bar` match in `src/`/`styles/` (grep empty); `styles/base.css` fallback media query scoped to `body:not(.mobile-landscape):not(.mobile-portrait)` with off-screen sidebar and full-width canvases:1741–1758 | Fallback behavior not attributed to a test in sampled scope | partial | **Finding:** spec "Files Modified" cites `src/main.js` and `style.css`; the expand-button logic now lives in `src/ui/mobileLayout.js` and `styles/base.css`. The spec's Files Modified section also contains garbled fragments ("**index.html**mobilePortraitActions`", "classesnce"). Spec text unchanged; recorded as findings |
| 10 | 050: floating-label wrapper style — Rajdhani, 40px height, flat borderless background, `#6efc4b` label, `:placeholder-shown`/`:focus` float, square corners, select caret inset, number-spinner theme on desktop pointers (none) | `styles/base.css:.floating-label-input`:389ff, height 40px:393/403, `border-radius: 0` and `--floating-input-bg` flat background:407–409, label `#6efc4b`:427/452, float transitions on `:focus`/`:not(:placeholder-shown)`:447–453, Rajdhani via `--game-font-family`:50; select caret `appearance: none` + `padding-right: 36px` + right-positioned caret:830–838; spinner rules under `(hover: hover) and (pointer: fine)` with `background-color: var(--floating-input-bg)` and `color: inherit`:455–464 | `tests/e2e/sidebarFloatingLabelInputs.test.js` E00107:4 (@smoke, "non-gradient borderless styling") | source-aligned | CSS/JS source only; no rendered visual check; spinner rules verified by selector, not by rendering |
| 11 | 050 markup migration: alias input above invite row; Seed+Players one row; Width+Height one row; legacy static labels removed; map settings/multiplayer still functional (none) | `index.html:playerAliasInput` "Your alias" directly above `multiplayer-join-input-row` invite link:1011–1021; Width+Height share one `.sidebar-form-row` (`index.html`:1181–1186); 35 `.floating-label-input` wrappers across sidebar/map settings | E00107 asserts wrapper count 35, legacy `.multiplayer-join-label` count 0 and label texts (test body) | partial | **Finding:** the spec bullet "Seed and Players fields must share one horizontal row" no longer matches: `mapSeed` shares its row with `mapOreFieldCount` (`index.html`:1130–1139); `playerCount` is in the Multiplayer section (:1003–1009). Spec text unchanged; recorded as a finding |
| 12 | 057 tablet: touch landscape with short edge ≥ 600 CSS px gets no `mobile-landscape`/`mobile-portrait` class; `applyMobileSidebarLayout(null)` keeps desktop layout; phone/portrait behavior unchanged (none) | `src/ui/deviceLifecycle.js:TABLET_LANDSCAPE_MIN_SHORT_EDGE=600`:12, `isTabletLandscape` → mode `null`:131–137, class toggles and `applyMobileSidebarLayout(mobileMode)`:144–147; change listener:112–115 | `tests/unit/deviceLifecycle.test.js` U01287:70 ("switches touch tablets in landscape to desktop sidebar behavior") | source-aligned | Match-media behavior not executed; short-edge source (visualViewport vs innerWidth) taken from the `:131–137` block |
| 13 | 036: Frame limiter checkbox in settings, default enabled, runtime toggle writes authoritative state (none) | `index.html:settingsFrameLimiterToggle` checkbox `checked`:2047–2048; `src/ui/settingsModal.js` sync from `gameState.frameLimiterEnabled !== false`:392–395/670–671 and change handler writing `gameState.frameLimiterEnabled`:672–673 | `tests/unit/gameLoop.test.js` U01641:224 (limiter-enabled path) | source-aligned | Checkbox located in the settings modal rather than a standalone "performance widget/dialog" panel; spec wording "performance widget/dialog controls" read as this settings control |
| 14 | 036: disabled limiter switches rAF pacing to timer pacing; FPS overlay shows capped/uncapped; pause/render flow intact; timeout cleanup on stop (none) | `src/game/gameLoop.js` gate `frameLimiterEnabled !== false`:169/735, rAF schedule:186/736, watchdog/uncapped `setTimeout`:188/193/738; `src/ui/fpsDisplay.js` modeLabel `capped`/`uncapped`:300/303 | `tests/unit/gameLoop.test.js` U01640:213, U01641:224, U01642:235, U01643:252, U01645:283 (setTimeout used, rAF not called); stop cleanup `expect(clearTimeout).toHaveBeenCalledWith(...)`:262/338–340 | source-aligned | Watchdog race tests cover the mobile timer path; bare-throughput FPS claim is runtime behavior, not certified here |
| 15 | 037: sidebar icon button right of the ℹ️ info button; click triggers the same toggle action as the hotkey; info button unchanged (none) | `index.html:performanceWidgetBtn` immediately after `helpBtn` (ℹ️):913–919; `src/input/keyboardHandler.js` button click → `this.handleFpsDisplayToggle()`:489–493, same handler used by `toggle-fps`/`toggle-performance` keybinding paths:202–211 (handler :1129) | `tests/unit/keyboardHandler.test.js` U02281:139 ("binds sidebar performance widget button to FPS overlay toggle", asserts `gameState.fpsVisible`) | source-aligned | — |
| 16 | 037: tooltip text "Toggle performance widget" (none) | `index.html:performanceWidgetBtn` ships `title="Toggle FPS overlay"` and matching `aria-label`:916–917 | U02281 asserts toggle behavior, not tooltip text | spec-gap | **Finding:** shipped tooltip/aria text differs from the spec's quoted string. Spec text unchanged; recorded as a finding (wording drift or later rename) |
| 17 | 040: left-to-right main sidebar gradient plus small top-right edge highlight (none) | `styles/base.css:--sidebar-shared-bg-image`:51–54 — `radial-gradient(10px 8px at calc(100% - 1px) 8px, …)` edge highlight over `linear-gradient(90deg, #222 0%, #353535 97%, #444 100%)` (left→right, brightening right); applied to `#sidebar`:108–109 | No CSS-render test found in sampled scope | source-aligned | CSS source only; acceptance criteria are visual and were not rendered here |
| 18 | 040 follow-up (2026-02-21): same gradient reused on portrait/condensed surfaces; brighter resource-bar end colors; square portrait radar corners (none) | Reuse of `--sidebar-shared-bg-*` at `styles/base.css:1554–1555` (mobile-portrait `#sidebar`) and :2023–2024 (condensed bar); `body.mobile-portrait #minimap` `border-radius: 0`:1567–1569; `src/ui/moneyBar.js:getMoneyBarGradient` 90deg `#d18100 → #ffd489`:12–13 applied :280; `src/ui/energyBar.js:getEnergyBarGradient` via `linearFillGradientCss(…, 90)`:9–10 | No dedicated test found in sampled scope | source-aligned | Source-only; visual acceptance pending |
| 19 | 062: expanding Map Settings aligns the section top (no scroll-to-end); shared accordion for Save/Load, Multiplayer; `aria-expanded`, chevron, `is-open` class animation (none) | `src/ui/sidebarAccordion.js:setSidebarAccordionOpen` (`is-open`, aria-expanded, ▲/▼ chevron):8–14, `scrollAccordionContentIntoView` top alignment with 8px padding and early return when fully visible:16–33, open-only delayed scroll:44–50; shared binding via `data-sidebar-accordion-toggle` on Save/Load `index.html`:925, automation :967, multiplayer :988, map settings :1042–1046; wired via `src/game/gameOrchestrator.js` import:66 | `tests/unit/sidebarAccordion.test.js` U04017:38, U04018:56, U04019:64 (scrolls opened section to top), U04020:82 (closed chevron without scrolling) | source-aligned | The "already fully visible → no scroll jump" acceptance case is enforced by the early return (:25–26) but was not attributed to a dedicated named test |
| 20 | 2026-10-25 decoration: Controls table defaults (lakes 110, decorative total 34, stones 1, single trees 11, woods 1, other vegetation 6, ground detail 15, wood clusters 4, wood radius 11, city density 100) (none) | `src/game/decorationSettings.js:PART_DEFAULTS`:32–38 — `stoneCount` scaled→1 ✓ (`DECORATION_SETTINGS.stoneCount` :51), `singleTreeCount: 400` ✗ (spec 11), `woodsCount: 50` ✗ (spec 1), `otherVegetationCount` scaled→6 ✓, `groundDetailCount` scaled→15 ✓; `LAKE_DEFAULT_SCALE=0.05`:28 → `lakeCount` 18 ✗ (spec 110, :49); `woodClusterCount` default 8 ✗ (spec 4, :52); `woodClusterRadius` 11 ✓:53; `cityDensityFactor` 100 ✓:46; decorative total = 472 ✗ (spec 34) | `tests/unit/decorationCountSettings.test.js` U05498:31 and U15250:89 assert the **current** 400/50 budgets; `tests/e2e/sidebarFloatingLabelInputs.test.js` E00107 asserts `decorativeTileCount` 472 and city density 100 | spec-gap | **Finding:** commit `bb56a63b` (2026-12-26, "increase new-map woodland defaults fivefold") raised tree/wood defaults and updated `index.html` and tests but not this spec; the lake scale (0.05 vs the spec's 0.3) and wood-cluster default also diverge. Spec table unchanged; recorded as a finding |
| 21 | 2026-10-25 decoration: five part counts are source of truth; total scales parts keeping ratios; changing a part updates the total; clamping; live sync while typing (none) | `src/game/decorationSettings.js:normalizeDecorationSettings` total-from-parts:73, `distributeDecorativeTiles`:83, `syncDecorationSettings`:111–113, `clampDecorationSetting`:60ff | `tests/unit/decorationCountSettings.test.js` U05499:46 (scale parts/rebuild total), U05500:61 (sidebar + fingerprint alignment), U05501:73 (live sync without Apply); E00107 live-sync body (`sidebarFloatingLabelInputs.test.js`:23–27: stone 5 → total 476; total 76 → part sum) | source-aligned | Tests not executed |
| 22 | 2026-10-25 decoration: placement rules (shore/lake preference, variant uniqueness before repetition, 8% isolated trees, rock/farm single sites) (none) | `src/rendering/decorationLayout.js` (module imported by the placement test: `buildDecorationLayout`, `decorationDensity`, `decorationSeed`, `getValidDecorationCell`, …) | `tests/unit/decorationPlacementRules.test.js` (imports the above); `tests/unit/decorationCountSettings.test.js` U05502:107 (requested counts, trees/shrubs toward water), U06571:147 (soil pond via lake budget) | source-aligned | Individual placement bullets (8% isolated share, rock/farm single sites) were not each attributed to a named assertion in this pass; module-level coverage exists |
| 23 | 2026-10-25 decoration: persistence via existing decoration path; "GAME_STATE_SCHEMA_VERSION is 4. Migration 4 fills any missing decoration fields" (none) | `src/gameStateMigrations.js:migrations[4]` uses `normalizeDecorationSettings`:41–45 (migration retained); `src/game/decorationSettings.js` header comment "Shared by generation, saves, URL inputs and host map snapshots":1; sidebar inputs present (`index.html:1141–1160` region) | `tests/unit/decorationCountSettings.test.js` U05500:61 covers input/fingerprint alignment | partial | **Finding:** the spec states the schema version as 4; the current `GAME_STATE_SCHEMA_VERSION` is 30 (`src/gameStateSchema.js`:7). Migration 4 itself is still present and fills decoration fields, so the mechanism claim holds; the version statement is a stale historical figure. Spec text unchanged |

## Cross-batch observations (findings only)

- **Spec 136 Stones default vs batch-1 row 30.** Batch 1 marked "136 Stones:
  `stoneCount` (default 40, 0–400)" as aligned at `c088e34c`, citing
  `src/game/decorationSettings.js:19 (stoneCount: 40)`. Line 19 is
  `DECORATION_FULL_REFERENCE.stoneCount`; the applied
  `DECORATION_SETTINGS.stoneCount` default is the 3%-scaled value **1**
  (`decorationSettings.js`:33/:51). The batch-1 report now points to this correction; the normative spec 136 text is
  left unchanged so the next review can reconcile its
  "default 40" wording. No TODO record or QA status was touched.
  *Update (batch 3): the spec 136 Stones wording has since been reconciled —
  see [batch 3](spec-audit-qwen-batch3.md) "Reconciliation" and
  `specs/136-map-settings-apply-button.md`. The row-30 correction stands as
  recorded above; the snapshot text is not rewritten.*
- Spec 022's garbled "Files Modified" fragments and stale file paths (row 9),
  spec 037's tooltip wording (row 16), spec 057 terrain req 0 rocks default
  (row 7), spec 050's Seed+Players row bullet (row 11), the decoration
  defaults table (row 20) and the schema-version sentence (row 23) are all
  recorded as findings above; none of the affected spec prose was edited.

## Spec evidence links (durable, batch-1)

The batch-1 specs now carry a short non-normative pointer to this audit series
and the exact reviewed commit, so future reviews can reuse the source review
without re-deriving it (per the reconciliation rules in
[docs/spec-audit-2026-12-30.md](spec-audit-2026-12-30.md)):

- `specs/015-autosave-resume.md` (rows 1–5), `specs/051-save-game-import-export.md`
  (rows 6–12), `specs/066-savegame-storage-dnd.md` (rows 13–15),
  `specs/070-indexeddb-browser-storage.md` (rows 16–17),
  `specs/browser-save-storage-compression.md` (rows 18–19),
  `specs/compressed-save-files.md` (rows 20–22), `specs/save-editor-cfbz.md`
  (row 23), `specs/save-overview.md` (row 24),
  `specs/021-tutorial-system.md` (rows 25–26),
  `specs/110-input-method-controls-and-onboarding.md` (rows 27–28),
  `specs/095-offline-mode.md` (row 29),
  `specs/136-map-settings-apply-button.md` (rows 30–31),
  `specs/043-sidebar-action-button-style.md` (row 32), `specs/zen-mode.md`
  (row 33).

Each link states the base commit `c088e34c3435bf4b9e30fbe655f28a10f80df6bb`,
the relevant batch-1 row range, and that no tests were run and no manual QA is
claimed for the snapshot. Canonical TODO IDs already cited inside those specs
(e.g. 051's IMP/FEAT references, 066 §1's BUG ID, 043's portrait BUG ID,
zen-mode's FEAT ID) were the only IDs reused; none were invented.

## Sample counts

- Requirements sampled: **23 rows across 10 specs** (112: 3,
  057-map-generation-terrain-controls: 4, 022: 2, 050: 2,
  057-tablet-landscape-desktop-sidebar: 1, 036: 2, 037: 2,
  040: 2, 062: 1, 2026-10-25-decoration-count-settings: 3 + 1 cross-batch
  observation not counted as a row).
- Status totals: **source-aligned 16** (rows 1, 2, 3, 4, 5, 8, 10, 12, 13,
  14, 15, 17, 18, 19, 21, 22), **partial 4** (rows 6, 9, 11, 23),
  **spec-gap 3** (rows 7, 16, 20), **unverified 0** (16 + 4 + 3 + 0 = 23).
- Every test citation is source evidence; no test was executed, and no manual
  QA outcome is claimed anywhere in this report. All "passed" statements in
  quoted spec text remain historical claims.

## Execution limits

- Read-only inspection only; no unit, E2E, browser, performance, lint or
  build commands were run for this report (docs-only output per the task
  instruction).
- Time-boxed to 20 minutes (approximate wall duration; no separately measured
  active/wait split). Deferrals inside this batch: per-bullet attribution for
  the 057 organic validation claims (row 6) and the decoration placement
  bullets (row 22).
- Line numbers and symbols were read at
  `bb00b65e12a3d1d23a9c3bca58da525fde90dc7e`; they shift with any further
  commit. Unchanged references can reuse this source review; changed or
  missing references require a focused recheck.

## Update (batch 3, committed after this snapshot)

[Batch 3](spec-audit-qwen-batch3.md) re-verified every reference in this
snapshot at `11a71a7b8718170f87de3d69f604243d08c01ec6` (only AIA assistant
files changed in `src/`, `styles/`, `index.html` and `tests/` since
`bb00b65e`; all row references remain valid) and added the non-normative
evidence links to the ten audited specs. Two findings were reconciled with
spec edits there: row 20's woodland/tree defaults (400/50, total 472 —
explicitly accepted by `bb56a63b`) and the cross-batch 136 Stones default
(scaled 1 vs full reference 40). Rows 7 (rocks default), 9/11 (stale file
paths, Seed+Players bullet), 16 (tooltip wording) and 23 (schema-version
sentence) remain open findings; row 9's garbled Files Modified fragments
were repaired as a descriptive fix. This snapshot is otherwise preserved
unchanged; no status in it was re-scored and no test was executed here.

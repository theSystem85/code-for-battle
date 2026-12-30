# JEV ordinary economy plan and history in the construction-yard information

Canonical TODO: `FEAT-dacf90eb0ea04068ba06db44f771563c` (#1391)

## Goal
When the player selects their **own** construction yard, show a display-only
read-only panel with the already-available benign ordinary economy plan and
purchase-history data of the local game, together with the existing JEV
controller identity of the own party and explicitly labelled empty/unavailable
states where no data source exists.

## Audit findings (data sources)
The implementation started from an audit of the existing surfaces:

- **JEV controller picker** (`src/ui/jevPartyControllerPicker.js`,
  `src/ai/jevSettings.js`, `specs/jev-economic-party-controller-picker.md`):
  the JEV ordinary-economy pilot is **display-only**. Selecting a JEV model
  only stores `jevEconomicModelKey` / `jevEconomicPilotDisplayOnly` per party.
  No economic planner is activated, no endpoint is called, and **no
  JEV-generated plan or history feed exists anywhere in the codebase**
  (confirmed again for this task; the earlier placeholder candidate `f3a118d5`
  found the same and was not published).
- **Existing read-only construction-yard info**: the enemy strategic backlog
  tooltip (`src/ui/llmQueueTooltip.js`) and the enemy budget/power overlays
  (`showEnemyResources` in `src/rendering/buildingRenderer.js`) are the
  existing opponent-facing surfaces. They were left untouched; this feature
  adds **no** opponent-facing surface.
- **Already-available benign own data** that this panel surfaces:
  - the own construction queue (`productionQueue` building lane: current
    building, queued building items, completed buildings ready to place),
  - the own ordinary economy/service completion ledger
    (`gameState.scopedProductionLedger`, `src/game/scopedProductionLedger.js`),
  - the own party's existing JEV controller identity from the picker.

Per the task constraint "do not invent plan data; if source is missing,
implement only a clearly labelled empty/fallback", the JEV plan and history
rows are explicitly labelled **unavailable** with an explanatory note, and the
own rows carry explicit source labels plus empty states.

## In scope
- New display-only module `src/ui/jevEconomyInfoPanel.js`:
  - `buildOwnJevEconomyView(state, { production, settings })` pure view model:
    - controller identity via the existing model pool
      (`formatJevEconomicModelIdentity`), raw-key fallback when the pool entry
      was removed, explicit empty state when no JEV controller is selected;
    - `plan.jevState` / `history.jevState` always `unavailable` with notes;
      the view model carries **no** JEV plan/history payload fields, so no
      fabricated data can render;
    - own ordinary construction-queue rows (current building, per-type queued counts,
      ready-to-place counts) sourced from the injected local production queue,
      restricted to the six ordinary ledger facility types and rejecting explicit foreign owners;
    - own ledger counts only when `scopedProductionLedger.owner` matches the
      own party, the ledger scope is valid, and both counts are safe non-negative integers.
  - **Own-party-only gate**: `findSelectedOwnConstructionYard` renders only
    for the player's own selected living construction yard in normal play;
    spectator, replay and editor modes are excluded. Other parties'
    yards never render this panel, even with `showEnemyResources` enabled —
    the earlier candidate's other-party identity visibility was the rejection
    reason and is deliberately not reintroduced.
  - The production queue source is injected via
    `setJevEconomyProductionSource` from `setupGameWorld`
    (`src/game/gameOrchestrator.js`) instead of a static import: a direct
    import would close a
    `selectionManager → productionQueue → main → inputHandler → selectionManager`
    cycle. Without a registered source the own rows fall back to their empty
    states.
  - Panel is anchored below the selected own construction yard, event-driven
    only (selection changes via `src/input/selectionManager.js`, document
    click guard for deselect paths such as the rally-point click, resize,
    `jevModelPoolChanged`); no per-frame work and no linear scans in hot
    loops.
- Integration points:
  - `src/input/selectionManager.js`: hide on unit selection, refresh/hide in
    the factory and building selection handlers beside the existing LLM
    tooltip calls.
  - `src/input/mouseEventSetup.js`: canvas `mouseleave` hides the panel only
    while no own construction yard is selected (same overlay guard pattern as
    the LLM tooltip).
- No new persisted state: everything derives from existing game state, so
  save/load, replay and multiplayer synchronisation are unaffected and no
  `GAME_STATE_SCHEMA_VERSION` bump is required. No credentials, no new
  storage keys, no network access.

## Out of scope (hard constraints)
- No JEV endpoint calls, no inference calls, no external network, no planner
  activation.
- No opponent scouting, weakness or tactical analysis, no military planning,
  no target selection, no weapon or autonomous attack logic.
- No fabricated plan/history entries and no new "Show Enemy Planning" style
  opponent surface: the original acceptance criterion about an enemy-planning
  setting remains open and intentionally unimplemented for this own-only slice.
- No changes to hidden/undisclosed data or to the existing
  `showEnemyResources` semantics.

## Validation
- Unit tests `tests/unit/jevEconomyInfoPanel.test.js` (U99554–U99567):
  alias normalization, own-party gate, owner labels, controller identity and
  raw-key fallback, controller empty state, always-unavailable JEV plan/history
  with no payload fields, own queue aggregation and empty state, scoped ledger
  matching, own-yard discovery, and the DOM lifecycle (own-yard open, labelled
  sections, hide on deselect/game-not-started, hidden for other-party yards
  even with `showEnemyResources` on, empty states without a JEV selection).
- E2E tests `tests/e2e/jevEconomyInfoPanel.test.js` (E99553, E99554):
  isolated local fixture (synthetic `rts_jev_settings` in browser storage,
  tutorial skipped, LLM strategic disabled — no credentials, no endpoint),
  real party picker selection of the JEV model for the own party, real canvas
  click on the own construction yard, desktop and iPhone 13 width flows,
  labelled sections and empty states, panel stays inside the phone viewport,
  and hiding on empty-ground deselect plus reopen.
- **E2E execution in this sandbox was blocked by the environment**: no system
  Chromium is installed and both Playwright CDN routes return `403 Filtered`
  through the sandbox proxy, so no browser binary can be provisioned. The
  specs run via `npm run test:e2e:changed` on any machine with a browser;
  the initial worker sandbox could not execute them. The integration review ran both tests
  successfully using real Chrome on the Mac Studio, including the phone-width page.
  The tests block and assert no calls to the synthetic JEV endpoint; physical phone
  hardware acceptance remains pending.
- Full `npm run test:unit`: 7027 passed; the 18 failures (commandSync,
  enemyPowerDisplay, oilTrails, advancedResearchBuildings) reproduce
  identically on the clean `origin/dev` tree without this change and are
  unrelated to it.

## Manual test plan
1. Start a local skirmish (e.g. `/?seed=11`).
2. Open the multiplayer party sidebar and select a `🏭 JEV` model for your own
   party (requires a configured JEV model in Map Settings → JEV pool; with an
   empty pool the controller row shows its empty state instead).
3. Click your construction yard. Expect the "🏭 JEV Ordinary Economy" panel:
   model identity + "Display-only pilot" chip, "Economy plan" with an
   explicitly unavailable JEV row plus your construction queue (source
   labelled "local game data, not JEV-generated"), "Purchase history" with an
   explicitly unavailable JEV row plus the own ledger counts, and the
   "Own data only" footnote.
4. Click empty ground. Expect the panel to hide. Click your yard again to
   reopen it.
5. Select any unit. Expect the panel to stay hidden.
6. With an enemy construction yard selected (where selectable), expect no JEV
   economy panel — the panel is own-party-only.
7. Enable/disable JEV models in Map Settings while the panel is open: the
   identity row refreshes; removing the selected model falls back to the raw
   key.

Audit evidence: [Qwen batch 10](../docs/spec-audit-qwen-batch10.md) row 8 sampled the display-only own-yard requirements against `src/ui/jevEconomyInfoPanel.js` (`JEV_ECONOMY_FEED_STATE_UNAVAILABLE`, `buildOwnJevEconomyView`, `isOwnJevEconomyParty`) with inspected bodies U99560 (unavailable plan/history with no receipt, no payload fields), U99555 (own-party gate) and U99564 (labelled sections, "Display-only pilot" chip, empty states, hide on deselect) at commit `6178cbe6efe4b3d99613e14f8a9f45e70d5472dc`. Status: spec-gap for the old always-unavailable claim; no-fabrication, own-party gating and DOM-lifecycle have relevant evidence (inspected assertions, tests not run); the remaining unit-suite rows and E99553/E99554 are titles in this pass. The spec's recorded E2E execution claims stay historical. Non-normative evidence snapshot: no tests were run and no manual QA is claimed. Independent review: The source now reads own ordinary-economy receipts and shows recorded data when present; U99560 covers the empty receipt fixture only. The older always-unavailable requirement needs reconciliation.

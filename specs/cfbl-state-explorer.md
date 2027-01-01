# CFBL State-Machine Explorer

FEAT-8d900a39339b4b508611441e1fbcea91 · [Visualization plan](../docs/ordinary-ai-state-machine-migration-plan-2026-12-30.md)

Open Automations → CFBL State-Machine Explorer. The default view follows the civilian reservation evaluator in source order. Each directed row reads from state through condition to outcome. Select a state or condition to inspect the transition. Follow a teal link to a subordinate view, then use Parent, breadcrumbs or history. Search accepts workflow titles and routine names. Native scrolling and zoom controls support large graphs.

Civilian construction groups creation, footprint checks, blockage, explicit retry, save metadata and an unmapped production boundary. Economy, services and receipts are labeled gaps. These views describe existing source. They never run CFBL, invoke validation or alter queue, save or AI behavior.

The snapshot is an aggregate taken on open or manual refresh. Count recognized owner-bound reservations for the local host only, subject to the existing local-mode guard. Show explicit timeouts and leave all other current states unknown. No placement probes, identity display, historical inference or persistent diagnostics.

## Verification

Run `node_modules/.bin/vitest run tests/unit/ordinaryBlueprintReservation.test.js tests/unit/expandedLeftSidebar.test.js tests/unit/ordinaryExplorer.test.js` and `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium node_modules/.bin/playwright test tests/e2e/ordinaryExplorer.test.js --workers=1`. The UI is independent of saved world state.

The closed path installs one click listener and lazy-loads the explorer. No tick, frame, subscription or timer is registered. Hardware acceptance remains pending because this checkout has no verified hardware GPU. Under §12A of the plan, compare matched Dev and candidate runs with the same local civilian workload, seed, viewport, DPR and settings. Measure never-opened, closed after use, open idle and active navigation separately. Record paired CPU, frame and memory observations and uncertainty before asserting the 5% bound. Structural isolation alone provides no measured bound.

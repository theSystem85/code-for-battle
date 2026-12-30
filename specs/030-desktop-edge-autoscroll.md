# Desktop Edge Auto-Scroll

## Summary
Enable desktop-only edge-triggered camera scrolling that activates after the cursor lingers near the map edges. Provide runtime configurability for scroll speed and a settings toggle to disable the behavior entirely.

## Requirements
- **Activation zone:** Auto-scroll only triggers when the cursor is within the outer 5% of the map viewport width/height on any edge.
- **Hover delay:** The cursor must remain in the edge zone for at least **250 ms** before auto-scroll begins.
- **Speed scaling:** Scroll speed scales up as the cursor moves closer to the edge; no scaling effect occurs outside the 5% zone.
- **Config editor:** Expose base auto-scroll speed in the runtime config editor so it can be tuned live.
- **Settings toggle:** Provide a checkbox in Settings that enables/disables desktop edge auto-scroll.
- **Default state:** Desktop edge auto-scroll is disabled by default until explicitly enabled in Settings.
- **Desktop-only:** Do not enable this behavior in touch/mobile layouts.

- **Cursor leave guard:** Auto-scroll must stop immediately when the cursor is no longer over the map canvas (including tooltip/sidebar interactions).

Audit evidence: [Qwen batch 7](../docs/spec-audit-qwen-batch7.md) rows 1–2 sampled the activation zone, hover delay, speed scaling, default-off state, desktop-only guard, cursor-leave guard, Settings toggle, persistence and config-editor speed entry against `src/game/gameStateManager.js` (`applyDesktopEdgeAutoScroll`), `src/config.js`, `src/configRegistry.js`, `src/game/gameOrchestrator.js`, `src/input/cursorManager.js` and `index.html` at commit `d65c8d5b13f1d1d535dfe2914e839cdbc0c25f91`. Status: partial — every sampled clause matches the code, but no test references the edge auto-scroll path at all. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report.

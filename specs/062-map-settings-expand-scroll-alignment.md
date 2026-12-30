# Map Settings expand scroll alignment

## Summary
When the user expands **Map Settings** in the sidebar, the auto-scroll behavior must reveal the **start** of the expanded section, not the bottom of it.

## Requirements
1. Expanding `#mapSettingsContent` must not auto-scroll to the end of the section.
2. If the expanded content is outside the sidebar viewport, sidebar scroll should align the top of map settings near the top of the visible area (small padding allowed).
3. Collapse/expand still updates `aria-expanded` and the chevron. Open and closed height is animated with a class (`is-open`) instead of toggling `display`.
4. Save/Load Game and Multiplayer use the same accordion helper, including this scroll alignment when their sections open. Open state stays session-only, matching Map Settings.

## Acceptance criteria
- Given Map Settings is collapsed and positioned partly below the current sidebar viewport,
  when the user expands it, then the first controls in Map Settings are visible at the top of the sidebar viewport.
- Given Map Settings is already fully visible, when expanded, no unnecessary scroll jump occurs.

Audit evidence: [Qwen batch 2](../docs/spec-audit-qwen-batch2.md) row 19 re-checked the accordion top-alignment, shared binding and `aria-expanded`/chevron behavior against `src/ui/sidebarAccordion.js` and test sources at commit `bb00b65e12a3d1d23a9c3bca58da525fde90dc7e`; the cited references were re-verified unchanged at `11a71a7b8718170f87de3d69f604243d08c01ec6`. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.

# 057 - Tablet landscape desktop sidebar behavior

## Summary
On touch tablets in landscape orientation, the sidebar should behave like desktop mode instead of mobile-landscape mode.

## Requirements
1. Keep mobile portrait behavior unchanged on touch portrait devices.
2. Keep mobile landscape behavior unchanged for phone-scale landscape screens.
3. For touch landscape screens where the viewport short edge is at least 600 CSS pixels, do not apply `mobile-landscape` or `mobile-portrait` body classes.
4. Ensure sidebar/layout updates still flow through `applyMobileSidebarLayout` with `null` mode for tablet landscape so desktop layout logic remains active.

Audit evidence: [Qwen batch 2](../docs/spec-audit-qwen-batch2.md) row 12 re-checked the tablet landscape desktop-sidebar behavior against `src/ui/deviceLifecycle.js` and test sources at commit `bb00b65e12a3d1d23a9c3bca58da525fde90dc7e`; the cited references were re-verified unchanged at `11a71a7b8718170f87de3d69f604243d08c01ec6`. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.

# 037 - Sidebar Performance Widget Toggle Button

## Context
- Date: 2026-02-18
- Prompt Source: add sidebar performance-toggle icon next to keyboard mappings info button
- LLM: GPT-5.2-Codex

## Requirements
1. Add a sidebar icon button to the right of the keyboard mappings/info (`ℹ️`) button.
2. Add tooltip text for discoverability (`Toggle performance widget`).
3. Button click should trigger the same behavior as existing performance toggle hotkey/action.
4. Keep existing help/info button behavior unchanged.

## Validation Notes
- Add/update unit test coverage for button click wiring to performance dialog toggle.
- Run `npm run lint:fix:changed` after implementation.

Audit evidence: [Qwen batch 2](../docs/spec-audit-qwen-batch2.md) rows 15–16 re-checked the sidebar toggle button placement and wiring against source and test sources at commit `bb00b65e12a3d1d23a9c3bca58da525fde90dc7e`; the cited references were re-verified unchanged at `11a71a7b8718170f87de3d69f604243d08c01ec6`. The tooltip wording finding (row 16: requirement quotes "Toggle performance widget", the button has shipped `title="Toggle FPS overlay"` since its creation in `125d7125`) is a quoted user-facing string and was left unchanged; it remains open. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.

# 038 - Performance Widgets Layout + Toggle Refactor

## Context
- Date: 2026-02-19
- Prompt Source: follow-up fixes for dual frame/performance widgets
- LLM: GPT-5.2-Codex

## Requirements
1. Place both FPS/performance widgets below the top-right notification bell.
2. Ensure the in-game FPS overlay does not overlap the HTML debug performance dialog.
3. Move the frame limiter checkbox from performance dialog into Settings modal.
4. Sidebar `performanceWidgetBtn` must toggle the in-game FPS/canvas-adjacent overlay (not the HTML debug dialog).
5. Remove LLM API cost/tokens block from HTML debug widget while preserving LLM usage display in the primary FPS overlay.

## Validation Notes
- Verify sidebar button behavior via keyboard handler tests.
- Run `npm run lint:fix:changed` and relevant unit tests.

Audit evidence: [Qwen batch 6](../docs/spec-audit-qwen-batch6.md) rows 1–4 sampled requirements 1–5 against source and test sources at commit `0e86c8df53619cf56254c928dfb46448f638dad0`. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; the widget placement, frame-limiter relocation, toggle exclusion and LLM-block clauses are source/CSS-only with no inspected assertion, and open findings stay in the report.

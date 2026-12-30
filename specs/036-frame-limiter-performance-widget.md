# 036 - Frame Limiter Toggle for Performance Widget

## Context
- Date: 2026-02-18
- Prompt Source: uncapped FPS measurement request
- LLM: GPT-5.2-Codex

## Requirements
1. Add a `Frame limiter` checkbox to the performance widget/dialog controls.
2. Frame limiter defaults to enabled so normal gameplay remains refresh-rate-capped.
3. When frame limiter is disabled, game-loop scheduling must switch from `requestAnimationFrame` pacing to uncapped timer pacing so FPS reflects bare loop throughput.
4. FPS overlay should clearly show whether the reported FPS is `capped` or `uncapped`.
5. The system must keep pause/render flow and existing loop behavior functional while allowing runtime limiter toggling.

## Validation Notes
- Unit tests should cover scheduling mode selection (`requestAnimationFrame` vs `setTimeout`) and timeout cleanup on stop.
- Lint auto-fix must be run on changed files.

Audit evidence: [Qwen batch 2](../docs/spec-audit-qwen-batch2.md) rows 13–14 re-checked the frame-limiter toggle and the capped/uncapped pacing switch against source and test sources at commit `bb00b65e12a3d1d23a9c3bca58da525fde90dc7e`; the cited references were re-verified unchanged at `11a71a7b8718170f87de3d69f604243d08c01ec6`. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.

# 039 - Uncapped Benchmark FPS Fix + Conditional LLM Overlay Rows

## Context
- Date: 2026-02-19
- Prompt Source: follow-up bugfix for uncapped benchmark report and LLM stats visibility
- LLM: GPT-5.2-Codex

## Requirements
1. In the FPS/canvas performance overlay, show LLM token/cost rows only when LLM is enabled.
2. Keep HTML debug performance dialog free of LLM cost/token summary.
3. Fix benchmark tracker sampling so uncapped mode (frame limiter OFF) does not generate all-zero FPS points in the final benchmark report chart.
4. Handle duplicate/non-increasing timestamps safely by normalizing benchmark timing to monotonic values.

## Validation Notes
- Update benchmark tracker unit tests to cover near-zero frame-time normalization and duplicate timestamp handling.
- Run lint autofix and targeted unit suites.

Audit evidence: [Qwen batch 10](../docs/spec-audit-qwen-batch10.md) rows 1–2 sampled requirements 1–4 against `src/ui/fpsDisplay.js` (conditional LLM token/spend rows), `src/ui/benchmarkModal.js` (no LLM summary) and `src/benchmark/benchmarkTracker.js` (`notifyBenchmarkFrame` near-zero and non-increasing-timestamp normalization) with U00473/U00474/U00477 at commit `6178cbe6efe4b3d99613e14f8a9f45e70d5472dc`. Status: rows 3–4 source-aligned (inspected assertions, tests not run); rows 1–2 partial — the overlay row gate and dialog absence are source-only with no inspected assertion. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report.

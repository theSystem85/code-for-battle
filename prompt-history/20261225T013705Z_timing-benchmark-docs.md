# Prompt history — agent task timing rule and published Qwen4/Grok benchmark comparison

- **Broker UTC start:** 2026-12-25T01:35:26Z (measured)
- **Broker UTC end:** 2026-12-25T01:37:19Z (measured)
- **Elapsed:** 1m53s wall time. Active coding and waits were not separately measured.
- **Model/harness:** Pi, Qwen4 35B-A3B (Splash), `unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M`, reasoning low. Token counts unavailable.

## User requirement (English summary)

Implement only DOC-d521a05a34af486d9371fd5764213eed and DOC-79fcc8ab7ce244c9a1a7aeed83a0d27c from the canonical TODO records, English repository docs only, no runtime source and no other tickets:

1. Add a concise AGENTS.md rule for task timing: record UTC start/end and elapsed wall duration, distinguish active coding from waits/parallel overlap and approximate from measured figures, name exact model/effort/harness where known, report test execution separately, never invent metrics.
2. Document the verified published coding benchmark comparison (Artificial Analysis, checked 2026-12-25) using only the supplied values, with no own benchmark run and no extra model/provider calls.

Mark both tickets via repo tooling, run TODO validation and a diff check, no unrelated tests, no remote writes; return a clean candidate for root review.

## Work summary

- Added AGENTS.md rule 23 (TASK TIMING REPORTS) after rule 22: UTC start/end plus elapsed wall duration per task; active coding separated from waits and parallel overlap with no summing of parallel elapsed times; measured vs approximate flagged; exact model incl. reasoning/effort level and harness when known; test execution reported separately; unavailable metrics omitted instead of invented; implementation reports state the verified Dev outcome or mark it pending (DOC-d521a05a34af486d9371fd5764213eed).
- Created `docs/qwen-grok-coding-benchmark-comparison.md`: Artificial Analysis direct model comparison source URL (checked 2026-12-25), Terminal-Bench 4.1 and FrontierCode-AA 2.0 tables with only the supplied values (Qwen4 35B-A3B low 11.6%/high 11.1%/xhigh 21.7% vs Grok 4.7 low 16.2%/high 25.8%/xhigh 25.3%; FrontierCode-AA 2.0: 16.9%/15.9%/16.1% vs 21.8%/27.5%/28.9%), explicit statements that the figures are published (not locally measured), that the local quantized Qwen GGUF/Pi-harness setup is not equivalent and its performance is unmeasured, and that no model quota was spent (DOC-79fcc8ab7ce244c9a1a7aeed83a0d27c). The page was not re-fetched and no other model was invoked.
- Added change notes `docs/changes/2026-12-25-agents-task-timing.md` and `docs/changes/2026-12-25-qwen-grok-benchmark-comparison.md` per rule 3.
- Reconciled both TODO records via `node scripts/todo.mjs apply` (operation `reconcile`): READY → IMPLEMENTED, revision 0 → 1, verificationStatus NOT_APPLICABLE (docs-only internal work, no manual QA path), implementationRefs and implementationNotes recorded; the interaction prompt was stored as `prompt-history/todo/7f6706ba17d74cdd96793d44da5a52dc.json`.
- No release-note entry: the change does not alter runtime behaviour (docs-only).

## Test execution (separate from coding work)

- No unit/integration/E2E tests: docs-only change per rule 21, and the task explicitly excluded unrelated tests.
- `node scripts/todo.mjs validate` → OK, 1412 records.
- `npm run lint` → passed (eslint clean; test-ids: 6651 declarations, all IDs present and unique).
- Diff check: `git status --short` shows only AGENTS.md, TODO/records/4.jsonl, TODO/records/5.jsonl modified and the new docs plus `prompt-history/todo/7f6706ba17d74cdd96793d44da5a52dc.json` added; no runtime source touched.

## Dev outcome

Pending: the task explicitly required no remote writes, so the candidate is left for root review and the verified Dev deploy outcome is not yet available.

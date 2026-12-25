# Prompt history — ordinary oil-maintenance status voice (TODO #1389 partial)

- **UTC start:** 2026-12-25T17:35:00Z (approximate; worktree provisioned 17:34:35–17:34:46Z, first repository command ~17:36Z — measured from filesystem timestamps)
- **UTC end:** 2026-12-25T17:45:00Z (approximate, this entry)
- **Elapsed wall duration:** ≈ 10 minutes (measured start→end; single sequential session, no parallel or overlapping work, no human-review or download waits except one failed Playwright browser download attempt)
- **Active coding time:** the full elapsed window was one continuous agent session (exploration, implementation, tests, docs); no waits other than the blocked browser download.

## Model / harness

- Model: **Qwen4 35B-A3B (Splash)** — exact artifact `unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M`, provider `splash`. Reasoning/effort level: not reported by the harness.
- Harness: **pi** coding agent (read/edit/bash/write tools), sandboxed Linux aarch64 worktree `agent/cfb-oil-maintenance-voice-1225`.
- Token usage (input/visible output/reasoning): not available from the harness; omitted rather than estimated (rule 15).

## Prompt (English)

> CFB canonical TODO #1389 FEAT-beb962fd14f443d5bfc78eb710d7019d. User requested short English ordinary vehicle oil/fire status voice notifications as an extension of the already deployed own ordinary maintenance text notice; work on current dev e10256adffab4f9e23962ec48fe5b8e483440652 or newer. Narrow safe scope: existing own ordinary unarmed harvester, tankerTruck, ambulance, fireEngine maintenance leak notice only, reuse existing authorized local voice/speech UX if safely separable (e.g. existing optional local TTS and existing mute/volume preferences). Do not create or alter any gameplay damage, fuel/fire propagation, ignition, combat/weapon or hidden-state logic, do not read external data or change game-state schemas, do not fetch/provision secret keys, call external voice APIs, publish licensed raw assets, synthesize music or include third-party recording. No new autoplay or permission change; respect existing user's voice/audio toggle and no duplicate notice. If no existing authorized local speech interface or safe ordinary notice seam, report the exact blocker rather than creating a parallel system. Test benign own ordinary text/voice notification and mute/off/duplicate behavior via mocked speech and actual existing GUI entry point where possible; preserve clickable own-unit reference. New IDs U11270–U11279/E11270–E11279 if needed, check uniqueness. English docs and release-note only actual scope, reconcile same #1389 partial (licensed voice source/fire separate). Work through reversible blockers yourself. No push, no credentials, no service restart, parent independent review. Return exact base/candidate, tests, timing, remaining limitations.

## Result summary

- Base: `e10256adffab4f9e23962ec48fe5b8e483440652` (origin/dev tip at task start). Candidate: this worktree's uncommitted change set on branch `agent/cfb-oil-maintenance-voice-1225` (not committed; job runner/parent commits).
- Implemented: local browser-TTS read-aloud of the deployed own ordinary “I’m leaking oil!” maintenance notice (`src/audio/ordinaryStatusVoice.js`, wired into `src/ui/ordinaryOilStatusNotifications.js` at the single point where the text notice fires). Fleet set aligned with the request and the oil-trail renderer: Harvester, Tanker Truck (added to `LABELS`), Ambulance, Fire Engine. Gates: speech-synthesis support, `isHeadlessAudioMuted()` automation guard, existing persisted voice toggle (`rts_tutorial_settings.speechEnabled`), master volume (0/benchmark-mute silent, positive level scales the utterance). No gameplay/state/schema/audio-file/network change; no new autoplay or permission change.
- Findings recorded for the parent review: no shared/general local-speech module existed before this change; the two existing TTS call sites (tutorial `speakWithTts`, LLM commentary `speakCommentaryText`) are subsystem-private. The only persisted voice switch in the game is the tutorial-scoped `speechEnabled` toggle, which this change reuses as the player's voice preference (documented limitation). A safe ordinary notice seam did exist (the deployed observer), so no blocker report was required.

## Tests (executed separately from coding; commands and results)

- `npx vitest run tests/unit/ordinaryStatusVoice.test.js tests/unit/ordinaryOilStatusNotifications.test.js` — 13/13 passed (583 ms, 17:39:13Z).
- `npm run test:unit` — 512 files, 6748/6748 passed (98.48 s, 17:39:43Z).
- `npm run lint:fix:changed` then `npm run lint` — clean; `test-ids: 6841 test declarations, all IDs present and unique` (new IDs U11270–U11277, E11270 used; ranges verified free before use).
- `npm run test` (unit + integration) — 514 files, 6834/6834 passed (98.84 s, 17:41:31Z).
- `node scripts/todo.mjs validate` — ok (1415 records).
- E2E (`tests/e2e/ordinaryStatusVoice.test.js`, E11270): **not run** — this sandbox has no Chromium binary (`command -v chromium` empty, no ms-playwright cache) and `npx playwright install chromium` failed (Playwright CDN download blocked, ~17:39Z). Recorded as pending for a machine with a browser; the spec covers the planned steps. Smoke/changed E2E commands therefore also not run here.
- No GPU/performance tests run or claimed (no hardware GPU in sandbox; rule 14 — not applicable to this UI-observer change anyway).

## Documentation / traceability

- Spec: `specs/ordinary-oil-status-voice.md`. Change note: `docs/changes/2026-12-25-ordinary-oil-status-voice.md`. Release note: `features/unreleased/features/2026-12-25-ordinary-oil-status-voice.json` (category `features`, todoIds FEAT-beb962fd14f443d5bfc78eb710d7019d). Source comments carry the canonical TODO id at both changed code boundaries.
- TODO reconciliation: record FEAT-beb962fd14f443d5bfc78eb710d7019d stays **PARTIALLY_IMPLEMENTED** (fire status/ambience and licensed/recorded voice delivery remain separate open parts), revision advanced 1→2, verificationStatus stays NOT_TESTED (only a user manual result may mark PASSED/FAILED), implementationRefs now list the text-notice note, this change note and the new spec. The `apply` interaction is recorded at `prompt-history/todo/6a2c627ef6974ae1ae002e214f645037.json`.
- Dev deployment verification: **pending** — not pushed (task forbids push; parent reviews independently).
Independent review: broker start 17:34:34 UTC, end 17:46:25 UTC, wall 11m51s including tests. Parent added explicit local English voice selection, no interruption of other narration, U11278–U11279; 15 focused tests, 6750 unit, 86 integration, E11270 actual isolated Chrome passed. Physical audible quality not measured. Publication awaits authorization of the shared TODO shard; no remote update.

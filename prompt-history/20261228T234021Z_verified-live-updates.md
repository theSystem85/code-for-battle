# Verified seamless updates

Codex, GPT-6. Phase two began 2026-12-28 23:40:21 UTC in the same session immediately after the first commit and handoff. Exact variant, effort and token counts unavailable.

Continue in the isolated checkout. Improve staged runtime updates, prefer atomic compatible activation during continuous play and use a truthful short saved restart where needed. Preserve state, settings, the active map, authority, gameplay, save and replay formats. Measure Chrome downtime, errors and rollback across compiled builds, record limitations, and make the second local commit without publication.

The two-build Chrome run exposed renamed public module exports, a missing standalone stylesheet, a stale lazy accessor requested after worker activation and premature restore reporting on slower startup. The fixes preserve strict exports, verify the staged deploy, load the accessor before activation and wait for startup completion. See specs/verified-live-update.md for reproduction. Dev, Safari, iPad, native and hardware acceptance pending.

CFB_LIVE_UPDATE Vite builds and Google Chrome E99951 through E99955 passed. Observed 1.908 s compatible staging with no observed interruption and 2.147 s paused for a verified restart. Focused Vitest passed 82 cases. npm run test:unit reported 7092 passes, the same 22 failures as the baseline and the same two uncaught remote control errors. An intermediate run additionally reported a safe-area timer exception in inputHandler, absent on the final run. Changed lint, targeted ESLint, TODO validation and git diff checks passed. npm run lint still reports the unrelated quadcopterWaitAttack trailing newline. Three pre-existing dynamic declarations still fail the ID checker.

The parallel Chrome runner was interrupted during teardown. The serial rerun passed all five in 48.4 seconds with exit code zero. UTC end 2026-12-28T23:50:51Z. Measured elapsed 630 seconds. Approximately eight minutes active with remaining time in verification waits. Concurrent builds and tests overlap with work and are not added to elapsed time.

UTC: 2026-12-04T23:04:56Z
Model: Grok 4.7 (Cursor Cloud Agent / Grok Build). Exact token counts and reasoning-token counts are not available from this run.

Patrick approved an e2e cost-reduction plan. This task owned the infrastructure only. Two other agents were concurrently fixing failing e2e specs and adding tags inside tests/e2e/*.test.js, so e2e spec files were not edited except for a duplicate-ID fix if it was still present.

The duplicate IDs named in the request (E00303, U07455, U07456) were already unique on origin/dev in ebc3412892aab4e732e3f8abc7266ca0c4752784. The newer copies are E00304 (cheat placeholder e2e), U07463 and U07464 (TODO not-implemented filter). No further renumber, and no separate commit, because those IDs were already on origin/dev.

Infrastructure delivered in the following commit:

- Document Playwright tags (@smoke, @slow, @quarantine, @perf, @flaky) in docs/e2e-strategy.md and point AGENTS.md at that file.
- Add npm scripts test:e2e:smoke, test:e2e:changed, and test:e2e:nightly. Keep test:e2e and test:e2e:regressions.
- Add scripts/e2e-affected.mjs, which maps src/ changes and changed e2e files onto specs, always includes @smoke, skips @quarantine and @perf, and supports --dry-run.
- On CI, Playwright uses 2 workers and 1 retry (2 for @flaky). Default timeout is 60s; @slow and @flaky keep 120s.
- PLAYWRIGHT_OUTPUT_DIR overrides the runner output directory, otherwise test-results.
- Add .github/workflows/e2e-nightly.yml at 02:00 UTC and workflow_dispatch, four shards, without changing ci.yml triggers.
- Remove npm run test:smoke from the Netlify build command.
- Release skill step 4 uses the nightly workflow instead of a local full e2e run.
- Push checks are smoke plus changed specs. Docs-only changes still skip all tests.

Live-Update: safe (tooling, docs, and CI only; no game runtime JavaScript).

Verification: `npm run lint` passed (6193 test declarations, all unique). `npm run test` passed (424 files, 6267 tests). `npm run build` passed. `npm run test:e2e:smoke` exited 0 with no tagged smoke specs yet. `node scripts/e2e-affected.mjs --dry-run` selected no specs. `npm run test:e2e:nightly -- --list` listed 271 tests in 134 files. actionlint 1.7.7 reported no workflow issues. No browser specs were executed.

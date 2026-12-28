# Adopt and migrate lossless saves

Codex using GPT-6. The requested Astra 6.3 Medium was not the model available to this session. No private save was accessed.

## Request

Patrick approved “Yes, adopt the format and migrate.” Complete the save-only follow-up to 4473e2d6 and specs/savegame-compression-evaluation.md in the isolated worktree. The reported private measurement of 5,988,041 to 294,287 bytes is context only. Never read, modify, commit or upload private saves. Preserve current Dev and concurrent work. No Main, push, TODO shards or gameplay changes. The integrator will handle publication.

Recognize bounded versioned CFBZ before text decoding, reject corruption before mutation and preserve complete payloads, schemas, historical CFB2, compact, JSON and replay readers. Default to compressed ordinary downloads where supported. Provide explicit legacy export and offline fallback for older Safari, iPadOS 16 and Android WebView without CDN dependencies. Verify Chrome user activation and explain device constraints. Preserve synchronous local storage and defer risky persistent migration.

Migrate all canonical missions and test fixtures with byte-exact checks, metadata, locales, IDs, manifest hashes, references, original Git receipts and no second compression layer. Retain minimal legacy coverage. Check loaders, web, native and offline assets. Exercise real download, import, load, fallback, malformed data, historical formats, missions, fixtures and compression in browser tests. Retain prototype coverage, use fresh IDs above 99903, run relevant checks and leave unrelated baseline failures untouched. Add English documentation and release notes. Commit locally and report SHA, tree, paths, modes, binary sizes and hashes, counts, measurements, timing and limitations.

## Verification

- Focused Vitest command in the [spec](../specs/compressed-save-files.md) passed 120 tests in 12 files (3.71 s). Three new unit tests U99904–U99906.
- Chrome 159.0.8154.113 passed all nine Playwright tests in the spec (45.9 s). Five new E2Es E99904–E99908. Actual 100×100 download recovered exactly, 5,774,309 to 210,746 bytes.
- npm run test:unit passed 7,087 with 22 known failures and two unhandled errors (30.82 s). npm run test passed 7,173 with the same 22 failures and two errors (34.36 s). Both match the prototype’s eight affected suites.
- npm run lint:fix:changed and git diff --check passed. npm run lint reported the existing missing final newline in an unrelated E2E. npm run test:ids reported three pre-existing dynamic titles. No new ID conflicts.
- Vite builds for standard web, vite.native.config.js and CFB_LIVE_UPDATE=1 succeeded. Checked exact inline mission bytes, offline manifest inclusion and all 13 unique Dev-only asset hashes. Independently verified all original hashes and decoded bytes against git show at 4473e2d6. TODO validation passed with no shard edits.
- No deployment. Physical devices, installed offline use and hardware performance acceptance pending. No GPU tests or benchmarks. No push checks outside the focused browser suite because publication is delegated.

Measured implementation interval 2026-12-28 23:20:15 to 2026-12-28 23:30:37 UTC (622s), excluding final commit bookkeeping. Approximately 577s direct investigation, coding, verification and reporting, 45s tooling waits. Test and build work overlapped and was counted once.

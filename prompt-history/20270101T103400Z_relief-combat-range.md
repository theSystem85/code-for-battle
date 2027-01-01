# Relief combat range (CFB-RELIEF-RANGE-0101)

- **Started (UTC, approximate):** 2026-01-01T10:27:00Z
- **Ended (UTC, approximate):** 2026-01-01T10:40:00Z
- **Harness:** Cursor Cloud Agent (Grok)
- **Model:** Grok (Composer)

## Task

Apply signed `landLevel` relief to the same ground combat elevation rule as terraces (plus ramp half-tiers), including defensive buildings and range rings; verify and fix map relief generation for `mapLandMaxLevel` / `mapLandDeepLevel`; add unit and E2E tests.

## Verification

See commit message and agent report for `npm run lint`, `npm run test`, `npm run build`, Playwright smoke/changed, and `node scripts/todo.mjs validate` results.
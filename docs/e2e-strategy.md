# Playwright e2e strategy

TEST-fe7e7646a7764942b85cf2bba9f0f8e6

Agents do not run the full browser suite on every push. `npm run test:e2e:smoke` and `npm run test:e2e:changed` are the push checks. The full suite, minus quarantined and performance tests, runs nightly on `dev`. Run `npm run test:e2e` only when Patrick asks, or when the release skill cannot use a green nightly run.

## Tags

Put tags on the Playwright 1.58 test options. A test can carry more than one tag.

```js
test('[E00007] skirmish map loads', { tag: ['@smoke'] }, async({ page }) => {
```

| Tag | Meaning |
|---|---|
| `@smoke` | Fast (under 15 seconds) and high value. Aim for about 20 tests in the whole suite. |
| `@slow` | A passing spec that takes more than 30 seconds. It keeps the 120 second timeout. |
| `@quarantine` | A known-red test that is not fixable yet. The test must have a comment with the reason and a TODO id. Smoke, changed, and nightly runs skip it. |
| `@perf` | Opt-in benchmark or GPU-only check. Nightly and the changed-spec command skip it. The dedicated benchmark scripts still start it. |
| `@flaky` | Load-sensitive. On CI it gets two retries. Locally it is not retried. |

`@quarantine` example:

```js
// Quarantine: the helipad refill waits on a real production cycle that times out in CI.
// TODO: BUG-0123456789abcdef0123456789abcdef
test('[E00004] helipad refills', { tag: ['@quarantine'] }, async({ page }) => {
```

Tags belong on the `test()` call. `npm run test:e2e:smoke` also sees tags Playwright inherits from `test.describe`, because that command uses Playwright's own `--grep`.

## Commands

| Script | What it runs |
|---|---|
| `npm run test:e2e:smoke` | `@smoke`, excluding `@quarantine`. Zero matches is a successful run until the smoke set exists. |
| `npm run test:e2e:changed` | Specs mapped from files changed against `origin/dev`, plus every `@smoke` test. `@quarantine` and `@perf` are left out. `--dry-run` prints the selection and does not launch Playwright. |
| `npm run test:e2e:nightly` | The full suite except `@quarantine` and `@perf`. |
| `npm run test:e2e` | Everything, including `@perf`. Not part of the push checks. |
| `npm run test:e2e:regressions` | The four existing regression files. Unchanged. |

`test:e2e:changed` maps `src/` files in two ways:

- Filename: the spec name contains the source basename, or a non-generic part of it that is at least five letters. Words such as `game`, `state`, `unit`, and `building` do not count on their own.
- Import: the spec imports, requires, or mentions that `src/` path.

A changed `tests/e2e/*.test.js` file is included itself. The command prints each selected id before it runs.

## Timeouts, workers, and projects

The default per-test timeout is 60 seconds. Specs tagged `@slow` or `@flaky` keep 120 seconds. A spec that needs longer calls `test.setTimeout` itself.

On CI, Playwright uses 2 workers and 1 retry. `@flaky` retries twice on CI and not at all locally.

Those budgets are separate Playwright projects:

- `chromium` — tests that are not `@slow` or `@flaky` (60 seconds)
- `chromium-slow` — `@slow` and not `@flaky` (120 seconds)
- `chromium-flaky` — `@flaky`, including tests that are also `@slow` (120 seconds, 2 CI retries)

Do not pass `--project=chromium` when the spec may be `@slow` or `@flaky`. That filter skips the other projects. The system-browser fallback is:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="$(command -v chromium)" npm run test:e2e:smoke
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="$(command -v chromium)" npm run test:e2e:changed
```

Screenshots and traces from the Playwright runner go to `test-results`, or to `PLAYWRIGHT_OUTPUT_DIR` when that variable is set. Paths hard-coded inside individual specs are unchanged.

## Nightly workflow

`.github/workflows/e2e-nightly.yml` runs at 02:00 UTC and from `workflow_dispatch`. GitHub runs the schedule from the default branch (`dev`). Four shards each get 25 minutes:

```sh
npx playwright test --shard=$SHARD/4 --grep-invert "@quarantine|@perf"
```

Each shard caches npm and uses the pinned official Playwright image, which supplies Chromium and its Linux dependencies. Update the image version and digest together with Playwright in the lockfile. Failed shards upload traces. The report job summarizes passed, failed, flaky, and skipped Playwright cases for every run and publishes HTML and JSON results when blobs exist. Missing shards are explicitly marked incomplete. Netlify deployment and `.github/workflows/ci.yml` are unchanged.

Before a release, confirm the latest nightly run on `dev` is green (`gh run list --workflow e2e-nightly.yml --branch dev`). If it is not, start it with `gh workflow run e2e-nightly.yml --ref dev` and wait. See `skills/make-a-release/SKILL.md`.

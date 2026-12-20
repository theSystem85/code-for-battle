# E2E cost reduction

TEST-fe7e7646a7764942b85cf2bba9f0f8e6

The tag rules, push commands, timeout projects, and nightly workflow are specified in [docs/e2e-strategy.md](../docs/e2e-strategy.md).

## Acceptance

- `npm run test:e2e:smoke` selects `@smoke` and skips `@quarantine`. An empty selection exits 0.
- `node scripts/e2e-affected.mjs --dry-run` prints the smoke set plus specs mapped from `src/` changes and changed e2e files, and does not launch a browser.
- `@slow` keeps a 120 second timeout. Other tests default to 60 seconds unless the spec calls `test.setTimeout`.
- On CI, workers are 2 and retries are 1, or 2 for `@flaky`.
- `.github/workflows/e2e-nightly.yml` is the only GitHub Actions workflow that runs on `dev`. `ci.yml` still runs only for `main`.
- The Netlify build command is `npm ci --include=dev && npm run build`.
- A release confirms the latest nightly run instead of running the full suite locally, unless Patrick asks for the local run.

## Checks

```sh
npm run lint
npm run test
npm run build
npm run test:e2e:smoke
node scripts/e2e-affected.mjs --dry-run
```

Mapping coverage lives in `tests/unit/e2eAffected.test.js`.

# Spec 024: CI PR Checks

## Goal
Ensure every pull request runs linting, unit tests, and integration tests so failures block merges.

## Requirements
- GitHub Actions workflow runs on `pull_request` events targeting `main`, including new commits pushed to an open PR (`synchronize`).
- CI steps include:
  - `npm run lint`
  - `npm run test:unit`
  - `npm run test:integration`
- The existing build step remains in the CI workflow.

## Acceptance Criteria
- A PR creation or update triggers the CI workflow.
- The workflow fails if linting, unit tests, or integration tests fail.

Audit evidence: [Qwen batch 13](../docs/spec-audit-qwen-batch13.md) row 2 sampled the PR-check requirements against `.github/workflows/ci.yml` (`pull_request` to `main` with `opened/synchronize/reopened` at :4–6; Lint/Unit/Integration/Build steps at :45–59; no `continue-on-error`) with U07479 at commit `dccaedbadf43e252e3118c0dd8680ab058ebaf97`. Status: partial — every clause matches the shipped workflow, but only the trigger/target clause carries an inspected assertion and the later browser-smoke/TODO-only classifier extensions postdate the spec. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report.

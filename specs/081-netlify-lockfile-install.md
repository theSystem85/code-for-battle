# Spec 081: Netlify Lockfile Install

## Goal
Keep Netlify Deploy Preview / production builds on the same deterministic dependency tree as GitHub CI so the site build and smoke test can run.

## Requirements
- `netlify.toml` build command must install from the committed `package-lock.json`.
- The install must include devDependencies (`vite`, `vitest`, `jsdom`) even when Netlify sets `NODE_ENV=production` during the build command.
- The command must still run `npm run build` and `npm run test:smoke`.
- The command must not delete `package-lock.json` or `node_modules` before a floating `npm install`.

## Reproduction
Deleting the lockfile and resolving `package.json` ranges with current npm 10.9.x crashes arborist:

```
npm error Cannot read properties of null (reading 'edgesOut')
```

The unfinished timer is `idealTree:node_modules/vitest` while optional peers pull both vitest 4.x and vitest 5.x (`vitest@*`). `npm ci` against the committed lockfile succeeds.

## Acceptance Criteria
- `npm ci --include=dev && npm run build && npm run test:smoke` succeeds locally and is what Netlify runs.
- Jet fuel / recovery behavior is unchanged.

Audit evidence: [Qwen batch 12](../docs/spec-audit-qwen-batch12.md) row 8 (grouped with specs 085 and 086, which restate this same fix) sampled the lockfile-install requirements against `netlify.toml` and the history of commits `6b55b4e56` (introduced `npm ci --include=dev && npm run build && npm run test:smoke`) and `f14c29164` (removed the smoke step) with U07479 inspected at commit `8f847cfd3fb40410c6817fcbfe6827c0f11b67a4`. Status: spec-gap (historical smoke command) — the lockfile core (`npm ci --include=dev` from the committed lockfile, devDependencies included, no lockfile/node_modules deletion) is source-aligned and assertion-backed; the `&& npm run test:smoke` clause is stale against the current command, deliberately superseded by the nightly-workflow change and pinned by U07479's negative assertion (tests not run). This historical spec text is preserved unweakened. Non-normative evidence snapshot: no build was run, no Netlify behavior is claimed and no manual QA is claimed; open findings stay in the report.

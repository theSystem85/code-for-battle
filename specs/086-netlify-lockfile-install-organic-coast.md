# Spec 086: Netlify Lockfile Install (organic coast branch)

## Goal
Keep the organic-coast branch Deploy Preview on the same deterministic dependency tree as `main` and GitHub CI so the site build and smoke test can run.

## Requirements
- `netlify.toml` `[build].command` matches `main`: `npm ci --include=dev && npm run build && npm run test:smoke`.
- The install includes devDependencies (`vite`, `vitest`, `jsdom`) even when Netlify sets `NODE_ENV=production` during the build command.
- The command must not delete `package-lock.json` or `node_modules` before a floating `npm install`.
- Map-generation feature code stays unchanged.

## Reproduction
Deleting the lockfile and resolving `package.json` ranges with current npm 10.9.x crashes arborist:

```
npm error Cannot read properties of null (reading 'edgesOut')
```

The unfinished timer is `idealTree:node_modules/vitest` while optional peers pull both vitest 4.x and vitest 5.x (`vitest@*`). `npm ci` against the committed lockfile succeeds. This failed the Deploy Preview for PR 684 (`cursor/organic-coast-generation-351e`) during `building site` with the same crash previously fixed on `main`.

## Acceptance Criteria
- `netlify.toml` keeps the committed lockfile and uses `npm ci --include=dev`.
- `npm ci --include=dev && npm run build` succeeds locally when a full install is practical.
- Organic coast / center-lake generation code is unchanged.

Audit evidence: [Qwen batch 12](../docs/spec-audit-qwen-batch12.md) row 8 (grouped with specs 081 and 085, which restate this same fix; this spec's PR 684 organic-coast failure record is historical context preserved here) sampled the lockfile-install requirements against `netlify.toml` and the history of commits `6b55b4e56` and `f14c29164` with U07479 inspected at commit `8f847cfd3fb40410c6817fcbfe6827c0f11b67a4`. Status: spec-gap (historical smoke command) — the lockfile core (`npm ci --include=dev` from the committed lockfile, no lockfile/node_modules deletion) is source-aligned and assertion-backed; the smoke-step clause of the shared historical command is stale against the current `netlify.toml` (deliberately removed by the nightly-workflow change, pinned by U07479's negative assertion; tests not run). The map-generation unchanged clauses are gameplay-scope and were not inspected. This historical spec text is preserved unweakened. Non-normative evidence snapshot: no build was run, no Netlify behavior is claimed and no manual QA is claimed; open findings stay in the report.

# Dev branch workflow, versioning and test IDs

Decided by Patrick on 2026-10-18 (brainstorm item B-007). AGENTS.md ("Deployment", "Versioning and release notes", "Test IDs", "Pull request descriptions") is the operational source of truth; this spec records requirements and design.

## Dev branch workflow

- Two modes, switched by Patrick in chat: main mode (PRs into `main`, merged only when Patrick asks) and dev mode (PRs into `dev`, rebase-merged automatically once they have no conflicts with `dev`). Codex is prompted only through Grok Bot and must target `dev` in dev mode.
- Netlify builds production (`main`), the `dev` branch deploy, and deploy previews for PRs into `main`. Other branch deploys and previews for PRs into `dev` are skipped by `scripts/netlify-ignore.mjs` (netlify.toml `ignore`). The PR base is read from the public GitHub API; failures build.
- No CI on `dev`. Agents run lint, unit/integration and e2e tests locally before every push.
- Backend: the dev deploy shares production's Upstash Redis database and Netlify Blobs stores; Netlify sets `REDIS_KEY_PREFIX=dev:` for the branch-deploy context only. Deploy previews of PRs into `main` get no prefix and share production keys. `src/network/storageKeyPrefix.js` validates the prefix (`^[A-Za-z0-9_-]{1,32}:$`, a malformed value makes the stats endpoints answer 503 rather than touching production keys) and wraps Blobs stores; the Redis Lua scripts receive the prefix as their last ARGV.
- `main` is protected (PRs only, `smoke-test` check, no force-push or deletion; admins are not included). Patrick sets the protection himself.
- Release: release commit via `npm run release`, PR `dev` -> `main` with rebase merge (all commits kept), tag `vX.Y.Z` on `main` (`npm run release:tag` re-points it after the rebase rewrote the ids), then force-push `dev` to `main` only if nothing new landed on `dev`.

## Game-impact-only Dev release history

IMP-fbd82dfe16ca4d5bba7e80a01c6e1278: Verified repository-only changes do not create game release entries; skip a Dev build for a proven non-game-only range unless a documentation artifact needs publication. Never skip source, assets, runtime styles or unknown build inputs. Production and PR previews are unchanged. Historical game-release visibility is determined from verified paths, not commit subjects.

## Versioning

- `package.json` = last released version. Each change adds `features/unreleased/<features|improvements|bugfixes>/<name>.json` with `{ "description": "...", "breaking"?: true }`.
- Build-time version (`scripts/versioning.mjs`, Vite `define` `__APP_VERSION__`): each breaking entry increments major, each non-breaking feature increments minor, and each non-breaking improvement/bugfix increments patch. Reset base minor and patch after a major bump and base patch after a minor bump, then count all applicable entries.
- Display: every build, deploy previews included, shows only the plain version (for example `v0.62.1`) on the loading screen, the update heading and the sidebar. The PR number of a preview appears only in its Netlify URL prefix (`deploy-preview-<n>--`). Patrick's decision, 2026-10-18.
- `npm run release` folds entries into `features/<version>.json` (same format as earlier releases, so the loading screen and User Manual digest keep working), deletes entry files, bumps `package.json` and the lockfile, commits `chore(release): X.Y.Z`, tags `vX.Y.Z`; it never pushes.
- The release digest treats unreleased entries as part of the current build version.
- Replaced: `scripts/generate-version.js`, `scripts/bump-version.js` and the hand-maintained `src/version.js` constant.

## Test IDs

- `[U00001]` (unit/integration) and `[E00001]` (Playwright) at the start of each test title; IDs belong to source declarations and are never reused.
- `scripts/test-ids.mjs`: `check` (part of `npm run lint`), `assign`, `list [--markdown|--json]`.
- Retrofit on 2026-10-18: deterministic order (sorted file path, then source position).

## Verification

- Unit tests: `tests/unit/versioning.test.js`, `releaseScript.test.js`, `netlifyIgnore.test.js`, `storageKeyPrefix.test.js`, `testIds.test.js`, new cases in `releaseDigest.test.js`, `multiplayerStats.test.js`, `signallingApi.test.js`.
- Visual: loading screen, update heading and sidebar show the plain version on the PR deploy preview.

Audit evidence: [Qwen batch 9](../docs/spec-audit-qwen-batch9.md) rows 5–8 sampled the storage-key prefix contract, the semver bump rules, the test-ID tooling and the Netlify ignore decision against `src/network/storageKeyPrefix.js`, `scripts/versioning.mjs`, `scripts/test-ids.mjs`, `scripts/netlify-ignore.mjs` and the U05193–U05198/U05202–U05207/U05181–U05184 test sources at commit `f4302bc6dd6bc25ddb573f0d83dee5eee3affcf4`. Status: partial for the prefix, versioning and test-ID rows; spec-gap for the Netlify row — the spec's "previews for PRs into `dev` are skipped" and public-GitHub-API wording is contradicted by the shipped tests, which build every PR preview without any GitHub lookup (recorded; prose not weakened). Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report. Independent review: Lua prefix propagation was not traced; the full row remains partial. Plain display and sorted order are not assertion-verified in this pass. Never-reuse and lint integration are only title/source-level evidence. The shipped deploy-preview behavior explicitly contradicts the document.

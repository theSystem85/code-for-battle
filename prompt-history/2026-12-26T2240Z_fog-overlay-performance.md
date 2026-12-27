# Prompt history — fog overlay performance and opacity

- **UTC start:** 2026-12-26T22:40:00Z (approximate; continued from the earlier fog-overlay session)
- **UTC end:** 2026-12-27T00:10:00Z (approximate)
- **Wall duration:** ~90 minutes (approximate)
- **Active coding:** ~25 minutes (approximate, excluding test waits)
- **Test execution:** ~65 minutes (measured from command runtimes; includes unit, integration and Playwright)
- **Harness:** Grok Build Cloud Agent
- **Model:** Grok 4.7
- **User request (English):** The overlay looks very good, but enabling Shadow of War drops FPS from about 75 to 60 or 55. Make the performance drop imperceptible before this can merge to `dev`. Also make explored-but-unobserved fog about 50% opacity, observed tiles 0%, and undiscovered tiles 100%, with a more dominant opacity difference between observed and unobserved ground.
- **Tests:**
  - `npx vitest run tests/unit/shadowOfWarOverlay.test.js tests/unit/minimapRendererCache.test.js` — 17/17 pass
  - `npm run test:unit` — 6998 passed; unrelated timeouts/sqlite bundling also fail on `origin/dev` (`U09762`, `U07199`, `U01221`, `U11261`, `resumableSqliteStore`)
  - `npm run test:integration` — building placement pass; browser smoke timed out under load, then passed alone
  - `npm run lint` — pass after adding the missing final newline in `tests/e2e/quadcopterWaitAttack.test.js`
  - `npm run test:e2e:smoke` with one worker — 19 passed, `E00102` failed; the same save-load timeout also fails on `origin/dev`
  - `tests/e2e/shadowOfWarVisual.test.js` — `E13500` pass, including 0 / ~128 / 255 opacity plateaus; `E13501` screenshot luma check fails the same way on `origin/dev`
  - Hardware GPU 60 FPS acceptance remains pending; this environment has no verified hardware GPU
- **Dev deploy:** pending; this change stays on the feature branch / PR until merge

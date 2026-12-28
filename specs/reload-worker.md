# Verified Reload now handoff

BUG-0c26c93fb43b454989cdd6c2eaee0a17

An eight-second limit on each update job, installation and controller event rejected healthy slow precaches. A new update job could queue behind an existing install. Missing waiting workers previously let an unverified reload proceed.

Join an existing install or ready worker and request at most one refresh when necessary. Use one 45-second wall deadline including registration discovery. Browser lifecycle events interrupt the attempt. A retry may reuse a completed install. Only the requested version and commit in the activated controller can authorize checkpointing. Recheck multiplayer at activation and navigation. Use the worker's revision of index.html for the explicit shell navigation, then remove the temporary parameter. Ordinary navigation remains network first. No save format, simulation, replay or cache eviction changes.

## Reproduction

Build two distinct live bundles in sequence with unique hexadecimal src/version.json commit values and increasing builtAt using CFB_LIVE_UPDATE=1 and Vite build into separate directories. Restore the original generated metadata afterward. Run with absolute paths and Google Chrome.

```sh
PLAYWRIGHT_SKIP_WEB_SERVER=1 CFB_BUILD_A=/path/a CFB_BUILD_B=/path/b PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npx playwright test compiledUpgrade --grep E99951 --reporter=line
```

E99951 serves both builds on one origin, declares a breaking deploy and delays the new install's index.html by nine seconds. The original code showed the exact timeout twice. The fix restored the synthetic credit balance on build b2222222 after 13.146 seconds including the delay. U99951–U99954 cover timeout, retry, no controller, offline, pagehide and missing replies. No hardware frame-rate claim.

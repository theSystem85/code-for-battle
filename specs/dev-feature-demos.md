# Guided Dev feature demos

FEAT-e06bf7a335034e639f0ea5b506b49efe

## Tester workflow

After **Reload now** restores the requested version and commit, or the updater finishes applying compatible changes, choose **Demo new features now!**. The offer uses the updater's release delta, including same-version notes. An empty delta, failed restore, deferred network update or failed swap produces no offer. Local storage records the version and commit once per browser profile. With storage blocked, deduplication lasts for the page lifetime.

**Skip** dismisses the offer. **Close** leaves **Resume demos** until dismissal, navigation or the next applied build. Each entry links to its canonical TODO when available. Unregistered entries show that no automated demo or fixture is available.

1. In a local game, close any active onboarding tutorial. Choose **Start E09227** and confirm temporary replacement. Cancel leaves play untouched.
2. Select the damaged service truck. Inspect its health and supply bars. Choose **Continue**, clear selection with Escape or a two-finger tap and verify that the bars disappear. The card can be minimized and resumed.
3. Choose **Continue** or **Exit demo**. The original game and pause state return. If restoration fails, use **Retry restore**. The previous checkpoint remains protected.
4. Choose **Review TODO**. Read the plan and use **Mark done** only if the feature passed. The existing TODO panel handles current-revision eligibility, its configured access token, Redis writes and failure reporting. A guide's completion never submits QA.

## Registering another walkthrough

- Give the release note the canonical TODO ID. Reuse an approved public synthetic E2E scenario in `tests/fixtures/dev-scenarios/manifest.json`. Its `todoIds` must identify exactly the supported records. A guided ID can occur in only one guided entry. The example links the demo feature itself and status-bar improvement IMP-2811b3ab24b940bbadbb394a85d000c4.
- Use a regular file named for its E2E ID, such as `E09227.cfbz`. Legacy `.json.gz` exports are wrapped as CFBZ at build time. Keep files below 4 MiB compressed and within the save envelope's decoded limit. Paths, links, aliases for guided entries and unregistered URLs are rejected. Only use reviewed synthetic data. Never copy player saves or sensitive fields into a fixture.
- Add a `demo` object with the fixture's `focusUnit`, one to ten approved tutorial step IDs in `steps`, and one nonempty observation hint per step in `hints`. The current practice steps are `select-single` and `deselect`. Extending the allowlist requires code review of the existing tutorial completion predicate, a matching noncombat fixture and browser coverage. No scripts or actions are read from release notes.
- Dev builds validate the manifest, own ordinary service/transport subjects and envelope. Guided saves contain only own approved service/transport objects and no active projectiles; expanding those categories requires explicit review. The existing scenario loader checks origin and digest. A missing entry, unavailable download or failed guide cannot select a substitute. The build gate excludes production and previews.

## State and verification

The demo uses the normal save loader in the same tab. It pauses to persist and verify the recovery slot before switching worlds. Autosave, named saves, normal load/delete controls and update application are blocked during the walkthrough. The tutorial uses temporary steps and progress. Network status is rechecked before replacement and restoration. Demo state stays outside save data, gameplay clocks and release numbering. No simulation, AI, replay, production, unlock or rendering changes are required.

To reproduce the compiled tests, follow the isolated two-build procedure in [Verified live update](verified-live-update.md). In the temporary source copy, move `features/unreleased/features/2026-12-29-feature-demos.json` outside the source before building A and move it back before building B. Keep the compatible notice edit for B. Run the following with the two output directories and a local Chromium executable configured as in that procedure.

```sh
CFB_DEMO_BUILDS=1 PLAYWRIGHT_SKIP_WEB_SERVER=1 \
  CFB_BUILD_A="$work/a9999999" CFB_BUILD_B="$work/b0000000" \
  node_modules/.bin/playwright test compiledUpgrade --grep 'E9996[789]' --workers=2 --reporter=line
```

Local Chrome passed all three new E99967–E99969 scenarios on the integrated v0.162.279 → v0.163.279 builds, including an independent mobile run and a true first-install Reload test from the exact previous Dev commit. The tests use isolated publication and QA responses. Compiled Dev startup passed, and the preceding integration’s production startup passed without scenario assets or demo controls. All seven new focused Vitest cases U98981–U98987 passed. Hosted Dev, live Redis and physical-device performance acceptance remain pending.

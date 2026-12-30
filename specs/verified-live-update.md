# Verified single-player updates

IMP-a47b059d3c7f4de3a9648a7faad01119

## Automatic activation, revision 3

The Dev poll automatically stages eligible updates with either setting. The experimental setting controls the download and snapshot path for **Reload now**. An identical core, state schema and static asset signature are required. The build hashes the source HTML shell, public files and emitted non-style assets. Changed prepared assets require a restart. Only the registered update notice currently supports live JavaScript replacement. Other JavaScript changes still require a checkpointed restart.

The browser checks integrity for a standalone entry or its isolated implementation followed by its strict facade using same-origin module preloads. A failed check, unsupported preload, rejected acceptance or deploy race keeps the old commit and offers recovery. A later compatible deploy can supersede this offer. The existing between-frame hook changes the registry and active styles synchronously. No second game, frame loop, canvas, storage round trip or gameplay command is involved. The existing release digest and optional Dev demo offer follow activation. Starting a tutorial still requires player action. A peer joining during staging defers the swap until a later poll.

The checkpoint path navigates even if a snapshot hides loading. It is not seamless. There is no live schema conversion or synchronized peer activation. Simulation timing, replay, AI, production, occupancy and save formats are unchanged because this work exchanges presentation resources only.

## Compatibility and recovery

Only registered presentation modules with an unchanged core and schema can replace JavaScript during play. Rollup must preserve the named public exports of each live entry. Hash the implementation even when Rollup emits a separate facade. Include standalone dynamic stylesheets in the stable asset map and apply stylesheet integrity metadata. Recheck the entire runtime identity after imports settle. On a changed deploy or failed acceptance, discard inactive styles, retain the previous baseline and offer a saved restart. Never activate in a network match.

For an incompatible build, keep the player's existing Reload now consent and experimental setting. After acceptance, overlap worker preparation with isolated staging. Resolve the old snapshot accessor before activation retires its hashed chunk. Check SHA-256 for HTML, JS and CSS including reused entries. Replace a mismatched entry only from a verified response. Image and audio reuse follows the existing revision policy. Network inactivity during staging aborts after 45 seconds. Leave the game running until the verified handoff. Preserve pause preference in tab metadata and confirm recovery after the existing checkpoint loader finishes. No new save schema, gameplay command or replay change.

Requires browser worker support, Cache Storage and Web Crypto for full staging. Failure leaves a retry notice. Native shells without service workers do not gain web worker updates. Safari, iPad, native, Dev deployment and hardware presentation checks remain pending.

## Compiled Chrome reproduction

From a clean checkout of this commit, create a temporary source copy for four synthetic builds. Run the tests from the original directory. No deployed files or external game sessions are required.

```sh
set -e
work=$(mktemp -d)
mkdir "$work/source"
git archive HEAD | tar -x -C "$work/source"
ln -s "$PWD/node_modules" "$work/source/node_modules"
(
  cd "$work/source"
  demo=features/unreleased/features/2026-12-29-feature-demos.json
  mv "$demo" "$work/demo.json"
  notice=src/pwa/swappable/updateNotice.js
  for id in a9999999 b0000000 c0000000 d0000000; do
    if [ "$id" = b0000000 ]; then
      mv "$work/demo.json" "$demo"
      node -e "const fs=require('node:fs'),p='src/pwa/swappable/updateNotice.js';fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('loaded live','activated live'))"
      echo ':root { --upgrade-probe: ready; }' >>src/pwa/liveUpdate.css
    elif [ "$id" = c0000000 ]; then
      node -e "const fs=require('node:fs'),p=process.argv[1];fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('activated live','activated again'))" "$notice"
      echo ':root { --upgrade-probe: again; }' >>src/pwa/liveUpdate.css
    elif [ "$id" = d0000000 ]; then
      node -e "const fs=require('node:fs'),p=process.argv[1];fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('function hotAccept() {}', \"function hotAccept() { throw new Error('Rejected test activation') }\"))" "$notice"
    fi
    node -e "require('node:fs').writeFileSync('src/version.json',JSON.stringify({commit:process.argv[1],builtAt:new Date().toISOString(),message:'upgrade test'}))" "$id"
    CFB_LIVE_UPDATE=1 node_modules/.bin/vite build --outDir "$work/$id"
  done
)
CFB_BUILD_C="$work/c0000000" CFB_BUILD_D="$work/d0000000" CFB_DEMO_BUILDS=1 \
CFB_BUILD_A="$work/a9999999" CFB_BUILD_B="$work/b0000000" PLAYWRIGHT_SKIP_WEB_SERVER=1 \
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
node_modules/.bin/playwright test compiledUpgrade --workers=1 --reporter=line --grep 'E9897|E9995[12345]|E99968|E99969'
```

The test server sets the update decision in the served build info. E99952 changes the compiled presentation module and CSS, E99953 changes the deploy during imports, E99954 supplies a wrong shell digest and then retries, and E99955 exercises paused recovery. E99951 retains the slow installation case. The tests use synthetic balances on a seeded map. Timings are local lifecycle observations including browser scheduling, not frame-rate measurements.

## Earlier two-build Chrome results

All five compiled cases passed with builds a9999999 and b0000000. E99951 restored in 12.972 s including the injected 9 s delay. E99952 completed in 1.908 s including the delayed module request, with simulated time advancing, the same state object and zero observed pause or loading-overlay transitions. E99953 discarded the staged update when identity changed. E99954 rejected the wrong digest before activation, retained the playable session and restored the new credit balance on retry. The measured pause was 2.147 s using 10 ms browser polling. E99955 kept a previously paused session paused. The background download duration is separate from the pause. The compatible path had no document navigation. These checks do not measure display-frame latency.

## Revision 3 local evidence, 2026-12-29

All 13 compiled Chrome cases in the command above passed on loopback. E99952 took 966 ms from before the visibility poll to the applied notice, including a 900 ms delayed entry request. The game clock advanced and the DOM observer saw zero pause, loading or update-frame transitions. E98971 retained the same game, canvas, camera object, loop, production queue and selection array across two swaps with one replacement stylesheet. E98972 interrupted the entry download, E98973 corrupted it, E98974 simulated a remote peer joining and leaving, E98975 rejected activation in compiled JavaScript, and E98976 offered a future schema and required explicit reload consent. E99968 confirmed the demo remained optional. E99954 measured 2,180 ms from pause to restored game at 10 ms polling after retry. E99951 restored in 13,049 ms including an injected 9 s delay. Both recovery cases navigate.

New unit coverage includes U98971 external CSS rejection, U98972 superseded recovery, U98973 missing module integrity, U98974 failed disposal during rollback and U98975 static asset mismatch. Existing migration tests passed. No new migration was needed.

Partial acceptance remains. Object identity does not establish exactly-once completion of every active service or preservation of individual zoom and selection values. Future-schema consent was tested separately from checkpoint restoration. Native module maps can retain imported versions for the document lifetime. No verified hardware GPU was available for FPS, input latency, memory, pixel-level black-frame or resource-leak acceptance. Repeat the compiled sequence on qualifying hardware with the protocol in performance_improvement.md. No live multiplayer session or hosted deployment was used.

Audit evidence: [Qwen batch 4](../docs/spec-audit-qwen-batch4.md) row 3 sampled the identity/integrity gate, recovery offers, peer deferral and the 45 s staging abort against `src/pwa/liveUpdate.js`, `liveSwapScheduler.js`, `liveModuleRegistry.js`, `updateHandoff.js` and the liveUpdate/liveSwapScheduler unit plus compiledUpgrade e2e sources (U98971-U98975, E98971-E98976, E99951-E99955) at commit `9501dfcbee05237a753df191861a0e9a4018848d`. Status: source-aligned for the sampled claims. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; the Chrome measurement paragraphs remain historical claims and native/Safari/hardware acceptance stays pending.

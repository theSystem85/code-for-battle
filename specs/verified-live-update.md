# Verified single-player updates

IMP-a47b059d3c7f4de3a9648a7faad01119

## Compatibility and recovery

Only registered presentation modules with an unchanged core and schema can replace JavaScript during play. Rollup must preserve the named public exports of each live entry. Hash the implementation even when Rollup emits a separate facade. Include standalone dynamic stylesheets in the stable asset map and apply stylesheet integrity metadata. Recheck the entire runtime identity after imports settle. On a changed deploy or failed acceptance, discard inactive styles, retain the previous baseline and offer a saved restart. Never activate in a network match.

For an incompatible build, keep the player's existing Reload now consent and experimental setting. After acceptance, overlap worker preparation with isolated staging. Resolve the old snapshot accessor before activation retires its hashed chunk. Check SHA-256 for HTML, JS and CSS including reused entries. Replace a mismatched entry only from a verified response. Image and audio reuse follows the existing revision policy. Network inactivity during staging aborts after 45 seconds. Leave the game running until the verified handoff. Preserve pause preference in tab metadata and confirm recovery after the existing checkpoint loader finishes. No new save schema, gameplay command or replay change.

Requires browser worker support, Cache Storage and Web Crypto for full staging. Failure leaves a retry notice. Native shells without service workers do not gain web worker updates. Safari, iPad, native, Dev deployment and hardware presentation checks remain pending.

## Compiled Chrome reproduction

From a clean checkout of this commit, create a temporary source copy for the two synthetic builds. Run the tests from the original directory. No deployed files or external game sessions are required.

```sh
set -e
work=$(mktemp -d)
mkdir "$work/source"
git archive HEAD | tar -x -C "$work/source"
ln -s "$PWD/node_modules" "$work/source/node_modules"
(
  cd "$work/source"
  for id in a9999999 b0000000; do
    if [ "$id" = b0000000 ]; then
      node -e "const fs=require('node:fs'),p='src/pwa/swappable/updateNotice.js';fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('loaded live','activated live'))"
      echo ':root { --upgrade-probe: ready; }' >>src/pwa/liveUpdate.css
    fi
    node -e "require('node:fs').writeFileSync('src/version.json',JSON.stringify({commit:process.argv[1],builtAt:new Date().toISOString(),message:'upgrade test'}))" "$id"
    CFB_LIVE_UPDATE=1 node_modules/.bin/vite build --outDir "$work/$id"
  done
)
CFB_BUILD_A="$work/a9999999" CFB_BUILD_B="$work/b0000000" PLAYWRIGHT_SKIP_WEB_SERVER=1 \
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
node_modules/.bin/playwright test compiledUpgrade --workers=1 --reporter=line
```

The test server sets the update decision in the served build info. E99952 changes the compiled presentation module and CSS, E99953 changes the deploy during imports, E99954 supplies a wrong shell digest and then retries, and E99955 exercises paused recovery. E99951 retains the slow installation case. The tests use synthetic balances on a seeded map. Timings are local lifecycle observations including browser scheduling, not frame-rate measurements.

## Local Chrome results

All five compiled cases passed with builds a9999999 and b0000000. E99951 restored in 12.972 s including the injected 9 s delay. E99952 completed in 1.908 s including the delayed module request, with simulated time advancing, the same state object and zero observed pause or loading-overlay transitions. E99953 discarded the staged update when identity changed. E99954 rejected the wrong digest before activation, retained the playable session and restored the new credit balance on retry. The measured pause was 2.147 s using 10 ms browser polling. E99955 kept a previously paused session paused. The background download duration is separate from the pause. The compatible path had no document navigation. These checks do not measure display-frame latency.

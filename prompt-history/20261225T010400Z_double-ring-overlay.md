# Prompt history — remove perk double-ring overlay

- **UTC start:** 2026-12-25T01:11:10Z (broker execution start)
- **UTC end:** 2026-12-25T01:19:42Z (broker execution finished)
- **Elapsed:** 8m32s wall time; active compute time unavailable
- **Model/harness:** pi coding agent (harness) running Qwen4 35B-A3B (Splash), exact model id `unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M`, provider `splash`. Token counts and exact elapsed time are not available to the model and are deliberately omitted (no hallucinated numbers).

## User requirement (English summary)

Remove the concentric decoration overlay from both Perks and Tech Center cards. Preserve the existing artwork without regeneration. Verify the layout and normal interaction on desktop and mobile.

## Work summary

- Located the overlay: both panels (Automation Perks and Tech Center/Research Perks) render `.perk-node__badge` cards in `src/ui/perks/perkTree.js`; the decorative double ring was the badge's 3px CSS border ring (plus its state colors and `perk-ring` pulse) painted over the original badge artwork, which carries its own rim.
- Removed only that overlay in `styles/perks.css`: dropped the border ring, the `is-available`/`is-owned` border-color rules, the `perk-ring` keyframes and its reduced-motion override; kept `overflow:visible` for the functional hold-progress ring. Artwork bytes untouched (`git diff` shows no image changes), badge sizes, labels, selection and unlock states preserved.
- Added regression unit test `[U09922]` in `tests/unit/perkTree.test.js` (stylesheet assertion + both trees' badge structure: original artwork `img`, lock glyph and hold-progress ring intact).
- Tests run: focused vitest suite `tests/unit/perkTree.test.js perkCatalog.test.js perkState.test.js commandCenterPerks.test.js manualTechGraphData.test.js` — 27 passed; `npx vite build` succeeded and the production CSS contains no ring rules.
- Browser E2E (desktop/mobile screenshot checks) could not execute: no system Chromium installed and the Playwright CDN download is network-blocked in this sandbox. Reported instead of weakening tests; recorded as pending verification.

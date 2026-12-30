# Map settings Apply button

## Goal
Editing a sidebar map setting must not regenerate the map immediately. The user batches edits and regenerates once with an explicit Apply.

## Requirements
- The Map Settings accordion shows an `Apply map settings` button (`#mapSettingsApplyBtn`) below the generation inputs. No `title` attribute; a visible hint explains that changes apply on click.
- The button is disabled on load and while an apply is running. On success, compare current inputs with the values captured at click time. Edits made during regeneration stay pending and re-enable Apply. It becomes enabled as soon as any watched input differs from the last applied snapshot, and disabled again when all edits are reverted.
- Watched inputs: seed, width, height, ore fields, total ore value, start money, water %, rocks %, the four shore checkboxes, big center lake, map biome, biome regions, distribution, shore sand width, biome fade, biome size weights, snow on plateau tops, and every decoration setting (city/ruin centers and radii).
- Input sanitising still runs on `change`, but only the Apply click calls the existing regenerate routine (`applyMapSettingsAndRegenerate`). The water/rock normalisation hint (`changedField`) is the last edited of the two.
- If the regenerate routine refuses (multiplayer guest before the host starts), the edits stay pending and the button stays enabled.
- Unchanged: ore spread interval applies immediately (no regeneration), the player count in the multiplayer section regenerates immediately, and SSE-driven topology regeneration (sheet toggles, SSE Apply/Close, spec 134) keeps its own path.

## Implementation
- `src/ui/mapSettingsApply.js` `createMapSettingsApplyController({ inputs, button, onApply, fieldOf })` snapshots the inputs, tracks dirtiness on `input`/`change`, and commits the click-time snapshot only after success.
- `GameOrchestrator.setupMapShuffle` wires it; the regenerate routine calls `resync()` and returns `false` when refused.
- Tests: `tests/unit/mapSettingsApply.test.js`.

## Stones (0.62.0)
- `stoneCount` (Stones, default 1 — the applied 3%-scaled value of the full reference 40 — range 0–400) is part of `DECORATION_SETTINGS` and is applied with the Apply button like the city/ruin settings. The scaling was established by commit `c81371d5` (2026-10-25, `DECORATION_DEFAULT_SCALE = 0.03` in `src/game/decorationSettings.js`) and is recorded in [Decoration count settings](2026-10-25-decoration-count-settings.md) ("1 (3% of the previous default of 40)"); the section was originally written at `23d1bdbf` (2026-10-18) when the applied default was 40. See [Qwen batch 3](../docs/spec-audit-qwen-batch3.md).

## Audit evidence

Audit evidence: [Qwen batch 1](../docs/spec-audit-qwen-batch1.md) rows 30–31 re-checked the Stones decoration setting and the refused/regenerating-pending Apply behavior against source and test sources at commit `c088e34c3435bf4b9e30fbe655f28a10f80df6bb` (U02714/U02715 cover row 31). Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; a later cross-check of the Stones default wording is recorded in [Qwen batch 2](../docs/spec-audit-qwen-batch2.md) under "Cross-batch observations"; [Qwen batch 3](../docs/spec-audit-qwen-batch3.md) re-verified the references at `11a71a7b8718170f87de3d69f604243d08c01ec6` and reconciled the Stones default wording there (scaled default 1 vs full reference 40).

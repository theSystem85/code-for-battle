# Prompt (English)

Regenerate ALL 30 damaged building WebP assets using ElevenLabs MCP `creative_generate_image` with model_id `bytedance-seedream-5.5`, transparent 2K settings, and per-intact custom_width/custom_height; post-process via `process-damaged-building-raw.mjs`; update `building-damage-art-1419.json`; do not push to dev/main.

# Model / harness

Cursor cloud agent using `composer-2.5` (high reasoning). ElevenLabs MCP `creative_generate_image` / `bytedance-seedream-5.5`.

# Timing (UTC, approximate)

- Start: 2026-12-26T02:45:00Z
- End: 2026-12-26T02:55:00Z
- Active coding/generation: ~10m (includes ~90s Seedream queue wait and batch download)

# Tests

- `npm run lint` — pass
- `npm run test:unit -- tests/unit/buildingCosmeticDamage.test.js tests/unit/buildingImageMap.test.js` — pass
- `node scripts/qa-building-damage-art-1419.mjs` damaged slice: 0 alpha QA failures on 30 buildings (rubble sheet QA still failing pre-existing variants on branch)

# Outcome

All 30 building keys + `mineClearance` regenerated; committed on `cursor/damage-art-1419-qa-2612-79ed` only (no dev/main push). `concreteWallHorizontal` reference used direct asset upload after GitHub raw URL ToS block.
# Prompt (English)

Patrick urgent addendum for **CFB-DAMAGE-ART-1419-QA-2612**: five full 3×3 rubble decals with native transparent Seedream output, pixel alpha QA, contact sheets; commit only to isolated branch (no `dev`/`main`).

# Model / harness

Cursor Cloud Agent **composer-2.5**. Rubble: ElevenLabs **`bytedance-seedream-5.5`** (`background: transparent`, 192×192). Transfer: sandbox ffmpeg WebP export + CDN thumbnails (full generation PNG URLs 403 on VM).

# Timing (UTC, approximate)

- Start: 2026-12-26T02:39:18Z (job)
- End: 2026-12-26T03:05:00Z
- Active coding/asset work: ~55m (excludes async Seedream damaged-building worker `bc-f02cea0f`)

# Tests (measured)

- `npm run lint` — pass
- `npm run test` — 6902 pass / 1 fail (`U11261` terrain elevation, unrelated pre-existing on branch)
- `npx vitest run tests/unit/buildingCosmeticDamage.test.js` — 5 pass including `U09704` alpha QA
- `npm run build` — pass
- `npm run test:e2e:smoke` — pass
- `npm run test:e2e:changed` — (see run output)
- `node scripts/qa-building-damage-art-1419.mjs` — damaged 0 failures, rubble 0 failures; contact sheets under `/opt/cursor/artifacts/cfb-damage-art-1419-qa/`

# Outcome

Five Seedream rubble variants ingested to `docs/asset-sources/rubble-seedream-1419/`, repacked `building_rubble_3x3.webp`, prepared tiers rebuilt. Damaged buildings repaired (30/30 alpha QA). Pushed **only** `cursor/damage-art-1419-qa-2612-79ed`; **`dev`/`main` untouched**.
# 049 - Balanced ore seed crystal street distance and ore distribution tiers

## Summary
Map generation must keep early-economy access fair while adding richer ore distribution. Every party gets consistent near-base access when enough ore fields exist, center-focused fields when scarce, and additional deterministic spread fields when abundant.

## Functional requirements
- Provide a sidebar map-settings input for ore field count (`mapOreFieldCount`) that supports values from 0 to 24 and is persisted in local settings.
- Provide a sidebar map-settings input for total seeded ore value (`mapOreTotalValue`) that supports value steps of `1000` (one density-1 crystal / one base harvester load), is persisted in local settings, and defaults to `64000`.
- Provide a sidebar map-settings input for ore spread interval in seconds (`mapOreSpreadIntervalSeconds`) positioned to the right of `Total Ore Value`, persisted in host settings, and synchronized to remote clients as the authoritative host-controlled ore spread cadence.
- Edit sidebar map inputs in batches and regenerate through [Apply map settings](136-map-settings-apply-button.md). Startup URL overrides accept the full ore-field range, including zero.
- Ensure map generation is deterministic for the same seed and map settings.
- Ensure each generated ore field has one seed crystal in its center with regular ore around it.
- Distribute the configured total ore value evenly across generated seed crystals by allocating non-seed crystal density in 1000-value units; with total ore value `0`, only seed crystals are generated.
- Ensure the initial non-seed ore around each seed crystal follows an outward-to-inward density gradient so outer tiles are the least dense reachable ore and the starting field cannot collapse into only density-5 non-seed ore.
- Distribution rules by Ore Field Count (OFC):
  - If `OFC < number of parties`, all ore fields are placed around the center of the map.
  - If `OFC == number of parties`, each party gets one near-base ore field.
  - If `OFC == number of parties + n`, the next `n` fields are added around the center, capped at 4 center fields in total.
  - Any additional fields beyond that cap are placed as spread/random fields across the map.
  - Relocate a blocked spread center to deterministic passable ground, clear of the other planned centers, when a valid replacement exists.
- Keep near-base fairness behavior when near fields exist: each party near-base seed crystal should remain around 24-36 street tiles from its base and be street-reachable.
- Keep default ore spread interval 3x slower than previous baseline.

## Acceptance criteria
1. Given `OFC=0`, map generation produces zero seed crystals and no ore fields.
2. Given `OFC < parties`, all generated fields are center-distributed (no required near-base fields).
3. Given `OFC == parties`, each party has one near-base ore field.
4. Given `OFC > parties`, up to 4 total center fields are used before additional fields become spread/random.
5. Given unchanged seed + map settings, regenerated maps are identical.
6. Given changed seed with same map settings, ore field layout changes.
7. Given `mapOreTotalValue=0`, generated maps contain only seed-crystal ore tiles (no additional non-seed ore tiles).
8. Given `mapOreTotalValue=N`, total non-seed ore value equals `N` in 1000-value increments and is distributed evenly per seed cluster (difference at most one 1000-value step between clusters when `N` is not divisible by seed count).
9. Given a generated ore field with seed density above `1`, outer non-seed ore tiles are never denser than inner non-seed ore tiles from the same field.
10. Given the host changes ore spread interval in Map Settings, remote clients inherit the same ore spread cadence and cannot override it locally.
11. Given changes to the sidebar map settings, applying the changes regenerates the map.
12. Given a low non-seed ore budget for a field, the generator spreads density-1 ore across multiple connected non-seed tiles before increasing any inner tile above density 1.

## Validation
- E00065 (`TEST-8c8ccd970e6349d5a15baa4288fece14`) verifies OFC=0, center/near/spread distribution, and deterministic regeneration through the Apply action.

Audit evidence: [Qwen batch 8](../docs/spec-audit-qwen-batch8.md) row 17 sampled the OFC tier rules, the near-base 24–36 tile fairness window, deterministic regeneration and the outward-to-inward density-gradient source against `src/gameSetup.js` (`getOreDensityForDistance`, `allocateOreFieldCandidateDensities`, `createBalancedOreClusterCenters`, `applySeedCrystal`), E00065 and U07516 at commit `81e1a980a9782e5d956f80163178b1a07bbedee2`. Status: partial for the sampled clauses; acceptance criteria 7–9 (total-value allocation, per-cluster evenness) and 10–12 were not sampled, and E00065 measures Manhattan distance from base centres rather than street-tile distance. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report. Independent review: The distance metric is Manhattan rather than street-tile distance, and the density gradient and full tier boundaries lack inspected assertions.

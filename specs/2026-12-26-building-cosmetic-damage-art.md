# Building cosmetic damage art (FEAT-8e783c762f2b449f95ed648f0e4ebc4b)

Cosmetic rendering only: no health, damage, weapon, collision, or placement logic changes.

## Damaged map sprites

- Every player-facing building map image in `buildingImageMap` plus `mineClearance` has a matching `public/images/map/buildings/damaged/*_damaged.webp` asset and prepared layer `building:<type>:damaged`.
- `isBuildingHeavilyDamagedForCosmetics` returns true only when `health / maxHealth < 0.25`; exactly 25% and above keeps the intact `base` layer.
- `BuildingRenderer` swaps prepared/base vs damaged layers; turret barrels/tops stay on the existing layer stack.

## Destroyed 3×3 rubble

- Five grouped `building_rubble` decals live in `building_rubble_3x3.webp` (see `building_rubble_3x3.json`).
- `setBuildingDebrisDecals` assigns one stable `variantSeed` per building footprint (from `building.id`, map origin, and map seed).
- `MapRenderer` requests grouped debris with `requiredAllTags: ['building_rubble']` when the footprint is 3×3; other footprints keep existing debris sheets.

## Tests

- Unit: `tests/unit/buildingCosmeticDamage.test.js`, `tests/unit/tileDecals.test.js` (`U09704`).
- E2E: `tests/e2e/buildingCosmeticDamage.test.js` (`E09931`) at desktop and phone widths.

## Assets

Provenance: `docs/asset-sources/building-damage-art-1419.json` (Grok Imagine via Cursor `GenerateImage`).
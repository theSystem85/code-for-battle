# Land relief combat range

FEAT-625588329f874b449e6f4cd0bd7c24c4, FEAT-0a09eb999bf5412eae0003d7b348e245

## Effective height

Combined combat height is `cliffLevel` (whole terrace tiers plus `0.5` ramp midpoints) plus signed integer `landLevel` on ordinary land. Each relative tile of height changes ground weapon range by one map tile: downhill extends range, uphill shrinks it (minimum zero). Ground units in the existing tank roster, howitzers, and ground-targeting defence buildings (`turretGun*`, `rocketTurret`, `teslaCoil`, `artilleryTurret`) share the rule. Airborne and naval units, flyers as targets, and minimum howitzer range are unchanged. Passability, pathfinding, and saves without `landLevel` stay as before.

Building footprint center in tile coordinates sets defence height; unit center (`x + TILE_SIZE/2`) sets unit height, matching terraces.

## Generation bounds

`mapLandMaxLevel` and `mapLandDeepLevel` (0–10, default 1) bound random relief magnitudes in `reserveRelief`. Each successful ellipse stamps one uniform level for every cell in the blob.

## Display

Selected ground units keep the yellow 20% annulus when effective range exceeds nominal flat range (target elevation or level zero when idle). Selected defensive buildings stroke their range at the elevation-adjusted distance and use the same yellow fill between nominal and effective when higher.

## Tests

`tests/unit/reliefFireRange.test.js` — U11288–U11291 cover height math, turrets, air/naval, and `generateMap` extrema.

`tests/e2e/reliefFireRange.test.js` — downhill engagement distance and range ring pixels.

`npm run test:unit` includes updated `plateauAccess` coverage.
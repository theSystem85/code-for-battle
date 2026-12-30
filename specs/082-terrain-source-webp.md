# Terrain source WebP conversion

## Requirement

All raster source assets in `public/images/terrain/source` (runtime biome ground: meadow, soil, snow, sand) and `assets-src/terrain/` (build-only compiler inputs, moved out of `public/` on 2026-10-15 so they no longer ship) must use WebP with quality 85. Terrain compiler scripts must reference the WebP filenames, while generated atlas outputs remain unchanged.

## Verification

- Confirm the source directory contains no PNG raster assets.
- Run `npm run lint:fix:changed` and `npm run test:unit`.

Audit evidence: [Qwen batch 3](../docs/spec-audit-qwen-batch3.md) row 3 sampled the WebP-only terrain source enumeration and the absent PNG rasters against the tree and compiler scripts at commit `11a71a7b8718170f87de3d69f604243d08c01ec6`; [batch 4](../docs/spec-audit-qwen-batch4.md) re-verified the cited references unchanged at `9501dfcbee05237a753df191861a0e9a4018848d`. Non-normative evidence snapshot: the sampled claims are source-aligned; the spec's own verification commands were not executed, no tests were run for it and no manual QA is claimed.

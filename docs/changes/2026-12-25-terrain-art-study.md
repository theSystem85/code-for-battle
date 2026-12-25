# Standalone terrain recess artwork study

The [interactive comparison](../../public/docs/terrain-study-20261225/index.html) shows three original, deterministic decorative recesses (meadow bowl, split shelf and clay bend) against flat ground. It is an isolated art preview, not a game feature. The road, structures and foliage remain foreground layers; the examples use synthetic artwork rather than the live map. It has no connection to game state, terrain editing, damage, movement, or other simulation behavior. No tile-height simulation or elevation implementation is included.

The preview is available at `/docs/terrain-study-20261225/index.html` on a build that includes this commit. At narrow widths the panels stack. A focused browser fixture checks that toggling restores identical pixels, the three shapes are distinct, broad floors and directional shading exist, and selected foreground regions remain identical. Run `node --test docs/design-reviews/terrain-study-20261225/preview.test.mjs` with Playwright and a separate local Chrome instance. An optional `CFB_TERRAIN_CAPTURE_DIR` writes visual captures only to the caller's chosen directory.

The art study is a partial result. Real map-tile seams, runtime performance, actual terrain integration and elevation artwork remain unverified.

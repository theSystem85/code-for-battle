# Spec 061: Bullet Impact Explosion VFX Polish

## Context
Bullet impact explosions should look more realistic and visually rich, but rendering must remain performant during heavy combat.

## Requirements
1. Explosion rendering uses layered visuals (plume + bright core) to improve readability and perceived realism.
2. Visual timing uses eased expansion and controlled fade so impacts feel energetic at start and dissipate naturally.
3. Add a lightweight shockwave-style ring variation to avoid a static circular look.
4. Optional ember accents must stay capped at a very low count per explosion to avoid frame drops.
5. Existing performance safeguards remain in place:
   - viewport/frustum culling
   - cached sprite reuse
   - bounded explosion sprite cache growth

## Acceptance Notes
- Multiple simultaneous bullet impacts should still render smoothly on typical desktop and mobile targets.
- No per-frame dynamic canvas sprite generation should be introduced in the hot path.

## Follow-up (2026-04-16): Unit Destruction Timing Sync
1. When a unit reaches `hp <= 0`, keep the unit frozen in-place for `2000ms` before final destruction cleanup.
2. The delayed cleanup moment must trigger both:
   - destruction explosion visual spawn
   - positional explosion audio
3. Wreck registration/remnant creation must occur after the same delay so wrecks and explosion timing stay in sync.
4. While frozen, the unit must remain visible with its normal live-unit appearance (no wreck grayscale/dead replacement during the delay window).
5. During the freeze window, smoke output is intentionally intensified and darkened versus normal critical-damage smoke.
6. Freeze-state tanks must preserve their pre-destruction turret/body orientation during the delay window, and wreck creation must inherit that same frozen turret/body angle.
7. Destruction explosion scale is increased by 30% relative to baseline and must render above the exploding unit image layer.
8. Destruction sprite-sheet textures must be prewarmed/cached before delayed explosion start to eliminate first-frame stutter.
9. Black-edge/halo artifacts around fire/explosion sprite content should be aggressively suppressed during sprite processing so the map render matches SSE preview quality.

## Follow-up (2026-04-19): Freeze-Window HP Visibility
1. Units in the delayed-destruction freeze window (`hp <= 0` with destruction not yet finalized) must not render a health/HP bar.
2. This suppression applies even if the destroyed unit remains selected during the freeze window.

## Follow-up (2026-04-14): Generic Sprite-Sheet Destruction Explosions
1. Add a reusable sprite-sheet animation abstraction that derives tile size and frame grid from asset filename format:
   - `<tileWidth>x<tileHeight>_<cols>x<rows>_<anything>.webp`
2. The animation system must be generic (no explosion-specific metadata/constants inside the parser/renderer).
3. Frame selection is time-based and deterministic (`elapsed/duration`) with left→right then top→bottom traversal.
4. Destruction of units/buildings/factories spawns exactly one centered one-shot animation instance.
5. Explosion sprite-sheet rendering uses additive blending and restores previous blend state after drawing.
6. Expired one-shot animations are cleaned up automatically and should not leak over time.
7. Hot-path rendering must stay performant for large concurrent counts (no per-frame metadata parsing, no per-frame image creation).
8. Sprite-sheet source cropping must remain correct across retina/non-retina displays by using texture dimension-aware source tile calculation, not assumptions tied to canvas DPR.
9. Black background pixels in additive sprite sheets must be treated as transparent in final output (no visible black boxes during explosion playback).

## Follow-up (2026-04-17): Persistent Terrain Decals from Combat Events
1. Projectile impacts from unit-fired attacks stamp a persistent `impact` decal on the impacted tile.
2. Unit destruction stamps a persistent `crater` decal on the unit's explosion tile.
3. Building/factory destruction stamps persistent `debris` decals across every tile in the destroyed footprint.
4. Each map tile stores at most one decal at a time; newer decal events replace older tile decals.
5. Decal variation is selected pseudo-randomly using map-seed-driven deterministic selection so outcomes are reproducible for a given simulation.
6. Map tile save/load payload must persist decal state (including deterministic variant metadata) so reloads retain exact visual decals.
7. Rendering order must keep ore/seed overlays above decal overlays when both exist on the same tile.

## Follow-up (2026-04-18): Combat Decal Sheet Visibility and SSE Access
1. The bundled combat decal sheet `public/images/map/sprite_sheets/debris_craters_tracks.webp` must be listed in the indexed/default SSE static-sheet sources so it is selectable and editable in the Sprite Sheet Editor without manual local setup.
2. Black-key transparency processing for integrated sprite sheets must support sheet-specific thresholds so very dark decal art can preserve visible marks while still removing the black sheet background.
3. The bundled combat decal sheet must use tuned black-key thresholds that keep `impact`, `crater`, and `debris` details visibly readable on terrain tiles instead of keying out most of the decal itself.

## Follow-up (2026-04-18): Crater Priority and Default Combat Decal Fallback
1. A tile that already contains a `crater` decal must not be downgraded to `impact` by later projectile-hit decal events on that same tile.
2. Howitzer-fired shells must always stamp a `crater` decal on their impact tile rather than an `impact` decal.
3. Artillery turret-fired shells must always stamp a `crater` decal on their impact tile rather than an `impact` decal.
4. Persistent `impact`, `crater`, and `debris` decals must continue to render through the bundled combat decal sheet even when custom sprite sheets are disabled.
5. When custom sprite sheets are enabled but provide no decal-tagged tiles for `impact`, `crater`, or `debris`, runtime must fall back to the bundled `images/map/sprite_sheets/debris_craters_tracks.json` metadata and its corresponding sheet image instead of dropping back to flat-color decal placeholders.

## Follow-up (2026-04-18): Remove Legacy GPU Decal Underlay
1. When procedural GPU terrain rendering is active and decals are rendered by the 2D map pass, the WebGL terrain batch must not also emit its legacy flat-color decal fallback for those same tiles.
2. In the non-custom-sprite path, a decal tile must show only the terrain tile plus the decal art itself; no semi-transparent gray/brown intermediate layer may remain beneath the decal.

## Follow-up (2026-04-18): Water Tile Decal Guard
1. `impact` decals must not be stamped on tiles whose terrain type is `water`.
2. `crater` decals must not be stamped on tiles whose terrain type is `water`.
3. `debris` decals remain allowed for destroyed structure footprints, even when any covered footprint tile is `water`.

## Follow-up (2026-09-22): Networked decals and impact alignment
1. Host snapshots include every live map decal (`impact`, `crater`, `debris`) and clients replace local decals with that list, so mid-match and late-joining clients show the same craters and debris as the host.
2. Explosion and bullet-impact effects stay in world pixels. Clients rebase effect age onto the simulation clock and do not add a second camera, tile, or center offset.
3. Client parabolic shells and ballistic rockets replay the host arc. Linear bullets dead-reckon from the snapshot velocity so impacts are not left a snapshot interval behind the detonation.

## Howitzer presentation (IMP-e867df83b49a4e8abbcc1341006665b8)

The existing visual event selects a howitzer profile. Its 240 ms flash reveals two spreading ground puffs, rising debris and radial sparks. Extra smoke slots at full detail drift upward. All motion uses existing simulation time and pooled particles. No gameplay commands, persistence, AI, production, controls or network changes apply.

At 16 simultaneous full-detail events the existing 24 slots each fill the 384 pool. Low detail uses 9 per event with a 128 cap. At 60 Hz the same 23,040 pool checks per second apply even at DPR 2 (4× logical pixel area). Only emission changes. Flash lifetime falls from 400 ms and no draws or buffers are added.

Run `npx vitest run tests/unit/impactVfx.test.js` (U99985). On verified hardware compare the same visible impacts and scrolling before and after at unchanged settings under performance_improvement.md. Hardware timing and Dev acceptance pending.

### Verified feature-specific GPU comparison (2026-12-29)

Visible headed Chrome on the Mac Studio, actual Apple M5 Ultra Metal ANGLE; CDP confirmed hardware accelerated 2D canvas, GPU compositing and rasterization. Same 1280×800 CSS viewport / DPR 2, 16 simultaneous synthetic presentation events, 384 pooled slots, identical camera movement and repeated event interval, same quality. Two before and two after runs in ABBA order, 300 measured frames/run after 30 warmup frames.

| Metric | Before | After |
| --- | --- | --- |
| Presented rAF rate | 75.00–75.01 FPS | 75.00 FPS |
| Frame p95 | 13.8–13.9 ms | 13.8–13.9 ms |
| Frame p99 | 14.2 ms | 14.3 ms |
| Worst frame | 14.3 ms | 14.4 ms |
| Frames above 17.1 ms | 0 / 600 | 0 / 600 |
| CPU submission p95 | 0.7–0.8 ms | 0.7 ms |
| CPU submission p99 | 0.8–0.9 ms | 0.7–0.8 ms |

No measurable feature-specific throughput loss; no separate GPU timestamp or full-map acceptance claimed. Full game scrolling under a loaded map, mobile hardware and user aesthetic acceptance remain pending.

Reproduce from the current checkout without touching application state: copy the pre-change visual module to a temporary sibling (`git show e9b69028:src/rendering/vfx/impactVfx.js > src/rendering/vfx/impactVfx.before-benchmark.js`), create a temporary `benchmark-impact.html` containing a 1280×800 CSS-sized canvas, start `npm run dev -- --host 127.0.0.1 --port 4193 --strictPort`, then run `node scripts/performance/impact-vfx-ab.cjs`. Remove only those two temporary fixture files afterwards. The harness stops if the hardware canvas check fails. Real Chrome E99994 confirms actual rendered flash brightness, bilateral dust and complete expiry from a synthetic presentation event. No gameplay is invoked.

### IMP-e867df83b49a4e8abbcc1341006665b8 revision 2

The existing flash slot draws a soft trailing crest from 0–110 simulation ms and a continuous ivory-to-amber bloom from 55–240 ms. Five shared vector gradients are prepared per display configuration. Dynamic geometry rasterizes at canvas density with no sprite resizing. At 16 events and DPR 2, the maximum 184 CSS px wave bounds at fixture size cover 16 × 368² backing pixels before culling. Dust, smoke and marks each replace four fills with one. Pool limits, fog, pause and other profiles stay unchanged. No gameplay state, commands, AI, production, save or network changes apply.

Run the fixture procedure above with baseline 0ae2887f and Vite --configLoader runner. Headed Chrome confirmed Apple M5 Ultra Metal accelerated Canvas2D at DPR 2. Each ABBA comparison measured 600 frames per side. First baseline averaged 75 FPS with 14.4 ms maximum. Candidate runs recorded 72.36 and 75 FPS with one unexplained 160.4 ms interval and CPU submission maximum 0.6 ms. Isolated repeat gave 74.98–75.01 FPS baseline and 74.99–75.00 candidate, both p95 14.3 ms, p99 14.3–14.4 ms, max 14.4 ms, zero missed 16.67 ms deadlines. CPU submission p95/p99 was 0.5–0.7/0.7–0.9 ms baseline and 0.4/0.5 ms candidate. GPU timestamps, GC, full-map acceptance and independent verification remain pending.

U99985 checks both detail levels and prepared paint reuse. E99994 samples the crest at 15 and 48 ms outside the central debris, then checks adjacent alpha values across the bloom at 130 ms.

Root added U99997 for the distinct leading crest before bloom and zero new frame gradients, and E99995 for the identical pixel-level sequence at low quality (nine slots). Both passed; the existing full-quality E99994 also passed after integration.

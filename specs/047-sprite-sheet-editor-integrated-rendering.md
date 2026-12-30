# 047 - Sprite Sheet Editor and Integrated Tile Rendering

## Summary
Add a new Sprite Sheet Editor (SSE) modal in Map Settings that allows tile segmentation and per-tile tag authoring on sprite sheets, then apply this metadata to an optional integrated sprite-sheet rendering mode used by both map editor and gameplay.

## Follow-up (2026-09-24): Retire legacy individual tile assets

- Runtime terrain and resource rendering must not load or select individual map tile assets or the generated `map_sprites` atlas.
- Grass-tile discovery and its JSON contract are retired; land classification comes from SSE tags (`passable`, `decorative`, and `impassable`).
- The map editor preview and occupancy classification must resolve terrain art and classification through SSE metadata. Animated/procedural water remains the explicit water fallback when no tagged SSE water tile is available.
- Legacy grass-tile generation scripts and tests must be removed together with their asset references.
- Enabling custom sprite sheets must classify land without recursively re-entering land selection. Land candidates and fallback tiles must come exclusively from the currently enabled SSE sheets; disabled sheets must neither load nor render.
- Performance note: land selection runs once per rendered land tile and during occupancy rebuilds. Enabled-sheet land candidates are therefore indexed once per SSE configuration generation; classification performs only hash arithmetic and bounded array lookups, with no per-tile `Set`/`Map` construction or candidate-array filtering.

## Goals
- Add `Sprite Sheet Editor` button under Map Settings.
- Add SSE modal with existing modal styling conventions.
- Support per-sheet controls:
  - tile size (default `64`)
  - border width (default `1`)
  - add tags
  - one active tag radio selection
  - zoom controls: in, out, 100%, snap-to-canvas
  - grid visibility toggle
  - label visibility toggle
  - red tag overlay visibility toggle
- Support click and click-drag tile tagging on sheet canvas.
- Persist per-sheet metadata across sheet switches.
- Add `Apply tags` action that updates runtime metadata and exports JSON.
- Add `Apply current tag to all tiles` action.
- SSE runs fullscreen by default and does not expose maximize/non-fullscreen modes.
- Remove the top bar; place close action in sidebar bottom action row (left of apply).
- Remove canvas scrollbars and use right-click + drag panning with inertia (map-like navigation).
- Fit sprite sheet to canvas by default (`snap-to-canvas`) when opening/loading sheet.
- Use edge-to-edge layout with no extra gutters between sidebar and canvas; sidebar visual style follows main game sidebar.
- Red tile overlay highlights only tiles tagged with the currently selected active tag.
- Tag labels (when enabled) remain visible for all tagged tiles regardless of active tag selection.
- Applying tags immediately commits generated JSON into game runtime memory/state for next map regenerate/reload usage.
- Map Settings includes SSE biome selector (`soil`, `sand`, `grass`, `snow`) that defines preferred tag family for integrated land fill rendering.
- Integrated land tiles resolve strictly from the selected biome tag family (no generic passable/decorative fallback randomness).
- Integrated land tiles preserve legacy passable/decorative/impassable likelihood while resolving within the selected biome tag family.
- Tiles tagged with `<biome> + decorative` are used only for decorative land-class tiles of that biome, never for normal passable land.
- Add `rocks` to SSE default tag options for rock tile mapping.
- Integrated rendering falls back to legacy non-SSE textures per tile type (`land`, `street`, `water`, `rock`) when the required SSE tag bucket is missing.
- Add map setting checkbox for integrated sprite-sheet mode.
- Preserve passability semantics:
  - `impassable` blocks movement like current impassable behavior
  - `passable` and `decorative` remain traversable
- Keep current runtime tile-size/grid behavior unchanged, while storing normalization metadata with target `64` in exported JSON and warning on upscaling.
- Keep renderer cache invalidation chunk-based and compatible.

## Data Contract (SSE JSON)
```json
{
  "schemaVersion": 1,
  "sheetPath": "images/map/sprite_sheets/dt_grass_1024_q85.webp",
  "tileSize": 64,
  "borderWidth": 1,
  "tags": ["passable", "decorative", "impassable", "street"],
  "columns": 8,
  "rows": 8,
  "runtimeNormalization": {
    "sourceTileSize": 62,
    "targetTileSize": 64,
    "scale": 1.0322580645,
    "requiresUpscale": true
  },
  "tiles": {
    "0,0": {
      "tags": ["passable", "grass"],
      "rect": { "x": 1, "y": 1, "width": 62, "height": 62 },
      "col": 0,
      "row": 0
    }
  }
}
```

## Integration Notes
- Runtime mode flag lives in `gameState.useIntegratedSpriteSheetMode`.
- Active metadata lives in `gameState.activeSpriteSheetMetadata` + `gameState.activeSpriteSheetPath`.
- `TextureManager` resolves map tile draw source from SSE tag buckets when mode is enabled.
- `MapRenderer` chunk cache redraw now also keys by integrated metadata signature.
- Occupancy map checks integrated tile tags and treats `impassable` as blocked.
- Legacy non-SSE terrain rendering uses seamless quality-85 WebP source materials from `images/terrain/source/`: meadow grass, muted olive-brown soil, snow, and sand. The Map Settings biome selection applies to this base ground even when custom sprite sheets are disabled; structures, roads, resources, and decals remain independent overlays.

## Acceptance Criteria
- SSE modal opens/closes from Map Settings and uses consistent modal visual language.
- Switching sheets loads immediately and preserves edits from previous sheet.
- Tagging supports click and drag; toggling same active tag on tile removes it.
- Grid and label visibility toggles work.
- Red tag overlay visibility toggle works.
- Zoom controls update canvas zoom and support snap-to-canvas + direct 100% reset.
- Apply-current-tag-all marks every segment tile with active tag.
- SSE opens in fullscreen with no top bar.
- Right-click drag pans canvas and continues briefly with inertia.
- Default opening scale matches fit-to-canvas scale.
- Changing active tag updates red tile overlay visibility immediately.
- After `Apply tags`, runtime uses freshly generated JSON without requiring SSE reopen.
- Applied tags export JSON and update runtime data.
- Mode checkbox switches between legacy and integrated rendering path.
- Changing SSE biome immediately updates integrated land tile selection to that biome-tag bucket.
- Decorative biome-tagged tiles are selected only when land-classification resolves to decorative at legacy distribution likelihood.
- Non-SSE decorative land fallback is allowed only if zero SSE candidates exist for `<selected-biome> + decorative`; do not mix SSE decorative and legacy decorative sources when SSE candidates are available.
- `rock` map tiles use `rocks` (or legacy `rock`) tag bucket when present, else fall back to legacy non-SSE rendering.
- Movement blocking matches existing behavior for `impassable` in integrated mode.
- No full-map forced redraw on each paint step; chunk-based invalidation remains in place.

## Verification

- `npm run lint:fix:changed` completed successfully.
- `npm run test:unit` passed: 160 files, 3,896 tests.
- Asset validation confirmed `meadow.webp`, `soil.webp`, `snow.webp`, and `sand.webp` are 1024×1024 WebP files encoded at quality 85 by the conversion step. Grass intentionally uses only the original meadow material after visual review.
- Opt-in command `PERF_BENCHMARK=1 PERF_BENCHMARK_DURATION_MS=6000 PERF_ENFORCE_FIXED_BUDGET=1 PERF_MOBILE_FIXED_MIN_FPS=8 npx playwright test tests/e2e/mobileFpsRegressionBenchmark.test.js --project=chromium --reporter=line` executed the live scene but failed the existing desktop assertion: desktop 54.11 FPS (required >60), mobile 7.22 FPS, average mobile CPU render 47.27 ms, mobile heap 57.5 MB. No before/after regression comparison was available in this environment; this result is recorded as a baseline/environment gate failure.

Audit evidence: [Qwen batch 8](../docs/spec-audit-qwen-batch8.md) rows 6–8 sampled the retired-sheet cleanup/filtering, the always-procedural-water handling of a stored `useProceduralWaterRendering` value and the enabled-sheet-only land classification against `src/ui/spriteSheetRegistry.js`, `src/config.js` and the U02646/U02648/U04448/U04449 assertions at commit `81e1a980a9782e5d956f80163178b1a07bbedee2`. Status: partial — the U02648/U04448 bodies are inspected; the retired-whitelist migration and multi-sheet pooling are title-level, and the ignored stored water flag is source-only. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report.

## Follow-up (2026-04-15): Version B Animated Sprite-Sheet Editor
- SSE sidebar now has mode tabs:
  - `Static` (existing tile metadata workflow)
  - `Animated` (new animation sequence tagging workflow)
- Animated mode requirements:
  - Sprite-sheet selector lists assets from `public/images/map/animations` index.
  - Default animation tag is `explosion` (users can add more tags dynamically).
  - Tagging marks frame membership for animation sequences; frame order is left→right, top→bottom.
  - Canvas overlay displays white frame-number labels near bottom-left and reindexes immediately on sequence edits.
  - Sidebar preview panel renders selected-tag animation with play/pause, loop toggle, and duration/frame count display.
  - Applying animated tags immediately updates runtime animation metadata used by in-game destruction VFX.
  - Preview must render correctly for cached processed textures (no blank preview when tags are valid).
  - Grid overlay uses dashed lanes when border width is `0`; otherwise line width follows configured border width.
  - Sidebar remains scrollable without visible native scrollbar tracks and tag radio list remains fully reachable.
  - Border-width input must preserve literal `0` (not fallback to default), so dashed lane mode can be toggled reliably.
  - Action controls stay anchored at sidebar bottom while tag list remains visible above.
  - Preview button state returns to `Play` when non-loop playback reaches the end.
  - Static tab must never show animated preview output; preview is exclusive to Animated tab.
  - Editor supports independent row-height configuration (`rowHeight`) separate from tile width (`tileSize`).
  - Whenever a sprite sheet is loaded (both Static and Animated modes), show its image resolution directly below the sheet selector and provide an `(i)` info bubble that opens on hover/click to display full image metadata in a popover.
  - Static mode must always fully disable animated preview rendering/RAF updates (no visible preview and no hidden background animation work).
  - Animated preview RAF loop may only run while the SSE modal is open in Animated mode, so gameplay framerate is not reduced when SSE is closed.
  - Metadata popover should open to the right of the `(i)` button and stay readable near viewport edges (no side clipping).
  - Animated preview panel must include a `Background` checkbox beside `Loop`; when enabled, preview renders on a grass-like map tile backdrop so black-key transparency/additive blend quality can be inspected in-map context.
  - Metadata popover must render above the SSE workspace/canvas layer (no clipping behind/right of sidebar due stacking context).
  - Static mode must hide animated preview panel using effective `display: none` behavior.
  - SSE canvas accepts drag-drop image files in both Static and Animated modes, adds dropped images to current-mode selector list in-browser only (non-persistent), and auto-selects/loads dropped image immediately.
  - Dropped image paths (blob/data URLs) must animate in preview after tagging; animation instance creation/texture loading cannot rely exclusively on filename-encoded metadata for such temporary assets.
  - `Apply current tag to all tiles` must behave as a toggle: when all tiles already contain active tag it switches to remove mode and removes that tag from all tiles.
  - Runtime map rendering of sprite-sheet explosions must visually match SSE preview blending (no dark/black aura fringe) by using equivalent additive draw characteristics.
  - Bundled destruction VFX defaults must boot from `public/images/map/animations/explosion.webp` plus `public/images/map/animations/explosion.json` at startup, so the tested sidecar metadata drives explosions even before the SSE modal is opened or `Apply tags` is clicked in the current session.
  - SSE metadata now includes `blendMode` with values `black` or `alpha`; `black` removes near-black backgrounds for sprite-sheet-backed map tiles and keeps additive animation rendering, while `alpha` uses the source image's native alpha channel with normal source-over compositing.
  - Map Settings label for the integrated runtime toggle is now `Custom sprite sheets`.
  - When custom sprite sheets are enabled but the active SSE metadata contains no `water` tag bucket, runtime water must continue to fall back to the default procedural water renderer.
  - Integrated `rock` tiles with transparent custom sprites must render over a land underlay so the cleared background reveals terrain instead of empty black.
  - When custom sprite sheets are enabled without any tagged SSE water tiles, the renderer must keep the legacy GPU procedural-water appearance rather than downgrading to the CPU-only fallback look.
  - In that GPU water-only fallback mode, water SOT/coastline smoothing must remain enabled on the 2D pass so coast edges match the normal non-custom rendering.
  - When SSE `water` tags are present, integrated mode must render those tagged water tiles through the SSE path instead of switching back to the legacy GPU procedural terrain path.
  - When no SSE `water` tags are present, the top 2D terrain canvas must not repaint opaque water base tiles over the GPU procedural-water fallback underneath.
  - When SSE `water` tags are present, water SOT/coastline overlays must also render from clipped SSE water tiles, not from the procedural water renderer.
  - When SSE `water` tags are absent and the GPU procedural-water fallback is active, the top 2D terrain pass must also skip water SOT/coastline overlays so no polygonal water artifacts remain above the GPU water layer.
  - Integrated runtime tile selection must compose all enabled static sprite sheets that provide tagged tiles; for any requested tag, candidates from every enabled sheet are pooled so selection can mix variants across sheets deterministically.
  - Sheets without any tagged tiles must be excluded from runtime loading/candidate pools to reduce memory usage.
  - Static metadata precedence is: localStorage sidecar override first, bundled sidecar JSON fallback. In active multiplayer sessions, runtime must bypass local overrides and use bundled sidecar metadata only.
  - Map Settings must expose a per-sheet checkbox list (visible only when `Custom sprite sheets` is enabled) to control which static sheets are eligible at runtime; list viewport is capped to 5 visible rows with scrolling.
  - When tags are applied to a non-default sheet uploaded on-the-fly (e.g. dropped blob/data/local-upload path), that sheet must also appear in the same checklist, be auto-selected by default for runtime, and contribute tagged candidates to integrated map rendering.
  - Tagged metadata from those uploaded on-the-fly sheets must remain available for integrated runtime composition even after checklist toggles/re-applies in the same session (not just on the initial apply callback).
  - Integrated runtime image loading must treat `blob:` and `data:` sheet paths as direct URLs (no leading `/` rewrite), so uploaded sheet images can actually be decoded and rendered.
  - Whenever the `sprite sheets to use` checklist changes, the map must fully rerender by recomputing the SOT mask and invalidating all terrain chunks before the next frame.
  - For on-the-fly uploaded sheets in that checklist, the UI label must show the uploaded filename/display name (e.g. `my_sheet.webp`) rather than the raw `blob:`/`data:` URL string.
  - In that same no-water GPU fallback mode, the WebGL water-only batch must not emit clipped water-SOT triangle instances either; it should render only unclipped procedural water tiles.
  - The no-water GPU fallback must apply that water-SOT suppression in the active base-layer path too, not only in the overlay-only path; any SOT that would render into water must be skipped there.
  - That suppression must stay host-aware: skip SOT hosted on water tiles in the no-water fallback, but preserve land/street-hosted `type: water` SOT so coastline smoothing still appears against other terrain.
  - In the no-water custom-sheet fallback, those preserved `type: water` coastline SOT triangles must be rendered by the WebGL water shader, not the 2D procedural-water routine, so they visually match adjacent procedural water tiles.
  - Because those coastline `type: water` triangles come from the GPU underlay, the top 2D pass must cut that triangle out of the land/street base tile instead of repainting over it.
  - SSE drag/drop import must also accept JSON metadata files and apply the imported tag payload to the currently loaded sheet immediately (same schema as `Apply tags` export).
  - Static-mode import uses `tiles` tag assignments directly; animated-mode import must support exported animation metadata by reconstructing tile tag membership from frame indices/rects.
  - After JSON import, tag radio list, canvas overlays, animated preview, and runtime callbacks must refresh instantly without reopening SSE.
  - SSE sidebar must include a `Reset all tags` action that clears all current tile-tag assignments for the active sheet while keeping tag definitions available.
  - On mobile SSE modal layouts, the sidebar must support swipe-left hide and swipe-right reveal parity with the main game sidebar; when hidden, a bottom-left menu toggle button reopens it and the spritesheet canvas/workspace expands to full modal width.
  - Mobile/touch SSE must support tap-drag tile painting on the spritesheet canvas (same behavior parity as desktop click-drag painting), keep the menu-toggle hidden whenever the sidebar is expanded, and add safe-area-aware top/bottom sidebar padding to avoid iOS/browser bar overlap.


## Follow-up (2026-04-26): Major sprite sheets default compilation
- Runtime defaults must use the separated tagged sprite sheets for streets, crystals, combat decals and the biome decorative (`dt_*`) sheets. Plain ground always comes from the organic terrain art. The retired `major_sprite_sheet_default` must not be generated, indexed, selected, or loaded.
- Stored selections that only reference the retired major sheet must migrate to all available separated default sheets.
- The production build must not compile or regenerate a combined major sprite sheet.
- Major sprite sheet metadata must preserve merged tags and tile rect mappings so opening it in SSE immediately restores combined tag overlays.
- Existing per-sheet options remain available in UI lists/checklists for manual override and debugging.

- Follow-up (2026-04-26, revision B): major-sheet metadata should support compact `tileEntries` encoding and runtime expansion; SSE should lazy-load sheet images on modal open instead of startup; grouped multi-tile assets in the compiled major atlas must be packed contiguously and arranged by ascending size buckets (all 1x1 rows first, then size-2 groups, then size-3, etc.).
- Follow-up (2026-04-26, revision C): generated major-sheet atlas outputs are build artifacts and must stay ignored by git; the build metadata stores per-tile image hashes and duplicate logical tiles must point at the first physical atlas tile with the same hash instead of copying identical pixels into the generated image again.

## Follow-up (2026-10-15): Sheet cleanup and shared registry
- `src/ui/spriteSheetRegistry.js` is the single list of bundled static sheets (`DEFAULT_SSE_SHEETS`), shared by Map Settings and the Sprite Sheet Editor. `public/images/map/sprite_sheets/index.json` must list the same sheets.
- Removed sheets: `seasons_1024_q90_2`, `seasons_1024_q90_3`, `rocks_64x64_1024x1024_q85` and `rockCliffsMountains_64x64_1024x1024`. They are listed in `RETIRED_SPRITE_SHEET_PATHS` together with the older `major_sprite_sheet_default` and the never-shipped editor fallbacks.
- On startup, stored editor metadata, applied metadata, the last-opened sheet and the selection list that reference a retired sheet are removed or filtered. Saved games that reference a retired sheet load with the active sheet cleared and fall back to the defaults.
- With custom sprite sheets on, any land cell without a decoration shows the default organic ground.
- The editor preview background uses `images/terrain/source/meadow.webp`.
- Water is always rendered procedurally (CPU pass, WebGL or WebGPU). The bitmap water files (`water_spritesheet.webp`, `water01.webp`, `water_animation.gif`), the classic water fallback and the "procedural water" settings toggle were removed; a stored `useProceduralWaterRendering: false` is ignored. Tone and saturation sliders stay.

# Generic circular display-overlay viewport culling (partial)

Neutral ring/disc geometry now has a pure screen-space bounds predicate. A stroked circle stays eligible while its painted annulus intersects the viewport, including offscreen-centre cases; it is culled when wholly outside or the viewport is entirely in the hole. Filled circles use the separate disc predicate. Scroll and zoom use the caller's existing logical screen coordinates. Invalid or unknown bounds conservatively do not cull.

The only scene integration is the existing selected local-owner ordinary hospital, gas station and vehicle workshop service circles, in the existing building-base presentation layer. The extra pass checks exact existing sprite-frustum exclusion, excludes sprites already in the visible-base list to prevent duplicate painting, and uses the existing ordinary radius formula without writing any service state. Foreign-owner display data is not inspected. No new circle is painted for an unrelated category, an unavailable building or a hidden entity. No gameplay, interaction, other unit/building overlays, or weapon-specific display branches were changed. The wider request remains partial.

## Isolated verification

- 18 focused Vitest checks (U10055–U10072): neutral disc and annulus edges, corners, tangent/margin, multiple scroll/zoom values, invalid input, deterministic independent geometry comparison; ordinary service display once, no duplicate sprite base, whole-outside culling, read-only state, own-only filtering.
- Five actual isolated Chrome checks (E10015–E10019), 2.7 s, using synthetic neutral Canvas and ordinary service metadata only. Browser fixture: [interactive bounds study](2026-12-25-circle-viewport-culling-demo.html).
- Actual raster: visible own ordinary ring = 450 pixels, max alpha 115 (one 45%-alpha paint); already-included base = 0 extra pixels; wholly outside = 0 pixels; returning to visible bounds reproduces the same 450 pixels. The metadata was frozen; no service radius field was added. Focused lint, unique test IDs and canonical TODO validation.

![Real Chrome test fixture](assets/circle-viewport-culling-20261225.png)

No measurement of overall game FPS, GPU cost, or full scene behaviour is claimed. No wider overlay integration was performed, so BUG-e820b6ba1d634342bdad4f1158c8c7cc remains `PARTIALLY_IMPLEMENTED`.

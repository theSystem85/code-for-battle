# SSE transparent source extraction

Source uploads are inspected once for alpha values below 255. Sources with actual transparency use eight-connected alpha contours rather than RGB brightness. Opaque sources keep the existing near-black and inner-cuts extraction. Mixed uploads retain the settings for both source types; each source uses its own detected mode.

Transparent extraction defaults to alpha > 0, no gap bridging, and at least two foreground pixels. Click and bulk extraction share these settings. Optional alpha cutoff (0–254), bridge gap (0–2 pixels), and minimum component size allow users to suppress faint noise or group detached nearby details. Pixels are copied with their original RGBA values; transparent holes stay transparent, and black sprite pixels remain opaque. Bridging groups components without painting gaps. Separate disconnected parts beyond the bridge distance remain separate sprites.

New sheets start with transparent pixels and export to WebP with alpha by default. Growth, sprite anchor/size changes, clearing, removal and compaction preserve transparent backgrounds. Existing opaque targets retain their black background behavior. Existing targets with transparency reserve all visible pixels, including pure black, during occupancy detection.

The tag list uses nonshrinking, wrapping rows, fixed-size radio controls and independent vertical scrolling on desktop and mobile.

All image analysis runs on source load or explicit extraction actions, outside gameplay rendering. No new binary assets are required. Hardware GPU performance acceptance is pending on qualifying hardware.

Audit evidence: [Qwen batch 13](../docs/spec-audit-qwen-batch13.md) row 6 sampled the transparent-extraction and tag-list requirements against `src/ui/sseIsolate.js` (`hasTransparency` :1–4, `validateAlphaOptions` :6–9, `isolateComponent` :13–68), `src/ui/sseDetect.js` (:6), `src/ui/sseExtend.js` (once-per-load detection :786, transparent targets :722, mask-free clear/growth :399–434) and `styles/spriteSheetEditor.css` (:204–274) with U05435–U05437, E00218 and E00219 at commit `dccaedbadf43e252e3118c0dd8680ab058ebaf97`. Status: partial — the extraction defaults, alpha-cutoff/bridge/minArea bounds, verbatim RGBA copies, transparent target behavior and the desktop/mobile tag-list layout all match the shipped code with inspected assertions (tests not run); the once-per-load call sites and occupancy-reserves-visible-pixels clause are source-only. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report.

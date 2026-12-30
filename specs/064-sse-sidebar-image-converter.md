# SSE sidebar image converter

## Summary
Add an expandable section in the Sprite Sheet Editor (SSE) sidebar (positioned before the Tile size input) that converts locally dropped images into `.webp` files and immediately downloads the converted output.

## Requirements
1. The converter is housed in a dedicated expand/collapse panel inside the SSE sidebar, before the Tile size control.
2. The converter supports drag-and-drop uploads (and optional file picker fallback) for `.png`, `.jpg`, `.jpeg`, and `.webp` sources.
3. Conversion is local-browser only (canvas-based) with no server upload.
4. Default conversion settings:
   - Compression quality: `90%`
   - Target resolution: `1024x1024`
5. The converter exposes exactly three numeric inputs:
   - Compression (%), range `1-100`
   - Width (px), range `1-2048`
   - Height (px), range `1-2048`
6. Converted files are downloaded immediately after each successful conversion.
7. Output filenames preserve the original base filename and use `.webp` extension.
8. A checkbox allows appending conversion suffixes to filename as `_q<compression>_<width>x<height>`.
9. SSE text/number controls shown in this area (converter fields and adjacent SSE numeric/text inputs) must use the same floating-label visual treatment as integrated main-sidebar text/number inputs.

## UX Notes
- Show concise status text for success/failure.
- Highlight drop-zone affordance while dragging files over it.

Audit evidence: [Qwen batch 11](../docs/spec-audit-qwen-batch11.md) rows 6–7 sampled requirements 1–9 against `index.html` (`#sseImageConverterAccordion` and its inputs before the Tile size control) and `src/ui/mapEditorControls.js` (`getSseConverterConfig` clamping, `buildConvertedFilename`, local-canvas `toBlob` download) at commit `569de9094a1f8bf2bb458f2d230bb60a502bf106`. Status: partial — every clause matches the shipped markup/JS (three numeric inputs with the documented ranges/defaults, `.png/.jpg/.jpeg/.webp` acceptance, local-only conversion, `_q<compression>_<width>x<height>` suffix, floating-label treatment), but no test references the converter and no assertion was inspected. Non-normative evidence snapshot: no tests were run, no conversion output was measured and no manual QA is claimed; open findings stay in the report.

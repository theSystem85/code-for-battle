# Compact map artwork

BUG-f8ff056b24c1711351a5fbc815299934 keeps independent coarse and final WebP pages per sheet. Try descending height shelves in 16-pixel width steps and retain the original layout if smaller. Preserve cell scale, group identities, gutters and manifest order. Build one sheet at a time. The 21 pairs total 71,071,728 decoded RGBA bytes, down from 110,099,416. Final pages alone use 56,200,192 bytes, down from 85,833,088. These are sums of dimensions times four. Resident usage depends on selection. The offline download can retain compressed files independently of image decoding.

BUG-da071d657337a561dbd42af597f03459 uses 32 ore and red cells in the private crystal sheet. Read tags from the manifest and use the original editor source only for recovery. Custom resource tags retain priority. Drop inactive decoded sheet references on selection changes.

FEAT-a9fb1efbbe2b453daed726b690d3ec0c prepares bridge variants by geometry per grid. Restores reuse matching variants. A refused canvas permits direct source drawing without the baked shadow until re-preparation. Normal drawing adds one numeric lookup per visible span, up to 32 per frame independent of DPR. No per-frame packing. Test with E00316 and E00317. Physical iPhone and 60 FPS acceptance pending.

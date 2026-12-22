# Apache map art: reference-conditioned surface restyling

Owner approved the reference-conditioned material-restyle option and smaller decorative rotor after reviewing the side-by-side game-size art comparison. The map body alone replaces the previous art; the Build Button, gameplay, flight behavior, and attachment coordinates are unchanged.

- Model: black-forest-labs/flux-3-image-klein, pinned revision 3b767ff9b5261d71645e2ec49d87d298d955238d; mflux 0.24.0 image-conditioned edit; q8, 1024×1024, 16 steps, seed 729.
- Input was the previous crop-restored map-art reference (SHA256 c065a16ba6e160abd34566030b9d64599f9ec65dc0fd22cef7241efd3c5fc431). The edit changed appearance only, preserving the existing visual layout; no additional structural features were requested.
- Generated opaque RGB image SHA256 008a1e65e49c5649ee5e33a5a6130d144ce96394f906eec3eb0d75d8122e1477, postprocessed approved RGBA candidate SHA256 28ef8888d5a35f8e2625005dc26c87f05acd331c51d21c0e5d9a35afb26ff10c. The committed 256×256 map WebP is lossless and has exactly identical decoded RGBA pixels.
- The previous source sheet and historical art process remain preserved. Body canvas geometry and anchor configuration are unchanged. Alpha silhouette overlap with crop-restored art is 96.4%, with comparable bounds.
- Decorative rotor art logical width is reduced from 48 to 40.8 CSS pixels (15%); the same factor applies to the prepared asset and raw-image fallback, with separate 1×/2×/3× prepared tiers. The original rotor art itself is unchanged.

The historical source-sheet builder remains a provenance artifact; running it is not the approved way to regenerate the new texture. Rebuild density variants from the committed lossless body WebP.

TODO: `IMP-5742d55133e049ccbbbff8585195a0bd`

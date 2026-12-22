# Local FLUX 3 Image Klein CFB style benchmark — December 22, 2026

This is **experimental evidence only**, not a production asset approval or a replacement for the existing CFB art skills. Comparisons used the publicly available civilian harvester, hospital, fire engine and fire department art; an ambulance was an additional style reference. No current asset was replaced.

## Reproducible conditions
- Model: `black-forest-labs/flux-3-image-klein`, cached revision `3b767ff9b5261d71645e2ec49d87d298d955238d`; `mflux 0.24.0`, MLX/Metal on Mac Studio.
- Independent prompt-only generation, q8, 1024×1024, 16 steps, seed 729. Distilled checkpoint: guidance ignored, negative-prompt option rejected.
- Twelve calibration samples: three competing wording variants A/B/C for four art modes (harvester and hospital). Four held-out samples: selected variant applied once to each fire engine / fire department mode. No retries or cherry-picking within a variant.
- All sixteen actual generations succeeded. Sum 151.34 seconds, median 9.37 s, range 9.19–10.65 s; peak reported MLX memory 6.70 GB (not total system use). Pre-run system memory free 64–69%; final 69%. One isolated image process at a time; no model-service stop or switch.
- All sixteen raw PNGs were verified RGB with no native alpha. The shown rough cutouts were **postprocessed** as a diagnostic only, never approved production RGBA.

## Outcomes

Scores are subjective visual checks on fidelity, camera, environment/matte, materials and target-size readability (0–2 each). A hard error overrides the numeric score. Presentation pass is not approval for production replacement.

| Mode | A / B / C calibration | Selected | Held-out result |
|---|---:|---|---|
| Unit button | 9 / 7 / 8 | A, concise photo | Fire engine 9/10, presentation pass; design differs from shipped reference |
| Unit map | 7 / 6 / 8 | C, direct 90° geometry | Fire engine 8/10 provisional; correct south-facing view, matte fringe needs cleanup |
| Building button | 8 / 7 / 7 | A, concise architectural photo | Fire station 8/10 but **FAIL**: five garage doors instead of requested four |
| Building map | 8 / 6 / 6 | A, concise footprint and matte | Fire station 9/10 provisional; clean perspective/matte, missing requested tower |

Long B phrasing often desaturated the sky, distorted proportions, or generated a nonuniform matte. Selected concise patterns got closer on this one seed, not a statistically broad model comparison. Color-matte edge p95 distance in RGB units for selected map renders was 6.16–7.07; longer hospital-map B/C produced 92.01/73.34 and obvious gradient/keying residue. All raw sprites require independent final alpha extraction, edge un-mixing, despill and inspection. Exact shape, feature count and approved scale are still hard quality gates.

See [tested prompt templates](templates.md) for executable settings and the four selected patterns. Historical context: [fire-art prompts](../../../docs/asset-sources/fire-art-prompts.md) are explicitly abridged, so selected prompts are reconstructed rather than verified verbatim historical prompts. Original [unit](../../new-unit/SKILL.md) and [building](../../new-building/SKILL.md) skills remain unchanged.

## Air/water + fire-card extension

Seven additional q8, 1024×1024, 16-step, seed-729 independent runs under the identical pinned checkpoint and mflux 0.24.0 runtime. All succeeded: 65.575 s total, median 9.298 s, range 9.239–9.748 s; reported pre-run memory free 67–69%. All seven raw PNGs were RGB/no alpha. No service stopped. Generic rescue helicopter had no matching civilian CFB reference; ferry compared against existing transport ferry for broad art style only (not shape equivalence).

| Sample | Seconds | Result |
|---|---:|---|
| Air card A, concise | 9.748 | FAIL, cropped rotor tips |
| Air card B, wide framing | 9.252 | FAIL, one rotor tip still cropped |
| Air map C, detailed geometry | 9.400 | Provisional overhead/south, matte fringe |
| Air map D, concise geometry | 9.293 | Preferred overhead/south, rotor silhouette readable at 64px, matte fringe remains |
| Civilian ferry card A | 9.239 | Presentation pass: realistic water, whole boat, visible horizon |
| Civilian ferry map C | 9.345 | FAIL strict projection: visible pilothouse facade; bow south and rough matte promising |
| Fire station card D | 9.298 | Four requested doors, stronger angled light, new design/owner review required |

Rough edge-connected diagnostic keys: air C/D exterior keyed 86.96%/87.44%; ferry 76.98%. Edge RGB p95 distance 14.14/12.45/4.36 respectively. Nonuniform green matte and thin blades need separate final extraction and edge un-mixing; magenta fringe on ferry still visible. No output is a production approval. A complete raw/rough-key comparison was reviewed at full sheet tiles and 64px diagnostic previews. Do not claim parity from this small fixed-seed sample.

## Near-vertical ferry follow-up

Two additional independent local single shots on the same pinned revision and mflux 0.24.0, q8 1024², 16 steps, seed 729. Both ran with system-reported memory free 68%, no inference service stopped. D (zenith/satellite/roof-only long prompt) took 9.354 s; E (concise plan-view framing) took 9.230 s. Total 18.584 s. Both raw PNGs were RGB.

D reduced side convergence but a substantial pilothouse facade remained. E produced the cleanest long parallel deck and near-plan silhouette of the three variants; a small facade remains, so it fails the exact roof-only request and is not approved art. A visual comparison cannot measure physical camera angle. Rough exterior key D 76.74%, E 79.76%; edge RGB p95 5.39 and 4.36. Key residue needs final cleanup on both. The owner’s local-experiment target is approximately 80–90° downward for air/water maps, ruling out 45° and conspicuous perspective. See the selected E prompt and quality gate in the templates. Original production skills and all game assets are unchanged.

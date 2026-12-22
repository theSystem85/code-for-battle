# FLUX 3 Image Klein: CFB civilian art prompt templates

## Tested runtime

Pinned local checkpoint: `black-forest-labs/flux-3-image-klein`, revision `3b767ff9b5261d71645e2ec49d87d298d955238d`. Runtime: `mflux 0.24.0`, distilled FLUX 3 Klein, 16 steps, q8, 1024×1024, explicit seed. Sixteen controlled single-shot images (seed 729) took 9.19–10.65 seconds each including local load/save, median 9.37 seconds, peak reported MLX memory 6.70 GB. Do not equate reported MLX peak with total system usage. This CLI rejects `--negative-prompt` and ignores guidance for the distilled checkpoint. Use only the local cached snapshot with its explicit base-model selection; no automatic downloads.

Verified command (run only after confirming the dedicated GPU window and safe memory headroom; one image per process):
```sh
HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 \
  "$HOME/ai-lab/image/mflux/.venv/bin/mflux-generate-flux3" \
  --model /opt/ai-lab/models/hf/hub/models--black-forest-labs--flux-3-image-klein/snapshots/3b767ff9b5261d71645e2ec49d87d298d955238d \
  --base-model flux3-image-klein -q 8 --width 1024 --height 1024 \
  --steps 16 --seed 729 --prompt-file ./prompt.txt --output ./candidate.png --metadata
```

Record settings and results, including the actual post-process. The benchmark refused a launch below 40% system-reported memory free, checked before each sample; do not lower that guard without evaluating the workload. A sandbox launch may have no Metal device; stop and seek appropriate authorized GPU access rather than treating a launch failure as a generated image.

The existing CFB unit and building art workflows specify photorealistic square build cards with an open desert sky and horizon at 25–50% image height; vehicle-map sprites use exact 90° orthographic overhead camera and south-facing front; building-map art uses elevated three-quarter/isometric-like perspective. Existing fire-art prompt history from 2026-11-16 is abridged, so these are **reconstructed** templates derived from documented conventions and observed civilian reference art, not exact historic generation prompts.

## Selected starting templates

The following prompt patterns won the fixed-seed calibration for their respective modes. The subject placeholder is an accurate description of one civilian object, including its article (e.g. "a red civilian fire engine with..."). Do not mechanically add descriptors that conflict with its actual dimensions. All four patterns were held out on a different subject once.

### Unit build button — concise A (9/10 calibration, 9/10 holdout)

```
Photorealistic square strategy-game build button of [CIVILIAN VEHICLE AND ITS EXACT SILHOUETTE], three-quarter front view, entire vehicle visible, desert floor under blue sky, visible horizon, natural daylight.
```

Compared with longer alternatives, the concise prompt retained a clearer blue sky and larger composition. Confirm the whole vehicle is visible with natural lighting and horizon at 25–50% height. If a candidate fails, change only the relevant framing or subject detail, label it a new controlled variant and validate again.

### Unit map sprite — direct geometry C (8/10 calibration and holdout; matte preview only)

```
Orthographic overhead photograph-like cutout of [CIVILIAN VEHICLE AND ITS EXACT SILHOUETTE]. Camera directly above the roof at 90 degrees, looking straight down, parallel edges. Align the front toward 6 o'clock, centered vertically, with the whole silhouette visible. Realistic material, even soft daylight, clear small-scale edges. A single flat smooth [CHROMA COLOR] backdrop surrounds the isolated silhouette, without scenery or ground texture.
```

Select a matte color not present on the real subject. Tested vivid cyan-blue (#00BFFF) for tan harvest equipment and vivid pure green (#00FF00) for a red civilian fire engine. Never rely on the model to emit alpha: all sixteen generated PNGs were RGB with no alpha channel. Perform edge-connected chroma extraction, background un-mixing, despill and inspection separately. The evaluated rough alpha preview still had fringe on at least some fine details and is not a production-ready result.

### Building build button — concise A (8/10 calibration; 8/10 holdout but geometry FAIL)

```
Photorealistic square game build-card image of [CIVILIAN BUILDING, SHAPE, FACADES, ROOF FEATURES], elevated three-quarter aerial photograph, desert surroundings, blue sky and visible horizon, entire building and footprint in frame.
```

Use a literal building description, with counted doors and distinguishing roof features when necessary. The held-out station had five doors despite four being explicit; reject that result. The pattern is promising for camera and environment, not reliable for numerical architecture. Never visually approve an incorrect footprint or feature count merely because the score is high.

### Building map sprite — concise A (8/10 calibration, 9/10 holdout; matte preview only)

```
Single isolated game-map sprite of [CIVILIAN BUILDING, SHAPE, FACADES, ROOF FEATURES], elevated three-quarter isometric-style view, roof and two facades visible, realistic materials, compact footprint, flat solid [CHROMA COLOR] background.
```

Plain matte wording performed better than long prompts: the longer alternatives produced a textured gradient and substantial keying residue. Check the actor-specific footprint, all visible facades and every distinguishing structure. The held-out station omitted the requested tower; it is still not an approved replacement asset.

## Validation

- Geometry first: the unit's nose/cab must visibly point down and its roof must be the only exterior plane visible. Building-map references use both roof and facades and a bounded apron. The button must use a separate photographic perspective, full subject and a desert horizon in the specified band.
- Art style: compare visual material realism, natural daytime white balance, restrained saturation, detail contrast, uncluttered composition and silhouette against an existing civilian reference. Check full-size and target-size thumbnails, not merely a large image.
- Map alpha: the final image must have genuinely transparent exterior pixels, with no colored seam, floor slab for a vehicle, cast background shadows, checkerboard, or holes in real subject details. Check on light and dark neutral swatches at enlarged and intended size. For buildings retain only the deliberate footprint/apron. The benchmark's rough edge-connected key is diagnostic, not final production extraction; raw PNGs contain no native alpha.
- Record each dimension on 0–2 scale: fidelity, camera, environment/matte, material/palette, composition/readability (10 max). Reject hard failures regardless of score. "Pass" in the benchmark means the camera/environment/presentation matched its visual gate, not an approved replacement for existing art.

## Air and water extensions (experimental)

Only civilian transport/rescue subjects. No matching civilian aircraft reference was found in the repository; the helicopter is a generic style experiment, not evidence of direct original-asset parity.

**Air card:** use the unit card template with a civilian helicopter, desert landing pad and enough clear space around every rotor tip. Test a wider composition separately. At seed 729 both tested A and B prompts cropped rotor tips, even when the prompt specified generous empty margins. Reject both; do not silently substitute either.

**Air map:** a concise stationary-rotor template produced the stronger overhead silhouette at this seed:
```
One photorealistic civilian orange-white medical helicopter, top view straight down at 90 degrees orthographic projection. Nose at bottom of image, tail at top. All rotor blades sharply outlined, completely within the square image. Solid uniform bright green background, no cast shadow, no landscape.
```
Preserve thin blade boundaries and hub details in alpha extraction, and inspect on dark and light backgrounds at 64px as a diagnostic in addition to the actual intended logical size. Do not treat key-colored fringes as final art or infer that the rotor should be baked into an animated asset.

**Water card:** use a dedicated water setting, not desert ground underneath the hull. Example:
```
Photorealistic square strategy-game build button of a civilian roll-on roll-off vehicle ferry, boxy flat open vehicle deck with safety rails, white pilothouse at stern, front loading ramp, three-quarter bow view, entire boat visible, calm blue water at a desert harbor under blue sky with visible horizon, natural daylight.
```
The map sprite must instead use a flat color matte and exactly overhead orientation with bow pointing south, preserving actual hull geometry. Say "without water, scenery, wake or shadow" in the map prompt. The example magenta matte keyed well, but visible pilothouse facade made exact overhead geometry fail. No final replacement approved.

**Building-card composition:** a lower elevated three-quarter view and warm angled afternoon light can avoid a bland flat facade, while specifying exactly four distinct red bay doors and the full footprint. The new fire station D result had four doors versus the prior five; it remains a different design and requires a separate owner pick.

### Follow-up near-vertical air/water camera gate

For this **experimental local skill**, the owner's map-asset visual target for air and water subjects is approximately 80–90° downward, with 90° orthographic overhead as the preferred prompt direction. A visible sliver of a side may be tolerable in an owner-reviewed candidate, but strong perspective, a 45° view, or visibly large vertical facades are not. Neither generated pixels nor prompt text establishes an exact camera angle; judge by silhouette, parallel edges, plan-like deck/roof footprint and minimal sidewall exposure. The existing production art skills keep their original, potentially stricter requirements.

The shorter ferry E prompt produced the cleanest nearly plan-like shape at seed 729:
```
Straight down 90 degree top view, realistic orthographic map icon: a single unarmed civilian car ferry, long rectangular open vehicle deck with a white pilothouse roof at the top and flat loading ramp at the bottom. Show the roof and deck footprint only, straight parallel edges. Uniform solid pink background. Whole vessel centered, no water or shadows.
```
Although better than C/D, E still shows a small pilothouse facade and is not an exact roof-only projection; exact hull geometry is also unapproved. No production pass. Do not equate visual quality with a measured 80–90° angle or accept the candidate solely because it keyed cleanly. The same near-vertical visual check applies to air map sprites; keep rotor tips fully framed and fine detail intact. Otherwise retain all original workflow and alpha gates.

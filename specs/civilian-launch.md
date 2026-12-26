# Civilian launch visual test

FEAT-e011701c0c9e413aa30ac08afd441cd1 · IMP-f5f6568459694eb793967f938a9757dc

Open `/?civilianLaunchTest`, load **Full Base Test**, and pan to the launch base at tile (61, 4), just west of the spaceship factory. Let milestone overlays finish or skip them. The base must belong to the local player, be complete and still standing. No independent civilian event was found. The panel appears only with this query flag.

**Replay** runs on the existing simulation clock. Unpause to advance. The arms swing out, the two-part stack lifts away, the lower section returns at 16 seconds and the upper section meets the higher arms at 196 seconds. At 201 seconds the original idle sprite takes over. **Launch**, **Booster** and **Ship** play excerpts and hold at 8.8, 16 and 196 seconds respectively. **Stop** immediately restores idle. There is no satellite scene or new automatic payload-completion trigger.

## Visual polish

- Smoke and an independent bright plume are prepared from the existing art. With **Graphics → Smoke particles** (default on), a bounded set of soft puffs spreads from the pad, grows and dissipates while additional cloud sprites trail the moving artwork. Turning the existing setting off removes the grey clouds immediately without changing the bright plume or the movement.
- Each moving stage travels to or from the captured upper **world-space** viewport boundary. Twelve preprepared size tiers grow up to 1.55× the docked size as the authored visual height increases, with a modest inclined path and visual rotation. The ascent finishes by fading close to its original boundary; panning up does not extend it to a new viewport edge. Each arriving stage captures its own boundary at the start of its approach and shrinks toward the original tower alignment.
- The active preview has conservative sprite bounds beyond its pad footprint. This keeps only the actual owner preview visible if the camera pans above the building; the existing renderer's visibility, culling and layer order remain in effect for all other buildings. Canvas clipping still applies.

The renderer draws inside the normal base pass ahead of building indicators. Map coordinates and camera projection use the existing renderer. The original sprites remain untouched. Six existing atlas regions plus a smoke-only subcrop from the quality-85 WebP are decoded only on explicit request, before starting the clock. The prepared sprite tiers and cropped smoke art occupy approximately 0.12 MiB at 1×, 0.49 MiB at 2×, 1.10 MiB at 3× and 1.96 MiB at 4× effective DPR (plus the temporary atlas decode). A ratio change ends the preview; Replay prepares the new sizes. There is no ordinary per-frame image resizing, gradient creation or particle-state allocation. At 60 frames per second, 100 buildings mean at most 6,000 extra type checks and one active pad uses at most 17 small sprite draws per frame, or 1,020/s during the visual peak. Raster area scales with effective DPR. Hardware frame acceptance remains outstanding; no software benchmark substitutes for it.

This is local artwork only. It reads simulation time and never issues commands. No new gameplay timers, RNG, state, save fields, peer messages, AI, production, occupancy, controls for units, or tech tree entries apply. Replay restarts the local presentation.

## Verification

Run the unit tests for U10097/U13110–U13112 and Chromium E10040/E10041. These exercise the existing Full Base Test at 1280 × 844 and 390 × 844, actual smoke setting changes, scale/rotation during launch and both incoming approaches, an upward pan after the launch begins with its original boundary held fixed, and restored idle after Stop. The unit tests additionally check a preview above an off-screen pad and unchanged frame coordinates at the same simulation time after scrolling. Hardware performance and automatic event integration remain pending independent review.

The scripted visual phases cue original local one-shot stereo sound at departure, booster return and ship return. The shared fixed positional playback path avoids simulation RNG, respects the existing effects mixer and automation mute, and cancels outstanding decoded handles on preview replacement, Stop or invalidation. The separate ElevenLabs effects were generated and retained outside the public repository; private local comparison verifies both source choices without changing public delivery or rights policy.

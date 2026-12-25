# Civilian launch visual test

FEAT-e011701c0c9e413aa30ac08afd441cd1

Open `/?civilianLaunchTest`, load **Full Base Test**, and pan to the launch base at tile (61, 4), just west of the spaceship factory. Let milestone overlays finish or skip them. The base must belong to the local player, be complete and still standing. No independent civilian event was found. The panel appears only with this query flag.

**Replay** runs on the existing simulation clock. Unpause to advance. The arms swing out, the two-part stack lifts away and fades, the lower section returns at 16 seconds and the upper section approaches from the left to meet higher arms at 196 seconds. At 201 seconds the original idle sprite takes over. **Launch**, **Booster** and **Ship** play short excerpts and hold at 3.4, 16 and 196 seconds respectively. **Stop** immediately restores idle. There is no satellite scene.

The renderer draws inside the normal base pass, ahead of the normal building indicators. Map coordinates, canvas clipping and visibility come from the existing renderer. The original sprites remain untouched. The quality-85 WebP atlas contains reviewed crops from the original launch-elements and independent-arms sheets. It decodes only on request, before starting the clock. Six final-size layers occupy under 600 KiB through 4× effective DPR plus the temporary 1134 × 786 source. A ratio change ends the preview. Replay prepares the new sizes. At 60 frames per second, 100 buildings mean at most 6,000 additional type checks and one active base means at most 360 small draws per second, with four times the raster area at 2× DPR. Hardware frame acceptance remains pending.

This is local artwork only. It reads simulation time and never issues commands. No new gameplay timers, RNG, state, save fields, peer messages, AI, production, occupancy, controls for units, or tech tree entries apply. Replay restarts the local presentation.

## Verification

Run `npm run test:unit` for U10097. In Full Base Test repeat the excerpts at 1280 × 844 and 390 × 844 at default map scale. Check the ship against the factory, arms against the tower, plume fading, the lower section remaining under the returning upper section, and the original sprite after Stop. Pan during Replay. Hardware and Dev checks are pending independent review.

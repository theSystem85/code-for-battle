# Decorative aircraft contrails

FEAT-9477cb920f3d4ce88a415cbda99849ca: the local player's visible existing jet map artwork gains a stylized, fading condensation trail. Graphics settings offers an on/off switch and 2–24 tile presentation length (default 8), persisted locally across reload. This is purely a cosmetic Canvas layer: no changes to movement, control, gameplay, state schema, replay, or network.

The visual history uses a bounded ring (64 points per entry, 32 entries globally), clears on map replacement, owner change, time rewind or disabling, and does not sample any other player's position. Inputs are limited to the existing visible airborne presentation list. Fully dissolved trails restart locally, without connecting stale positions. Viewport culling, capped point emission and cached stroke styles bound the work; butt stroke ends avoid doubled translucent caps along the line. No benchmark scenario state was changed.

![4 versus 16 tile cosmetic trail sample, existing map sprite](./assets/decorative-contrail-20261225-comparison.png)

The image is the actual synthetic browser Canvas comparison using the unchanged local game art on a neutral backdrop, not a gameplay scenario or new art asset.

## Verification

- 20 focused unit tests U10020–U10039 pass: bounded visual history and fade, invalid pose rejection, presentation owner scope, expiry and reset, viewport culling, settings persistence and disable bypass.
- Actual isolated Chrome E10010–E10012 pass (3/3, 14.3s), using paused game only for Settings and synthetic presentation coordinates for pixels/timing. Audio requests were blocked. The visual test confirms distinct lengths, fading opacity, culling and complete removal while off; the real settings test confirms persistence through reload.
- Small matched actual Mac Studio Canvas sample: four decorative trails on 640×360 canvas, 24 frames per cell, alternating active and disabled over three stationary and three scroll cells. Active stationary elapsed 0.50/0.40/0.40 ms per cell, disabled below clock resolution; active scroll 0.30/0.40/0.30 ms, disabled 0/0.20/0 ms. One tiny readback per cell. These figures are near the browser clock resolution, include Canvas submission/readback only, and do not establish GPU-specific timing, frame-rate improvement, or a full-game FPS guarantee.
- Targeted ESLint, diff and unique test-ID checks pass. No full gameplay benchmark performed, so the canonical ticket remains partial pending wider benign graphics qualification and the user's manual acceptance.

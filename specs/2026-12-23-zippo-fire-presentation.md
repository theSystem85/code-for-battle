# Fictional Zippo fire presentation

TODO `IMP-68b867fc5169434cb0c3c4eb42967307`

This change is confined to fictional game-board tile duration and presentation. It does not change order logic, entity selection, the existing virtual status damage rate, physical modeling, or any real-world capability.

## Timing and lifecycle

- A newly painted Flame Carpet marker lasts 20 simulation seconds, using existing `litAt`/`expiresAt`. The engine removes it at the expiry threshold; pausing the clock pauses the effect. Ordinary water service may remove it first. Earlier live markers are not extended by repainting, and preexisting oil markers preserve their prior lifecycle. The separate short removal marker duration is unchanged.
- The existing serialized record fields remain sufficient; restoration preserves remaining time and caps malformed carpet expiry within the defined lifetime. Older saved short markers preserve their original expiry. No game state shape, replay command, host authority, network schema or engine targeting changes.
- All rendered flame tiles reuse the already prepared ordinary environmental fire atlas; low-detail mode uses its same fallback. A visible currently burning environmental fire already occupies its own render layer, so a carpet marker on that tile does not add a duplicate animated overlay. Markers retain their existing fog/culling checks. The ordinary oil marker rendering is unchanged apart from removing the redundant orange rectangle on carpet tiles.
- A short decorative flame streak uses two staggered samples of the existing prepared atlas from the sprite's current illustration direction, triggered by an already-recorded game timestamp. This is purely decorative, fixed screen bounds, no target or projectile information, and does not add any game state. Low-detail uses the bounded two-color path fallback.

## Performance and QA

A frame adds at most one bounded ordinary atlas stamp (two quads, one spark for severity 1) per visible carpet marker; at the existing total list cap of 192 markers, this is at most 384 extra quads plus 192 tiny rectangles. The flash uses two bounded quads only during its short presentation interval per visible sprite. No new textures, gradients, image generation, per-frame resizing caches, target searches, or additional full-map scans. The existing display transform is restored. Physical display acceptance must still be verified independently on qualifying hardware.

Load the existing E09591 synthetic save through the E09820 Dev release-note scenario. Check the visible fire sprites and decorative flash, 20 simulation seconds of a fresh marker, paused clock and explicit water removal. Browser validation uses the real shared renderer with the prepared atlas in that isolated fixture. Unit tests cover exact expiry and saved-record offsets, previous short records, no re-ignition reset, unchanged removal status, camera/fog/expiration culling, and the renderer's bounded visual flash. Existing normal save and replay coverage remains applicable.

Validation on the isolated Mac Studio checkout: full unit/integration `npm run test` 6,640 passing across 487 files; lint and ID validation (6,605 unique declarations); browser E09591, E09594 and E09820 passed in 16.2 seconds, E09593 real isolated host/guest passed in 14.9 seconds. The mandatory test fixture is reused from E09591 and exposed as E09820. A temporary actual game screenshot at DPR2 showed three animated flames and a distinct decorative streak beside the current provisional vehicle art. Hardware stress comparison E09821 is available via `CFB_ZIPPO_VISUAL_HARDWARE_BENCHMARK=1`; run only when no concurrent image model generation is using the Metal GPU. It does not certify physical display FPS. No new build-button or map-image artwork is included in this visual-only candidate.

## Integrated test evidence

Before artwork selection, exact integrated fire/oil/audio commit `1e31cc0b` passed the E09821 headless Chromium ANGLE Metal benchmark on the Mac Studio: 396 ordinary fires plus 192 synthetic painted marks, DPR2 at 1280 × 720, paired old/new/old runs. The six active runs recorded 60.00 FPS (display cap), p99/max 16.8 ms, zero intervals above 17.5 ms over 900 active frames. Candidate effects-phase means 0.54/0.61 ms versus baseline 0.42–0.54 ms; mean delta +0.0875 ms. Background desktop GPU use remained present. These are capped isolated Chrome measurements, not physical-device display or iPhone/M1 performance guarantees; the selected map asset was integrated afterward.

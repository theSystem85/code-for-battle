# Afterglow — civilian launch presentation study

A standalone 24-second fictional art sequence featuring tower release, luminous plume, a civilian satellite reveal, and two illustrated tower catches. The payload selector is a presentation label; replay, pause, scrub and still-frame preferences are supported. The timing is only a concept preview, not a game-time schedule or a flight model.

This visual study does not change the game runtime, simulation, construction, or payload events. It uses original Canvas artwork without external assets or audio. A future game presentation integration remains open.

The public preview is served at `/docs/civilian-launch-study-20261225/index.html` from the two static files in `public/docs/civilian-launch-study-20261225/`.

## Verification

Run `node docs/civilian-launch-study-20261225/check.mjs` with Playwright and a locally installed Chrome using an isolated temporary browser profile. Offline desktop 1440 × 900 and mobile 390 × 844 check pixels, illustrated arm positions, controls, reduced motion, and 481 sampled timeline frames per viewport. No full-game or physical-phone performance claims.

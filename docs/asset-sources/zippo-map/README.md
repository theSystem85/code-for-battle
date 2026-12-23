# Zippo map artwork

The owner selected **OpenAI Map B from the first comparison sheet** on 23 December 2026. This is the complete overhead fictional game illustration as selected, with the original olive hull and amber marking, not the later tank recolour concepts.

- Source PNG: `OpenAI-B-map.png`, 395 × 565 pixels, alpha, SHA-256 `47477c43c494d7afe8e06678853943555c48a5408c3512174d2b32610101c42e`.
- Shipped source: `public/images/map/units/flare_tank.webp`, same dimensions and facing, WebP q85 with preserved alpha; SHA-256 `4a55d688f8a9fdb2b3ddca6e07d00131a0b097d5cdb457fd666dcd02f9b49b8a`.
- Prepared variants use the ordinary unit sprite pipeline at DPR 1/2/3 (logical height 32, width 22.37). Existing game-facing rotation, no independent turret layer or new simulation rules.
- The complete single illustration is used by the visible sprite and the existing decorative shadow rendering. Retains the old placeholder only if a prepared sprite is unavailable.

The generated illustration was selected from owner-requested visual alternatives, not derived from external stock media. The unmodified source PNG remains in the private comparison archive.

## Production button

Owner selected **OpenAI round 4, Button B**, in reply to the corresponding final comparison sheet on 23 December 2026. A separate generated three-quarter illustration features the same olive hull and amber marking as selected Map B, with the requested visible decorative flame.

- Source PNG: `OpenAI4-B-button.png`, 418 × 418 RGB, SHA-256 `3aa5cab7b84b1873ed3c217ee48c2d345983f98405bbfb428d12005a662b6c7c`.
- Shipped button: `public/images/sidebar/flare_tank.webp`, Lanczos3 resize to 256 × 256, WebP q85. The complete square composition is preserved, without rerendering/recolouring or compositing.
- SHA-256 of shipped WebP: `b988775d1f004f69645109026a85e7cdeebfec1601420b5a6b63528b7e11e7e3`.

## Owner-selected local Map C (supersedes Map B)

On 23 December 2026 the owner selected local FLUX Map C, with independently rendered upper artwork. The production Button B remains unchanged.

- Original C: 512 × 512 alpha PNG, SHA-256 `7fe147ac5b07fb1deb73f56436bc1286fb235bc314b5fff4dc2d0fd5a2f01f9f`, retained in the private comparison archive.
- Two reference-derived generated alpha PNGs, retained privately: lower artwork SHA-256 `e627b3677899cba77058658167dfdef95b7c6675af36c37b3a454ab5ba1435e0`; upper artwork SHA-256 `d641d92eeb9960b5526f4bb4f578204bea2dc36c8b45fd1711178b5a875f16c3`.
- Shipped fallback full C, `flare_tank.webp`: `cdfbb7535e858464c2b3e1e3b1509132595024b3b72bc67579850b07d6721610`.
- Shipped lower layer, `flare_tank_wagon.webp`: `aeedff83cbd319fc48a18fb45bee448bd59809f992fc1faa8db20e6772671a59`.
- Shipped upper layer, `flare_tank_turret.webp`: `11775a4e1bf66ba457c4c81b508ec1a04762fe70b1e3737401aab3827ac8d99e`.

Prepared DPR1/2/3 variants use existing display angles and separate visual anchors. The full selected C remains the fallback if either prepared layer is unavailable. This is purely a presentation change, not a change to game behavior.

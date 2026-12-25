# Ordinary shipyard delivery spacing — partial local review

This introduces an isolated, pure ordinary civilian supply-vessel parking planner, not a production or live-game integration. It considers static water clearance and the known hull space of the selected owner's existing ordinary supply vessels. It returns explicit blocked and preserve-rally outcomes without a fallback coordinate or mutation. It leaves an existing player order alone and accepts only an exact, caller-confirmed ordinary route for an idle eligible vessel. It does not assert clearance against every scene occupant.

The original broader candidate was not adopted: it traversed unrelated scene occupants, changed shared production-start/spawn behavior, and could fall back to an occupied launch point or lose an order. This review leaves production, spawning, movement, and all existing gameplay unchanged.

## Evidence

- U10073–U10077: five focused unit tests passed (Vitest wall 2.35 s, test execution 4 ms).
- E10022: actual isolated local Chrome, 1 passed in 1.6 s, silent neutral fixture.
- [Browser fixture](2026-12-25-ordinary-shipyard-delivery-preview.html) · [Actual screenshot](assets/ordinary-shipyard-delivery-20261225.webp).
- Fixture A creates three independent ordinary vessel placements at (12,17), (16,17), (9,14), with measured center gaps of 128, 136 and 244 pixels versus a 110.512 pixel required gap. All are legal in this fixture. Explicit rally is preserved, as are existing orders.
- Fixture B applies one offered ordinary movement route manually within the isolated fixture, arriving at the caller-confirmed legal destination (11,17) after 451 steps. No existing vessel position is changed during planning. Fully blocked water returns blocked without coordinates.

Actual recurring production-queue behavior, scene-wide clearance and deployed-game delivery are **not implemented or verified**; the ticket remains partial. The screenshot describes separate neutral fixtures, not a live game production sequence.

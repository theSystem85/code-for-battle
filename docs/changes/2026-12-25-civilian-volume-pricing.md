# Civilian orbital volume pricing groundwork

Partial progress for FEAT-36d89a5c21d244fe85edf2ac2c19b292 (solar) and FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (compute). The pure `civilianVolumePricing` module makes the requested shared fictional currency policy available independently of gameplay systems:

- Initial price: 2,000 game currency units.
- Each subsequent purchase in the **same category** multiplies the original price by 0.8 once per prior purchase. The quote rounds the unrounded geometric result to the nearest whole currency unit and clamps it to a minimum of 500; rounded intermediate prices do not compound.
- The first eight prices for each independent category are 2,000; 1,600; 1,280; 1,024; 819; 655; 524; 500. Subsequent quotes stay at 500.
- Solar and compute have separate counters. Quoting does not modify them. `recordCivilianVolumePurchase` returns a new immutable count snapshot after a future caller confirms a purchase; it is not a debit, order, construction, or capacity grant. Counts are prior purchases supplied by that caller, not automatically inferred from installed objects. Refunds, removal and persistence policy are not implemented.

The existing [civilian concept artwork](./2026-12-25-orbital-sidebar-art.md) remains art-only; no independent operational registry was found in the reviewed art references. This module is deliberately not attached to the existing shared power grid, building UI, perks, a launch system, capacity logic or gameplay state. No physical energy model or real-world calculations were added. Both feature tickets stay partially implemented.

Verification: five focused deterministic tests U10050–U10054 cover exact price sequence, floor and rounding rule, independent category counts, immutable non-mutating quotes, invalid arguments and large-count bounds. Targeted ESLint, diff and unique test IDs verified. No broad suite or runtime integration was run.

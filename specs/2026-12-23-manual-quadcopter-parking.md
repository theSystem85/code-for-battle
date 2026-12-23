# Manual quadcopter parking

The existing circular map menu exposes **Land and wait (current position)** for a selected quadcopter over a legal land tile. Players move to the chosen location using the existing movement command first. Parking consumes no additional travel charge, clears outstanding orders, and uses the existing grounded presentation. **Resume flight** is a separate manual command, available after the landing transition completes and only with positive remaining charge. A charging-site visit may recharge a parked unit but cannot automatically resume it. Recovery pickup cancels the parking mode.

This is strictly a manual game UI state. There is no autonomous response, proximity sensing, or targeting behavior. Existing combat mechanics are unchanged.

Owner-authoritative map action validation, replay commands and save/snapshot fields support the manual controls; the state hash includes active parking. Test at a land tile, invalid terrain, depleted battery, charge point, save/load, replay, and local host/guest propagation. A player may explicitly resume and then choose an ordinary game order.

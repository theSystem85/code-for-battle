# Ordinary JEV pilot queue receipts at the construction yard

The existing own-party JEV information panel exposes real ordinary building pilot requests, acceptance or rejection at the existing queue entry point, and exact item production completion with simulation timestamps. It keeps the last 20 own requests in the current local ledger and does not attribute manual orders to JEV. Reload replaces the ledger and clears the local receipts. No new game state is persisted or shared.

The panel uses the existing strategic backlog styling and separately labels planned ordinary buildings, planned units, map activity and direct-control status. The latter three explicitly show unavailable when the existing scoped ordinary pilot provides no genuine corresponding display feed; no fabricated plans, new opponent information, control telemetry or simulated actions. Existing other-party plan access is unchanged. Current scope is partial relative to the requested common full plan display.

Astra 6.3 Medium candidate 28b00c99 was independently integrated without raw prompt history. Six new units, one new compiled browser E2E and focused regression checks validate the scoped queue receipts.

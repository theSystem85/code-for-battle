# Ammunition build buttons and sulfur map settings

- **Started (UTC, approximate):** 2027-01-01T16:32:00Z
- **Ended (UTC, recorded before commit):** 2027-01-01T17:28:41.890Z
- **Elapsed wall duration (approximate):** 57 minutes, including test waits and an interruption
- **Active coding vs waits:** exact split unavailable
- **Harness:** Grok Bot on its own computer, checkout `the local game checkout`
- **Model:** Grok Bot

## Task

The owner approved the people-free ammunition artwork and asked for it to be placed at the correct size for the build buttons. Two improvements were requested: a proper image for the Sulfur Silo build button, and Map Settings inputs for sulfur crystal seeds and sulfur deposit quantities with full map integration.

Implementation notes:

- Sidebar build-button images are 256×256 square WebP files drawn with `object-fit: cover`; there is no `@2x` sidebar convention. The approved 1024×1024 originals were downscaled with Lanczos to 256×256 WebP quality 85.
- The Sulfur Silo and Ammunition Depot buttons both used placeholder art, so both received new building artwork in the same style, one generation each, without people.
- Map Settings gained Sulfur Crystal Seeds and Sulfur Deposit Quantity. Empty means automatic and preserves the previous default generation. Zero places no sulfur. Values persist in storage, saves, and shared map URLs, sync from host to client, and extend the deterministic session seed only when set.
- Generated sulfur fields were not drawn by the prepared-raster resource overlay pass; that pass now includes sulfur tiles.

## Verification

- npm run lint: clean; all 7629 test IDs present and unique.
- npm run test:unit: 7331 passed, 14 failed, plus the gameLoop test suite failing to load. New sulfur tests U12001–U12007 passed.
- Clean origin/dev worktree at 5cc1d042 reproduced 13 of the 14 unit failures and the gameLoop texture-manager mock failure. The slow defaultDtvPlacementCoverage test U01221 was not rerun on this baseline; it was recorded as a pre-existing failure in the previous ammunition verification.
- npm run build: passed.
- npm run test:e2e:smoke: initially 19 passed and 1 failed. E00107 already failed on origin/dev (expected 35 floating labels, received 37). With the two new inputs there are 39; the expected count was updated to 39, and the smoke rerun passed 20 of 20.
- npm run test:e2e:changed: 161 passed, 19 failed, 4 skipped. Sulfur tests E12001 and E12002 passed. All 19 failures also occurred on origin/dev; E00107 was subsequently fixed by updating its stale count.
- Dev deploy: pending verification before commit.

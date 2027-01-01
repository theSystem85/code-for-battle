# Ammunition Production System

TODO: `FEAT-e6a3c5c043fb65f9e0bc75478224f3d7`  
Source: `docs/brainstorm.md` B-009 (read-only)

This spec formalizes the playable ammunition economy: sulfur harvest, silos, typed production, weight-limited trucks, depot storage, and TNT-equivalent costs.

## Owner decisions

- All ten B-009 ammunition types plus Drone Explosives for the Strike Quadcopter.
- A batch starts only when the player presses the matching Ammo tab or radial button.
- At least one filled sulfur silo is required before any batch can start.
- Truck payload is the Oshkosh M977A4 HEMTT cargo rating: **9,780 kg**.
- That payload exactly refills **5 tanks** (42 × 22 kg 120 mm rounds) and **3 howitzers** (40 × 43 kg 155 mm shells).
- Trucks carry mixed types. Hover (desktop) or long-press (mobile) shows loaded types sorted by count.
- Truck-to-truck transfer is manual only: select truck A, click truck B.
- Sulfur silos may be placed up to **4 tiles** from the base, matching shipyard range.
- A destroyed silo uses the gas-station blast. A destroyed depot uses the ammunition-factory blast scaled by fill.
- Ammunition cost is sulfur measured in TNT-equivalents. The owner TNT total appears only in the factory or silo tooltip.
- Placeholder WebP 85% icons ship with `docs/asset-sources/ammo-production-buttons.json`. No paid image API.

## Catalog

Canonical data: `src/data/ammoCatalog.json`.

| Type | Noun | Weight | Price | Batch |
|---|---|---|---|---|
| SAM | missile | 85 kg | $40,000 | 4 |
| Submarine Torpedo | torpedo | 1,545 kg | $3,500,000 | 1 |
| Sea Mine | mine | 227 kg | $20,000 | 2 |
| Land Mine | mine | 14.3 kg | $400 | 10 |
| Artillery Shell | shell | 43 kg | $3,000 | 10 |
| 120mm Tank Shell | round | 22 kg | $8,500 | 10 |
| Hellfire | missile | 45.4 kg | $150,000 | 4 |
| AIM-120 | missile | 161.5 kg | $1,000,000 | 2 |
| GBU-32 JDAM | bomb | 460 kg | $40,000 | 2 |
| M919 | round | 0.46 kg | $80 | 50 |
| Drone Explosives | charge | 2.5 kg | $6,000 | 4 |

TNT correlation: `ceil(priceUsd / 50)`, minimum 1 per unit.

Silo capacity: **4,000 TNT**. A silo is filled when `sulfurTnt >= siloCapacityTnt`.  
Depot capacity: **50,000 kg**.  
Batch duration: **8,000 ms** of simulation time.

## Platform mapping

| Platform | Loadout |
|---|---|
| tank_v1, tank-v2 | 42 × 120mm Tank Shell |
| tank-v3 | 50 × 120mm Tank Shell |
| lightTank (M2 Bradley) | 195 × M919 |
| rocketTank, rocketTurret | 24 / 96 × SAM |
| howitzer | 40 × Artillery Shell |
| apache | 38 × Hellfire |
| f22Raptor | 6 × AIM-120 + 2 × GBU-32 |
| f35 | 6 × GBU-32 |
| destroyer | 40 × 120mm + 20 × SAM |
| battleship, artilleryTurret | 160 × Artillery Shell |
| submarine | 24 × Submarine Torpedo |
| mineLayer / navalMineLayer | 20 × Land Mine / Sea Mine |
| strikeQuadcopter | 1 × Drone Explosives |
| flareTank / hovercraft | 12 / 40 × M919 |
| turretGunV1–V3 | 168 × 120mm Tank Shell |

Unarmed or energy platforms are listed in `UNARMED_OR_ENERGY_PLATFORMS`.

## Economy loop

1. Harvesters collect yellow sulfur crystals and unload TNT-equivalents into owned silos.
2. The player starts a batch from the Ammo tab or Ammunition Factory radial menu.
3. Sulfur is spent from silos. After 8 seconds the batch is stored in owned depots, limited by remaining kilograms.
4. Ammunition trucks load mixed cargo from depots, limited by 9,780 kg.
5. New matches use typed stock. Saves from schema 30 keep `legacyFreeResupply`.

## UI

- Build-bar cycle: Buildings → Units → Ammo → Buildings.
- Custom tooltip, no nested scrollers.
- TNT total only on factory/silo hover.
- Truck tooltip lists loaded types by descending count.

## Destruction, save, multiplayer, AI

- Silo blast equals gas station. Depot blast scales with fill, minimum 25%.
- Schema version 31 stores `ammoEconomy`, typed magazines, truck cargo, silo fill, depot stores, and sulfur tiles.
- Snapshots and lockstep hashes include those fields. Remote batch starts use `ammo-batch-start`.
- AI builds a silo and depot after the ammunition factory and starts batches when a silo is filled.

## Test matrix

- Unit: catalog weights, exact truck fill, batch gates, depot/silo fill, transfer, save migration, mapping coverage.
- E2E: Ammo tab cycle, batch button, truck tooltip text.
- Hardware GPU FPS remains pending when no hardware GPU is present.

## Build-button artwork

- The eleven Ammo tab buttons use the approved people-free factory artwork under `public/images/sidebar/ammo_*.webp`.
- The Sulfur Silo and Ammunition Depot build buttons use dedicated building artwork under `public/images/sidebar/sulfur_silo.webp` and `public/images/sidebar/ammunition_depot.webp`.
- All of these sidebar images are 256×256 RGB WebP at quality 85, matching the other building build-button images. Sidebar buttons are square (`aspect-ratio: 1 / 1`) and draw the image with `object-fit: cover`; there are no `@2x` sidebar variants.

## Sulfur map settings

- Map Settings adds **Sulfur Crystal Seeds** (`#mapSulfurSeedCount`, 0–48) and **Sulfur Deposit Quantity** (`#mapSulfurDepositQuantity`, 0–1,000,000 TNT equivalents, step 100), directly below Total Ore Value.
- An empty input means automatic. Automatic keeps the original sulfur generation and random-number consumption, so existing maps and defaults are unchanged.
- `0` in either input places no sulfur.
- Sulfur Crystal Seeds sets the number of sulfur clusters. Sulfur Deposit Quantity sets the total sulfur in TNT equivalents, spread over the generated sulfur tiles at density 1–5 (40 TNT per density unit).
- The values persist in browser storage (`rts-sulfur-seed-count`, `rts-sulfur-deposit-quantity`), in saved games, and in shared map URLs (`sulfurSeeds` / `sulfurSeedCount`, `sulfurQuantity` / `sulfurDepositQuantity`).
- Host snapshots send both values to clients, which regenerate the same sulfur.
- When either value is set, the deterministic session seed used for new sessions, save restores without RNG state, and replays gains a `:sulfur:<seeds>:<quantity>` suffix. Automatic settings leave the original seed string unchanged.
- Labels are English. The inputs use `data-tooltip` and have no `title` attribute.

## Sulfur rendering

- The prepared-raster resource overlay pass skipped tiles that had sulfur but no ore, seed crystal, or decal, so generated sulfur fields were not drawn on prepared terrain. The pass now includes sulfur tiles, and yellow sulfur fields are visible on the map.

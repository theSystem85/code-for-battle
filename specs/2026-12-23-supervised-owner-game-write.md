# Supervised local own-game commands

TODO: FEAT-97500bf4401d44fb8d764d75689e66c7.

This expands the **local** multiplayer MCP, not the public web site's network surface. Start the already-running CFB loopback development game on port 4191 and launch:

```sh
node scripts/mcp-cfb-local.mjs --supervised-lan --allow-game-write
```

The default isolated MCP and `--supervised-lan` read-only mode are unchanged. In a separate headed browser, the player joins or hosts manually, then clicks the read-consent button and the separate command-consent button. The grant belongs to the current game instance, party and role; losing the current match, ownership, active guest connection, or read consent invalidates command permission. The player can revoke the command grant independently. No invitations, credentials, opponents' private data, arbitrary script, raw game entity IDs, or hosted control endpoint are part of the tool surface.

## Fixed, bounded game command vocabulary

`own_context` remains the compact existing LLM-shared read snapshot/delta channel. `own_game_catalog` accepts `section: "production" | "tech" | "perks"`; production catalog rows are UI unlocked/disabled state, queue and ready counts, and cost. `tech` uses the existing LLM compact tech-tree CSV. The perk catalog uses ordinary perk availability and the same purchase request used by the game. The shared request helper treats a connected host as authoritative even when its `isRemote` flag is true, fixing host-local purchases with a guest connected. Tech-tree building/unit unlocks arise through normal prerequisites and research, never a force-unlock or cheat.

`own_game_entities` optionally accepts `kind` and `offset`. Up to 64 current own rows contain an opaque `ref`, kind/type, tile, HP and selection. Follow `nextOffset` for another page. Refs are generated randomly per command grant; they are not game IDs and cannot be carried across grants or guessed from coordinates. Revalidate through the current owner projection when gameplay replaces an object. Rows are compact positional values, not complete game state.

`own_game_action` accepts one of the following fixed action variants. Every call needs a unique opaque `requestId` (8–64 safe ASCII characters); the server rejects duplicates, more than eight attempts/sec, and more than 2,048 requests per grant. All positions are in-game integer tiles. Entity refs/recipients are limited to 32, paths to 16 waypoints, and queue count to 20 items per type. Unknown fields, invalid positions, unowned/stale refs, paused mutations, and unconfirmed sales are rejected.

| action | fields beyond action/requestId | behavior |
|---|---|---|
| `produce` | `kind`, `itemType` | ordinary production button; queue one available item |
| `place` | `itemType`, `x`, `y` | place one paid ready building using ordinary placement validation |
| `select` | `refs` | exact own selection; empty array clears |
| `move` | `refs`, `x`, `y` | ordinary in-game movement order |
| `path` | `refs`, `points` | ordinary map-path waypoint command |
| `stop` | `refs` | select listed own units and invoke ordinary stop command |
| `repair` | `ref` | ordinary building repair or request unit workshop repair |
| `sell` | `ref`, `confirm: true` | ordinary eligible building/unit sale |
| `jump` | `x`, `y` | center local map viewport on tile, clamped to map |
| `scroll` | `dx`, `dy` | relative tile scroll, clamped to map |
| `serviceGroup` | `refs`, `targets`, `mode` | existing own-provider service AGF allocator; heal/refuel/repair |
| `serviceGroupArea` | `refs`, `from`, `to`, `mode` | same allocator for own recipients in a rectangle, max 32 |
| `purchasePerk` | `perkId` | normal permission, prerequisites and available-stars check then standard purchase request |

Service AGF is own-side only (ambulance/rescue, tanker, recovery), with explicit own units or rectangle; opponent targeting, other-party commands, hidden map/entity queries, combat-specific controls and autonomous actions are not added. No generic JavaScript injection is accepted. Existing normal game authority, multiplayer dispatch and input validation remain the source of truth.

A successful `queued` response means the real local queue increased; `placed` is a host-local confirmation. A guest's `submitted` response is **not** host confirmation. In particular a guest placement has no returned entity ref; the authoritative state can replace its local provisional object ID. Read `own_game_entities` after synchronization to find the building by type/tile. Movement, paths and service orders are reported `submitted`, not guaranteed arrival/completion. A remote manual building-repair request now uses a dedicated ordinary network command: the host verifies its actual source-session party, finds that party’s own damaged building, checks its state, queues the existing attack-cooldown repair flow and bills that owner’s normal economy. It is not the automation-perk-gated repair command. Guest repairs start via the host; the tool does not invent a completion receipt. This mode does not bypass locked production, game prerequisites, resources, simulation state, workshop sale/repair eligibility or perk ledger.

Manual test: connect to a private match, grant read only and observe command refusal. Grant command access; read current production and tech, queue/await/place a power plant, confirm via normal in-game view. Select own service units and submit a path or service AGF, inspect resulting orders. Revoke command permission; read-only context must still work while commands fail. A different party's handle must never be accepted. A guest may repair its damaged building via the authoritative host; verify the host repair queue and actual repaired health. A repeated request ID must not repeat a command. No public remote bridge is activated.

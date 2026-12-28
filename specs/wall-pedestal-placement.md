# Wall pedestal structure variant

Scope: #1422 — building placement, visual presentation and structural HP only. The three existing base building types each have an optional `wallPedestal` variant. Their normal production cards are reused; a completed card may be placed on an owned, completed, living, 1×1 concrete wall. The wall is consumed and the result is one building record with one fixed occupancy mark. An already mounted composite is not another buildable wall. Normal placement, building prerequisites, terrain and movable-occupancy checks remain in force. The placement overlay uses the same ownership and completion criteria.

The initial structure health and maximum health increase by 20%; the flag, maximum health and current damage persist through ordinary save/load and are included in authoritative snapshots. A snapshot replacing a locally predicted composite does not duplicate its tile occupancy or apply the HP modifier again. No additional build cards or distinct base type identifiers are introduced.

The image is a native-transparent concrete pedestal from OpenAI image generation, prepared at WebP 85 quality (256×320 source, 32×40 logical, 1×/2×/3× tiers). Its baseline is calibrated to the existing neighboring wall artwork. The wall connectivity image remains at the regular tile origin, while the existing building artwork is visually raised 18 pixels. The simulation footprint and all unrelated existing building behavior are unchanged. Alpha verification: source has values 0–255; prepared tiers have values 0–253, true zero-alpha margins, intermediate coverage, and near-opaque interiors. The source alpha is preserved; no background extraction was applied.

This change does not add or modify attack range, weapon, targeting or projectile behavior. Such behavior is explicitly outside this placement and visual scope; no associated tests were executed. Real multiplayer joining/placement was not browser-tested; host acceptance and snapshot replacement are covered by isolated Unit tests.

## Verification

- U99830–U99835: eligibility, existing base identity, one structural HP increase, connected appearance, placement/overlay agreement, single occupancy, host owner validation and snapshot reconciliation.
- E99830: paused single-player fixture with no other party; ready production card, actual map click, select the mounted building, prepared alpha layer, connected wall art and save/load of a damaged structure.
- Production bundle built successfully; touched source/tests lint clean. Public Dev deployment and physical reference-GPU validation remain separate.

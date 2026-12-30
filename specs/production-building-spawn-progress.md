# Production building spawn progress

While a player unit is actively being produced, the map shows a compact blue progress bar above the production building selected by the existing spawn routing rules.

- The fill reflects the active queue item's production progress.
- Shared queues show the bar on only the building currently selected to spawn the unit.
- Explicit factory choices, round-robin factory routing, and currently available air parking are respected.
- Paused, cancelled, completed, and empty queues do not show the bar.
- Existing enemy production indicators remain unchanged.

## Performance acceptance

The queue updates one building reference per active production lane and rendering performs one numeric property check per visible building. Qualifying-hardware 75 FPS verification remains pending for Patrick on the `dev` deploy because this environment has no verified hardware GPU.

## Audit evidence

Audit evidence: [Qwen batch 5](../docs/spec-audit-qwen-batch5.md) row 6 sampled the blue map progress bar against `src/productionQueue.js` `resolveCurrentUnitSpawnBuilding`/`updateMapProductionProgress` and the completion/cancel/restore clears, `src/production/spawnFactorySelection.js` and `src/rendering/buildingRenderer.js` with the renderer assertion U07044 at commit `87a5b8b7d052bb5ba1e40dc95b9f1560e07a05e5`. Status: partial. Open findings: no inspected assertion covers the queue-level routing/clearing behavior, and an explicit user pause (`setUnitPaused`) does not clear `building.productionProgress`, so the bar stays visible while a unit production is explicitly paused although this spec says paused queues show none; the finding is recorded and the spec was not weakened. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed.

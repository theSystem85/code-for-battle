# Ship silhouette shadows

TODO ID `FEAT-b11da14071e242fbadc7ae7be1ff8723`

Every naval unit casts a black silhouette from its actual hull sprite at the hull's size and heading. The Graphics effects settings include a ship-only toggle, horizontal and vertical offset in map pixels, and opacity. Defaults are enabled, 6 px to the right, 8 px down and 25% opacity. The axes stay fixed on the map when the ship turns. Graphics preferences persist locally. The Unit shadows toggle also turns ship shadows off.

The shadow uses the hull asset's alpha channel. Submarines use the hull's fade and clipping during surface transitions. Fully submerged submarines cast no shadow.

The C-5 Galaxy asset generator prepares the naval masks at 1×, 2× and 3×. The prepared sprite registry loads the active density before gameplay and shares the masks across instances. The eight masks take 410,136 decoded bytes at DPR 1 and 3,675,724 bytes at DPR 3. The existing shadow pass replaces each visible ship's spot draw with one mask draw and no per-frame mask creation or readback. Twenty visible ships submit at most 20 mask draws per frame, or 1,200 per second at 60 FPS. Draw count stays constant as DPR increases. Backing pixel coverage for a given ship is approximately nine times greater at DPR 3 than at DPR 1.

## Verification

- Run `npm run test:unit -- --maxWorkers=4` for mask dimensions, cached draws, rotation, offsets and visibility.
- Run `npm run test:e2e -- tests/e2e/helpKeyOpensSettingsModal.test.js -g E00291` to check persistence and independent controls.
- Hardware performance acceptance is pending. On qualifying hardware, compare enabled and disabled ship shadows with a mixed fleet at the same settings. Include the first traversal and repeated fast scrolling, selected layered units, firing, movement and procedural water at DPR 3. Record presented FPS, p95/p99/max frame times, missed 16.667 ms deadlines, backend and DPR, CPU and available GPU timing, and memory and GC behavior. Follow the [rendering performance protocol](../performance_improvement.md).

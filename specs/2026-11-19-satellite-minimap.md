# Satellite minimap

- The expanded sidebar offers a Satellite toggle. The minimap starts in Normal mode and remembers the selected mode across map loads in the current tab.
- Satellite mode shows a snapshot of the entire map's terrain, decorations, and resource graphics at load time. Fog of war, radar outages, milestone videos, colored unit and building markers, the camera outline, and map navigation follow the same rules in both modes.
- New and regenerated maps, restored saves and replays, and synchronized multiplayer maps each get a new snapshot. Since IMP-f70d02dca7db49ef8fc38919f863344c, the satellite snapshot is prepared in the background after interactive startup rather than holding the loading screen at its final step. See [Background satellite minimap](background-satellite-minimap.md). During startup with automatic save recovery, only the map presented to the player needs a snapshot.
- The published snapshot uses a single canvas or ImageBitmap rasterized at minimap resolution, capped at 1,024 pixels per side (4 MiB of pixel data). Repeated toggles and viewport changes reuse the same image. Satellite mode blits that image once per minimap update, at most once per rendered frame on desktop and four times per second on mobile during gameplay. Marker work depends on entity count as before.

## Verification

- Run `npm run test:unit` for the minimap layer coverage.
- Run `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm run test:e2e -- tests/e2e/satelliteMinimap.test.js --project=chromium-slow` for loading, toggle visibility, cache reuse, and regeneration.
- The background preparation spec records focused M5 Ultra hardware comparison and its limits; physical mobile performance and a complete 60 FPS certificate remain pending.

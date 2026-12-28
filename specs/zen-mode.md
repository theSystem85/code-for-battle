# Zen Mode

- Sidebar toggle and customizable keyboard shortcut (default Shift+Z).
- Local IndexedDB preference, initially disabled. Never a simulation, save, replay or multiplayer mutation.
- Map-only presentation: suppress entity HUDs, flags, status badges, health and resource bars, selection, rally/command overlays, building placement guides, debug grids and map tooltips. Preserve map art, physical sprites, hoses/straps, smoke, fire, water and visibility restrictions.
- Sidebar, minimap, dialogs and normal controls remain available; placement/selection guides are restored immediately when disabled.
- Performance: a frame-level boolean and guards skip existing HUD work with no extra allocations per entity. Measured qualifying-hardware FPS remains outstanding.

## Verification

- Two Unit tests U99921/U99922 passed (preference, rendering guard and physical connections).
- Two Chrome E2E tests E99921/E99922 passed, including a paused desktop frame, restoration by keyboard shortcut, and mobile-landscape touch control. Screenshot attachments show the active desktop and mobile layouts.
- Full unit suite: 22 failures across 8 suites and two uncaught errors, all reproduced in a separate clean checkout at the unchanged base commit df1a43c0. Full lint also has pre-existing unrelated newline and test-ID errors; changed-file ESLint is clean.
- No live deployment or qualifying hardware performance measurement in this isolated candidate.

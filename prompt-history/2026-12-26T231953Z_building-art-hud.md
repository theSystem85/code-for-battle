# Building art HUD and horizontal clearance

Request (2026-12-26 23:19:53 UTC): make building HUD frames cover the actual artwork and keep a six-pixel horizontal visual margin on both sides of each placed building.

Changed only presentation: prepared normal/damaged facade tiers, the shared source-to-art projection, generic HUD placement, and related visual registration tests. Fixed service and launch registrations remain unchanged. No building footprint, occupancy, selection logic or gameplay rules changed. Scope and exceptions are in docs/changes/2026-12-27-building-art-hud.md.

Verification: 2 new unit declarations, 2 new desktop/phone Playwright tests. Existing building-perspective, registration, repair countdown, and factory-exit visual tests green. A test-fixture-only module import-order error was fixed by importing the normal `rendering.js` entry; the next fixture identified an existing service-radius cache field, so the no-mutation assertion measures the actual gameplay geometry, health and owner rather than that pre-existing cache. Deployment pending integration.

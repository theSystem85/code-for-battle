# Spec 032: In-Game User Documentation

## Goal
Provide a professional, in-game user documentation experience that can be opened without leaving gameplay context.

## Requirements
1. Add a standalone HTML documentation page under `public/docs/`.
2. Include comprehensive sections:
   - Quick guide with screenshots and sidebar interaction tips
   - Controls & HUD — selection, control groups, HUD bar indicators (HP, fuel, ammo, XP, crew)
   - Building placement rules
   - Tech tree — visual dependency graph for buildings and units with sidebar asset images
   - Air power coverage — Airstrip building plus F22 Raptor and F35 entries, including unlock rules, runway/parking behavior, and logistics requirements
   - Unit compendium — all 13 units with full numerical stats (cost, HP, speed, damage, fire rate, range, burst, ammo capacity, armor, special abilities)
   - Building compendium — all 18 buildings split into economy/production, support, and defensive categories with full stats
   - Combat mechanics — hit zone multipliers, projectile details, damage thresholds
   - Crew system — D/C/G/L indicators, crew by unit type, restoration via Hospital & Ambulance
   - XP & promotions — level thresholds, standard vs howitzer bonuses, visual indicators
   - Fuel, ammo & logistics — fuel tank sizes/consumption per unit, ammo system, logistics chain advice
   - Mine system — mine layer deployment, mine properties, mine sweeper UX
   - Remote control — desktop keyboard controls, Apache extras, mobile joystick profiles, including portrait sticks placed above the action buttons
   - Multiplayer — WebRTC flow, party colors/positions, host rules, cross-platform play
   - Keyboard reference — full hotkey table with contexts
3. Add a sidebar button to open the documentation in a modal.
4. Add a tutorial-window toggle button that opens the same documentation modal.
5. Ensure documentation is viewable through an iframe modal with keyboard and click-out close behavior.
6. On mobile portrait, the docs modal must account for top safe-area insets and stretch to full screen width.
7. Docs modal layering must appear above the tutorial overlay.
8. Place the docs/settings/cheats button row above the Multiplayer section in the sidebar.

## Design Requirements
- Mobile-responsive: single-column card layout on screens < 768px, scrollable tables
- Borderless professional design: no table borders, use subtle row separators and hover highlights
- Images sized appropriately: sidebar assets at 32px, screenshots max-height 200px with object-fit
- Collapsible details sections for dense data (e.g., fuel tank table)
- CSS custom properties for consistent theming
- Dark theme matching game UI aesthetic
- Keyboard-style `<kbd>` tags for hotkey references

## Implementation Notes
- Keep docs static for low runtime overhead.
- Reuse game asset images from `public/images/sidebar` and screenshots stored in `public/images/docs`.
- Ensure the static docs stay in sync when new playable units/buildings such as Airstrip/F22/F35 ship.
- Expose a global `window.openUserDocs` callback so multiple UI surfaces can trigger the same modal.
- All stat values sourced from `src/config.js`, `src/game/combatConfig.js`, and `src/data/buildingData.js`.

Audit evidence: [Qwen batch 12](../docs/spec-audit-qwen-batch12.md) rows 1–2 sampled requirements 1, 3–8 (navigation/presentation only) against `public/docs/user-documentation.html`, `index.html` (`#userDocsBtn`, `#userDocsModal`, `.sidebar-tool-row` before `#multiplayerSettings`) and `src/ui/userDocs.js` (`openDocsModal`, Escape/click-out handlers, `window.openUserDocs`) with E00323/E00231/U05176 at commit `8f847cfd3fb40410c6817fcbfe6827c0f11b67a4`. Status: the sidebar open path, iframe rendering, close-button/focus return and the `--z-takeover-top` layer token have inspected assertions (tests not run); the Escape/click-out handlers, the 📖 tutorial toggle click, the portrait safe-area/full-width CSS and the row ordering are partial — source-only. The comprehensive section content list (requirement 2 subject matter) was out of that batch's scope. Non-normative evidence snapshot: no tests were run, no manual QA is claimed and no content-accuracy claim is made; open findings stay in the report.

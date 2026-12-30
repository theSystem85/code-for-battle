# Civic Harbor • full browser application v3

Build an original playable 2D community logistics game for a small coastal
town. Submit a complete static project, including index.html, at least one
linked CSS file, at least one linked JavaScript file and README.md explaining
startup, controls and design. A browser must be able to play it from the root
of a plain static origin with no build, dependencies, servers, imports from
outside the project, remote requests or credentials. Use only original work.
No combat, real-world tactical systems or operational automation.

Design a coherent, legible desktop and mobile interface with a named main
heading, toolbar, playable tile map, status panel, tutorial and settings.
Make choices beyond these requirements freely. Use real buttons with
accessible names, keyboard focus, readable status changes and touch controls.
No horizontal overflow at 390×844 or 1280×800. Keep the map and directional
buttons reachable without opening panels. Provide at least 40px touch targets.
Use a responsive layout, restrained motion and distinct terrain art. Separate
state, command handling, presentation, persistence and media. Avoid dependence
on frame rate. Plan sensible fallbacks for missing assets.

## Observable interface

The following names are unique HTML id values. Use ordinary visible DOM
elements. Text counters display bare decimal integers. Buttons work immediately
without loading animation delays. The tutorial is nonblocking. State changes
finish within 500ms. No extra setup or dialogs on first load.

- #map is a rectangular 8 column × 6 row grid, top left origin (0,0).
  Use one visible element per tile inside it, with data-x, data-y and
  data-terrain (land, water, rock or grove). Give it an accessible name.
  Include water and rock plus a grove at (1,1). (2,0) is rock. Depot
  (0,0), (1,0) and (0,1) are walkable. Other tiles are your design.
  #courier is a visible marker in the map with data-x and data-y on
  the correct tile. Start at the depot. Keep placement deterministic.
- #left #right #up #down and corresponding arrow keys move one orthogonal
  tile per command. Reject rock, water and edges without changing position.
  Preserve normal keyboard operation of controls. #pause freezes movement
  and work until pressed again. Its accessible name alternates Pause game
  and Resume game. #hud shows status with an aria-live polite region.
- #credits starts 20, #cargo 0, #power 0. Entering the grove collects
  one crate when empty, maximum one. Return to depot to unload automatically
  for 5 credits once. #solar builds one facility on a reserved site for
  6 credits and adds 4 power. Repeated clicks cannot charge again. Show the
  facility on the map with #plant. At sufficient power #service queues
  one maintenance visit. #job displays idle, queued, working, complete
  in that order. Each #step advances one work tick. Two steps complete
  the job, earning 3 credits once. Queuing twice must not reset progress.
- #settings opens #preferences. #mute is a checkbox, initially unchecked.
  #closeSettings and Escape close the panel and return focus to #settings.
  Mute persists across reload and suppresses audio. #save stores the current
  simulation locally. #load explicitly restores it, including position,
  credits, cargo, facility and unfinished work. A reload must allow loading
  it. Never overwrite client settings from a simulation save. Reject corrupt
  saves without crashing. Use browser storage, with graceful failure.
- #tutorial contains brief instructions. #nextLesson changes lesson text.
  #dismiss hides it across reloads. #zen toggles #hud visibility without
  hiding the map, #zen itself or controls. #network switches between
  online and offline on window events. Gameplay still works offline.
  On window event civic-update show #updateNotice with #later. Dismiss
  without losing state. This is a local notification simulation.
- Request one original image for #art (visible img on the main screen),
  one original neutral landscape clip for #clip (visible muted video with
  preload), one UI sound effect for #effect (audio played after a successful
  move), and an original spoken welcome for #voice (audio played by #listen).
  Use local broker file paths, preload audio, respect mute and handle
  unavailable media. Do not copy third-party assets, request music, imitate
  people or supply binary content yourself. Use the companion asset schema.

## Evaluation

Both protocols share 100 points. Load 8, responsive layout 10, accessibility
8, terrain 10, movement 10, economy 12, maintenance 8, settings 6, persistence
8, tutorial and Zen 6, offline and updates 6, asset integration 8. Separate
observations receive partial credit. Build an actual playable project, not
a table of answers or an implementation of the scoring harness.

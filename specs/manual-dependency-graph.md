# Manual dependency graph

Generate the Manual graph from the same building requirements, unit unlock rules, producer rules, research catalog and production artwork used by the game. There is one public entity node per production button; research and Boolean gates are separate dependency nodes, not duplicate entities.

- Show the Construction Yard at the start; explain the workshop relationship as a rebuild edge, not a prerequisite for the starting Yard.
- Preserve AND/OR logic, required operational producers and the distinction between revealing a sidebar option and being able to produce it.
- Use horizontal ranks on desktop and top-to-bottom ranks on phones. Overflow scrolls only within the graph, never the Manual page.
- Drawing paths is progressive enhancement. Device resizing redraws the same nodes; keyboard focus and taps reveal connections and descriptive requirements.
- E00323 enters through the in-game Manual and verifies catalog parity, visible paths, both orientations and the user-reported buildings.

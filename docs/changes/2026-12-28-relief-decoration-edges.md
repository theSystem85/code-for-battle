- [x] **Keep decorative assets off relief edges** — Decorations, including complete multi-tile props and fallback ground details, are excluded wherever the existing 5×5 relief surface samples different elevations. Local editor strokes and undo invalidate all affected decoration pages; unchanged flat plateau interiors stay eligible.
  Spec: none (regression).
  Tests: U99820–U99824, E99820. The existing city structures and gameplay rules are not modified.

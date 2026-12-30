# Portable implementation skills v2

- Separate authoritative state transitions from presentation. Derive rows
  from state without mutating it. Keep board dimensions and prices together.
- Treat a command sequence as a replay. Count simulation ticks explicitly.
  Keep client preferences separate. Snapshot mutable collections by value.
- Use integer tile coordinates and a stable iteration order. Check boundaries
  and stationary obstacles before committing a step.
- Trace a short sequence by hand, including a rejected move and a repeated
  restore. Check every return field. Keep the final source self-contained.

## Application boundaries
Use one dispatcher and separate functions for the eight areas. Keep parsing,
validation and display projections independent of state changes. Favor
explicit versions and stable IDs. Bound expansion before allocating decoded
data. Keep drafts and persistent snapshots distinct. Derive controls and
accessible labels from state. Keep operational preferences out of game data.
For manual self-review, check replay determinism, empty queues, map edges,
conflicting reservations, corrupt files and interrupted work. Give any
private scratch checks stable identifiers. Do not include tests in the answer.

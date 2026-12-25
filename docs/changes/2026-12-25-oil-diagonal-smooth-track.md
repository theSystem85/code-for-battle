# Smooth single-track diagonal oil artwork

- [x] **Render continuous single-track diagonal oil artwork** (IMP-6b8dce91b2744f5fa7171525c30b058f). The decorative oil trail now draws one smooth centre-to-centre track through connected marks, in the style of the sand/dirt ground track renderer, instead of stair-stepped per-tile connector stamps; the dark oil ink is unchanged for lit and unlit marks and the separate flame overlay is untouched. Spec: [Oil trail arcade status](../../specs/oil-trail-arcade-status.md)

`src/rendering/oilTrailRenderer.js` replaces the four rotated connector-stamp
`drawImage` calls with one bounded Canvas path per visible mark: up to four
`moveTo`/`lineTo` segments between mark centres, stroked with dark ink and a second thin sheen using round caps
and joins (dark ink `rgba(12, 11, 19, 0.83)`, matching the replaced
`#0c0b13d4` stamp colour, plus a faint cool sheen line). The existing
connectivity rules are unchanged, so the displayed path is identical: each
visible edge is drawn once from its canonical direction, diagonal edges are
still skipped when an orthogonal neighbour exists, and carpet marks, fog,
trees, buildings and viewport culling behave as before. The prepared sprite
atlas drops its now-unused connector row (three rows to two, about 1 MB less
prepared memory across DPR 1–3). No oil placement, state, ignition, damage,
movement, pathfinding, targeting, weapons, AI or simulation code changed, and
no external asset was added.

No shared visual path interpolator exists yet for ground tracks; the ground
track renderer draws its own straight segments, so the oil renderer follows
that same direct-segment approach instead of introducing a new shared module.

## Verification

- Unit `tests/unit/oilTrailArtwork.test.js`: U09921 (identical base ink for
  lit/unlit, connector is now a stroke), U09929 (horizontal, vertical and
  turn links are continuous centre-to-centre segments with round joins),
  U09930 (diagonal runs are one smooth track and stay identical when lit),
  U09931 (tracks toward covered marks are omitted). All pass.
- Independent Mac Studio Chrome browser checks E09921, E09926 and E09927 all passed (1.6 s). Inspected diagonal, horizontal, vertical and turn PNG attachments. The diagonal base has exactly zero RGBA channel differences between lit and unlit states; separate flame artwork visible. A reused-context initial comparison was invalid because Chromium readback changed even two identical unlit paints; equivalent fresh contexts remove this confounder while retaining strict full-channel equality.
- Four focused rendering unit tests passed (0.293 s); canonical TODO validation and lint/6677 unique IDs passed. No gameplay or simulation test was needed for this isolated visual change.
- Short synthetic A/B on M5 Ultra Chromium ANGLE Metal, 192 existing unlit marks, 640×384 logical canvas DPR 2, alternated six batches of 30 draws per renderer with minimal readback: median per draw 0.207 ms old versus 0.170 ms new (~18% lower). These are renderer microbenchmark submission/readback timings, not a full-game FPS or exclusive GPU execution measurement.
- Qwen broker measured 02:38:12–02:42:27 CET (4m15s wall; active compute unavailable).

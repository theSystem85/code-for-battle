# Spec 065: SSE rectangular group tags + grouped terrain/debris selection

## Scope
- Add a `group` tagging workflow to Sprite Sheet Editor (SSE).
- Allow assigning numeric group labels (`group_X`, X in 1..999) while painting.
- Restrict grouped paint operations to rectangular regions.
- Use grouped variants at runtime for `rocks`, `decorative`, and `debris` tags.

## SSE behavior
1. `group` exists in the static default SSE tag list.
2. Sidebar shows `group id` numeric input directly under `Add tag` input.
3. When active tag is `group` and user drags on tiles:
   - The drag operation is interpreted as rectangle paint only.
   - All tiles in the rectangle get only `group_X` (no plain `group` tile tag persisted).
   - Existing `group` / `group_*` tags on affected tiles are replaced.
4. On mouse release after group paint, `group id` auto-increments by 1 up to max 999.
5. Single-tile clicks do not create groups; grouped assignment requires at least 2 tiles.
6. If Group mode clicks a tile that already has a group label and no drag rectangle is formed, that tile’s group label is removed.
7. Group drag feedback is immediate once coverage reaches at least 2 tiles, and Group-highlight overlay is yellow while drawing.
8. Removing one tile from an existing group removes the full matching `group_X` cluster from the sheet metadata.

## Runtime grouping behavior
1. Group definitions are valid only when a `group_X` cluster forms a perfect rectangle.
2. Grouped selection applies to:
   - Rocks (`rocks`/`rock`)
   - Decorative land tiles (`decorative`)
   - Debris decals (`debris`)
3. Runtime prefers larger grouped variants before smaller ones when matching map footprints.
4. Debris placement uses destroyed building footprint dimensions; if no matching grouped debris exists, fallback to regular 1x1 debris selection.
5. Group-tagged tiles are exclusive to their declared rectangle and must never be selected by non-group candidate paths (including 1x1 fallback) or by partial/smaller implicit group usage.

## Persistence
- Decal save/load payload includes grouped footprint metadata (`groupWidth`, `groupHeight`, `groupOriginX`, `groupOriginY`) so grouped debris rendering survives save/resume.

Audit evidence: [Qwen batch 13](../docs/spec-audit-qwen-batch13.md) row 7 sampled the group-tag workflow and runtime grouping against `src/ui/spriteSheetEditor.js` (`DEFAULT_SSE_TAGS` :70, `applyGroupTagToTile` :1010–1018, `removeGroupTagsFromTile` :1021–1044, live rectangle feedback :1143–1153, auto-increment/click-removal :1184–1194), `index.html` (:2432–2445), `src/rendering/textureManager.js` (rectangle validation :496–504, larger-first sort :533–535, 1x1 exclusion :403–404), `src/game/tileDecals.js` (:109–158) and `src/saveGame.js`/`src/network/stateSync.js` with U04456/U04457/E00227 at commit `dccaedbadf43e252e3118c0dd8680ab058ebaf97`. Status: partial — the runtime catalog, exclusivity, debris footprint stamping and persistence round-trip match exactly with inspected assertions (tests not run); the eight SSE group-paint workflow clauses are source-only. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report.

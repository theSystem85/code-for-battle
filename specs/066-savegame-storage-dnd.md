# 066 - Savegame storage quota UX and map drag/drop import

## Goals
- Allow loading [supported save files](051-save-game-import-export.md) by dragging and dropping them directly onto the game map canvas.
- Show richer save-list hover information for local saves:
  - current save file size
  - remaining local storage capacity before quota is exceeded
- Handle browser storage quota-exceeded failures gracefully during save attempts:
  - catch browser quota errors
  - disable the browser Save button while quota remains exceeded
  - show a tooltip on the disabled Save button explaining the reason
  - show a notification that also explains export/import + drag/drop workflow
- Add a direct **Download Save** action beside the existing Save button that exports the current game in the selected format without writing a named browser save.

## Functional requirements
1. **Map drag/drop load**
   - The game canvas accepts dropped files.
   - Register drop handling once when the game canvas becomes available during startup, independently of deferred save-menu initialization. Later initialization must not duplicate listeners (BUG-a5391d955eec4eefa8ee3f08b10d337c).
   - Use the shared file decoder for JSON, CFB and CFBZ. Open the first valid dropped save. Use the picker to import replays.
   - Browser default file-open navigation must be prevented for file drops over the map canvas (including capture-phase handling so nested listeners do not miss the event).
   - Save files dropped on the map are loaded directly from file payload and **must not** be persisted as imported browser save entries.
2. **Save-list tooltip details**
   - For each non-builtin save row, the hover tooltip includes:
     - stored payload size in bytes with scaled binary units from KiB upward
     - estimated free browser storage, or unavailable when unknown, per the [save overview](save-overview.md)
3. **Quota-exceeded save behavior**
   - Quota errors from browser storage writes are detected via browser-compatible quota error signatures.
   - Save action is disabled after a quota-exceeded failure.
   - Save button remains disabled until storage is writable again (e.g., deleting saves).
   - User receives an explanatory notification including the fallback workflow.
4. **Direct download button**
   - A dedicated button in Save/Load controls exports the current game to a file immediately.
   - This action does not depend on browser storage quota.

## Non-goals
- Cloud save sync.
- Codec implementation belongs to [compressed save files](compressed-save-files.md).

## Audit evidence

Audit evidence: [Qwen batch 1](../docs/spec-audit-qwen-batch1.md) rows 13–15 re-checked requirements 2–4 (download button, tooltip storage estimate, quota behavior) against source and test sources at commit `c088e34c3435bf4b9e30fbe655f28a10f80df6bb`; requirement 1 (BUG-a5391d955eec4eefa8ee3f08b10d337c) was covered by the earlier audit. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.

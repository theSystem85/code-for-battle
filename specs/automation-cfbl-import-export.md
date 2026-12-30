# Automation `.cfbl` import and export

## Purpose
Players can move automation state-machine definitions between browsers and share multiple definitions in one recognizable file.

## File contract
A `.cfbl` file is UTF-8 JSON with `type: "code-for-battle.automations"`, `version: 1`, and a non-empty `automations` array. Each item contains a display `name`, canonical CFBL `source`, and its global `enabled` state. Runtime bindings and match state are intentionally excluded.

## User experience
The left sidebar includes an Automations accordion immediately after Save/Load. It lists the policy store's current entries, mirrors global enablement, selects definitions for joined-name group export, exports all definitions, and imports one or more files. Invalid files show a notification. Every colliding display name asks whether to replace the existing definition, keep a suffixed copy, or skip that imported definition.

Downloads use slugified display names, keep a short portion of every name for a group, and cap the basename at 52 characters.

## Acceptance
- Store changes update both the sidebar and existing automation dialog through the existing subscription.
- Imports use the store save/enable operations and therefore existing persistence and multiplayer mutation behavior.
- File magic, version, shape, conflict behavior, and filename generation have focused unit coverage.
- Hardware 75 FPS acceptance is pending on Patrick's qualifying GPU; this event-driven UI adds no simulation-frame work.

Audit evidence: [Qwen batch 11](../docs/spec-audit-qwen-batch11.md) rows 18–19 sampled the generic file contract and the import/export UI wiring against `src/automation/automationFiles.js` (`AUTOMATION_FILE_TYPE`/`AUTOMATION_FILE_VERSION`, `automationFilename` 52-character default cap, `parseAutomationFile`), `src/ui/policies/automationSidebar.js` (import/conflict path, failure notification, store subscription) and `index.html` (`#automationFilesMenu` after Save/Load) with U07053/U07054/U07055 at commit `569de9094a1f8bf2bb458f2d230bb60a502bf106`. Status: the magic/version validation, filename grouping and three-way conflict resolution have inspected assertions (tests not run); empty-array rejection and exact default length boundary remain source-only; the sidebar notification/subscription wiring is source-only. CFBL source grammar, runtime bindings and multiplayer mutation semantics were out of that batch's scope. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report.

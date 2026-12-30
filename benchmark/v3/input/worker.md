# One worker turn

Return one JSON object. The trusted Pi adapter supplies model identity and
usage outside the answer. Answer keys are files (object mapping relative
paths to complete UTF-8 file contents), assets (array matching the schema),
feedback (short string), delegates (array of task strings) and final
(boolean). Optional keys default to empty or false. No code fences.
Only letters, digits, dot, underscore and hyphen in path components, starting
with an alphanumeric. Only html, css, js, mjs, json, md or txt extensions.
Use lower-case extensions. The assets/ directory is reserved for the broker.
Limit the whole project to 128 text files and 2 MiB of UTF-8 content.

A receives this task once and must return the entire project with all asset
requests in the same response. No review or correction. B may issue any
number of turns and same-model delegated tasks within the shared deadline.
Each answer replaces the named files only. The orchestrator sees accepted
project text, asset receipts and the previous group's feedback. Delegates
receive the common snapshot and return patches with concise findings for
the orchestrator. Delegates cannot spawn further workers directly. Earlier
delegates in request order win file conflicts. Reconcile conflicts in the
next turn. Submit final=true without delegates to finish. Asset requests
have immutable unique IDs, so request only new work. No access to external
tools, game source, other runs or evaluator. Respect the remaining time on
each request. Prioritize a bootable app before polish.

The controller supplies the current UTC time, common absolute deadline,
remaining global time, work limit, and phase on every request. In B the
last 600 seconds are reserved for final integration: no new delegate or
media requests during the finalization phase. A work turn reaching the
cutoff is cancelled and the next turn receives the accepted project and
structured feedback. Return a bootable result before the hard deadline.

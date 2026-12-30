# Protocol 4 worker turn (Civic Harbor track split)

Return one JSON object per request. The trusted adapter supplies model
identity and usage outside the answer. Answer keys are files (object mapping
relative paths to complete UTF-8 file contents), assets (array matching the
track's asset schema below), feedback (short string), delegates (array of task
strings), final (boolean) and the optional issues array described at the end.
Optional keys default to empty or false. No code fences. Only letters, digits,
dot, underscore and hyphen in path components, starting with an alphanumeric.
Only html, css, js, mjs, json, md or txt extensions. Use lower-case
extensions. The assets/ directory is reserved for host-materialized media.
Limit the whole project to 128 text files and 2 MiB of UTF-8 content.

## Track A: one response, supplied library

You receive the task once and must return the entire project in one single
response. There is no review, correction, delegation, feedback loop or media
generator on this track: delegates must be empty and no second call exists.
The request lists the reviewed supplied asset library as metadata only
(logical name, kind, byte size, sha256 and license approval). Request library
items with the supplied schema: {id, kind, logicalName}. The host verifies the
pack again and materializes the approved bytes at assets/<id>.<ext>. Never
request generation, never embed binary or base64 content yourself and never
copy third-party assets. There is no broker on this track.

## Track B: 60 minutes, generated assets

The orchestrator and same-model delegates share one deadline. Each complete
accepted response replaces the named files atomically. No deletes and no
command execution. The orchestrator sees accepted project text, asset receipts
and the previous group's feedback. Delegates receive the common snapshot and
return patches with concise findings for the orchestrator. Delegates cannot
spawn further workers directly. Earlier delegates in request order win file
conflicts. Reconcile conflicts in the next turn. Asset requests must match the
companion asset schema (broker jobs with unique immutable IDs). The last 600
seconds are finalization only: no new delegate or media requests. Submit
final=true without delegates to finish.

## Both tracks

The controller supplies the current UTC time, the common absolute deadline,
remaining global time, the shorter work limit and the phase on every request.
Respect them and stop cooperatively before the deadline. No access to external
tools, game source, other runs or the evaluator. Prioritize a bootable app
before polish.

## Optional public issue events

Any answer may include at most 8 issues. Each issue is an object with exactly
the keys specId (a stable identifier such as TASK-3 or V4-2), category (one of
ambiguity, conflict, missing-detail, unavailable-dependency, tool, harness),
issue (one succinct sentence naming what was observed) and suggestion (one
succinct sentence proposing a fix). Each text field is 8 to 300 characters.
Never include private chain-of-thought, raw prompt text, credentials, tokens
or personal information. Issues are recorded as diagnostics only: they never
change the grade, trigger reruns or feed back into the task.

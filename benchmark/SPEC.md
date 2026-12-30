# Code for Battle benchmark • Civic Works v2

The benchmark lives here in the existing Code for Battle repository.
Keep the task, harness, judge and fixtures together for independent review.
Build separate runtime bundles from the allowlists in package.py. Never
mount the repository into generation. No submodule or separate repository.

The historical README asks whether a model can implement a game in a single
generation. The v2 comparison measures a broad, deterministic subset of
application behavior in one generation and under a fixed revision budget.
The [application contract](input/v2/spec.md), [companion](input/v2/courier.md)
and [portable skills](input/v2/skills.md) are the entire frozen task.
[inputs.json](inputs.json) locks their bytes. Both tracks use the same
entry points, inputs, limits, scoring and judge. See [protocol](README.md).

## Trace to ordinary CFB requirements

The source revision is [baseline.txt](baseline.txt). The links below are
reviewer context, never model input. See the [audit](../docs/spec-audit-2026-12-30.md)
for documentation corrections and unresolved evidence.

| Area | CFB source | Sampled abstract behavior | Points |
| --- | --- | --- | ---: |
| shell | [Portrait](../specs/043-sidebar-action-button-style.md), [Zen](../specs/zen-mode.md) | responsive layout, focus, buttons, labels, HUD | 10 |
| settings | [Apply](../specs/136-map-settings-apply-button.md), [disclosures](../specs/local-ai-ordinary-economy-and-commentary.md) | draft, refusal, revert, accordion state | 10 |
| terrain | [Generation](../specs/057-map-generation-terrain-controls.md), [organic terrain](../specs/organic-terrain.md) | seeded layout, connected edges, adjacency and clipped render layers | 10 |
| traffic | [Ordinary navigation](../specs/2026-12-22-ordinary-navigation.md), AGENTS rule 11 | center tile, overlapping footprints, ownership, reservation blocking | 10 |
| works | [Grid](../specs/2026-12-25-building-power-disconnect.md), [rates](../specs/2026-12-29-production-power-deficit.md) | owner-local building connections, admission, payment and progress | 10 |
| logistics | [Queue controls](../specs/production-stack-controls.md), [traffic](../specs/friendly-ordinary-traffic.md) | stock, capacity, availability, stable ordering and delayed arrivals | 10 |
| archive | [Save workflow](../specs/051-save-game-import-export.md), [storage](../specs/browser-save-storage-compression.md), [overview](../specs/save-overview.md), [editor](../specs/save-editor-cfbz.md) | bounded run-length encoding, legacy compatibility, metadata, atomic import and protected edits | 10 |
| lifecycle | [Offline](../specs/095-offline-mode.md), [native](../specs/capacitor.md), [tutorial](../specs/021-tutorial-system.md), [demos](../specs/dev-feature-demos.md), [reload](../specs/reload-worker.md) | readiness, migration, demo exit and peer-deferred checkpoint restoration | 10 |
| companion | [Global](../specs/000-global-specs.md), [resume](../specs/015-autosave-resume.md) | controls, simulation time, movement, collection, render, mute and snapshots | 20 |

The charter in .specify/memory/constitution.md and AGENTS inform separation
of concerns, explicit state, deterministic checks and stable test IDs.
The skill summary is original. Project art, deployment and authenticated
queue instructions have no role in generation. Architecture and test style
are guidance only. The judge samples visible behavior, with no style points.

C2 is an invented instructional codec, separate from CFB2 and CFBZ. The
formulas, board sizes, interface and commands are benchmark design choices.
These isolated requests do not certify integrated game operation, actual
database durability, gzip compatibility, browser rendering, native devices,
service workers, performance, accessibility compliance or overall game parity.
All combat systems and operational automation are excluded. There are no
gameplay code changes, new production entities or schema migrations.

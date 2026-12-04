# In-game TODO requirements and QA

FEAT-688373f6582848aa8c1a41f88a94f29e

The dev TODO tab opens on **Not implemented**. Use **Specification** to find items with missing details, enough detail, or explicit implementation approval. The repository-assigned `#N` stays with the item after sorting, filtering, edits, and completion. Search for `#N` in the game or run `node scripts/todo.mjs get '#N'` for the canonical ID, criteria, and references. For voice review, `node scripts/todo.mjs query '{"unimplemented":true,"sort":"index"}'` lists unfinished records in index order.

## Answer and approve

- Expand a TODO to see the questions, choices, and saved answers. **Answer open questions** steps through all outstanding questions in index order, independently of the current list filter. **Review answers** opens an item's questionnaire, including saved values.
- Each **Save and continue** writes one answer to Redis. **Skip** leaves the question open. An item has enough detail when it has acceptance criteria, a complexity estimate, and valid answers to all questions. **Mark ready for implementation** also requires an eligible implementation status and implemented dependencies.
- Changing an answer or editing the Git record clears the effective approval. A repository edit invalidates the answers from the previous specification, with a message prompting review. **Withdraw approval** keeps current answers.
- New questions use stable IDs and a `choice`, `text`, or bounded `number` type. The [To-Do List skill](../skills/to-do-list/SKILL.md) describes how to prepare them. The initial review covers all 55 unfinished records at the start of this change. Seven already have enough detail. The other 48 records contain 73 prompts, including 62 multiple-choice questions. Four regression reports arrived on dev during integration with specific acceptance criteria and enough detail to approve. Some clarification prompts ask which part of an already-landed feature needs investigation.

## QA and access

At the bottom of **Settings → Runtime Config**, save a TODO access token. The app verifies the token against the dev endpoint and stores it in a dedicated IndexedDB database on that browser origin. Remove it in the same section. The endpoint accepts a bearer token in the request header. The Redis credential stays server-side.

Eligible implemented items offer **Mark done** and **Report bug** for the current implementation revision. On the branch deploy, that revision must also be present in the running build. A bug report requires reproduction notes. The latest result updates filters such as **Awaiting QA**, **Completed**, and **Failed QA**. A new implementation revision supersedes a saved in-game result. Existing Git verification history remains part of the repository record.

The Netlify branch deploy needs the existing Functions-scoped Upstash REST configuration and `REDIS_KEY_PREFIX=dev:`. Set a new high-entropy `TODO_ACCESS_TOKEN` as a secret for Functions in the branch-deploy context. Give the runner a separate high-entropy `TODO_READ_TOKEN` if it only needs to read. A redeploy makes changes to the environment available to the function. The API confines feedback to `dev:todo-feedback:v1` and uses per-item version checks to reject overlapping writes. Answers and playtest notes are private feedback. Avoid putting private content in the public Git records.

## Scheduled coding agent

Configure the authorized coding runner on a five-hour interval, with a single active run at a time and the read token supplied by its secret environment. Start each run from the latest `origin/dev`. Run `node scripts/todo.mjs queue` to get only currently approved work with satisfied dependencies. Each result includes the canonical record, linked spec paths, index, current edit token, and the saved question/answer pairs. An empty array means no item is ready. A command error means the runner could not read feedback. Keep requirements and QA text scoped to the product decision at hand.

Pick a small batch within the available implementation budget. Recheck approval and the edit token before beginning and before publishing changes. Reconcile implemented items using the existing TODO CLI and the repository workflow. The next queue read drops items whose repository status or specification has changed. `node scripts/todo.mjs failed-qa` provides current bug reports for triage into new or existing TODOs. A report alone does not grant implementation approval.

## Verification

Run the TODO CLI validation and the repository checks. The browser test exercises the form with an intercepted API. The function tests cover write/read authorization, typed input, stale approvals, concurrent writes, QA revision checks, and Redis namespace isolation. No change runs in the simulation or renderer loops. Qualifying-hardware 75 FPS acceptance is pending and follows the [reference hardware protocol](../performance_improvement.md).

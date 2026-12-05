---
name: implement-approved-todos
description: Process a batch of approved Code for Battle TODOs when invoked by an external scheduler.
---

# Implement approved TODOs

Each invocation handles one implementation batch. The external scheduler owns the five-hour cadence and permits one active invocation at a time. Give the scheduler this agent prompt:

> Open the Code for Battle repository and follow `skills/implement-approved-todos/SKILL.md` for one run.

## Load the approved queue

1. Read [AGENTS.md](../../AGENTS.md) and work in a clean checkout based on the latest `origin/dev`. Preserve any existing workspace edits. Follow the repository's verification and delivery rules.
2. The runner receives the same game access token in its secret environment as `TODO_ACCESS_TOKEN`. Use it for authenticated reads through the game's dev feedback API. The API reads the saved answers and approvals from Redis. Keep the token and raw API responses out of prompts, logs, commits, and reports.
3. From the repository root, run `node scripts/todo.mjs queue` to materialize the prepared queue. The command combines the canonical records in `TODO/records/` with the current Redis approval and answers, verifies dependencies, and returns priority-ordered JSON. Read the result locally. If writing it to a temporary file, restrict access to the runner and remove it when finished.
4. An empty array ends the run without changes. An authentication, network, or data error ends the run with a brief blocker report that omits credentials and private feedback. Only items returned by a successful queue read are eligible.

## Deliver one batch

1. Take the next eligible item in queue order. Default to one item per run. Use a larger batch when the scheduler prompt gives a batch size and the items fit the run's implementation and verification budget.
2. For each selected item, read its description, acceptance criteria, linked specs, dependencies, and `requirementAnswers`. Use its canonical ID for Git work and its short index in summaries. Interpret answers as product requirements. If a requirement conflicts with the specification or remains ambiguous, leave the item open and report what needs clarification.
3. Re-read the queue from the latest `origin/dev` before starting work and again before publishing. Compare eligibility, the repository edit token, and saved answers for each selected item. If they changed, re-evaluate the item against the current requirements and publish only work covered by current approval. Keep the refresh checkout separate from staged TODO reconciliation so a local status change cannot hide an approval in the live queue.
4. Implement and verify the batch under the repository rules. Reconcile each completed TODO with the change, advance the implementation revision as applicable, and leave manual QA for the player. Keep only the relevant implementation and test details in public Git history.
5. Report the short indices, outcomes, verification and any blockers. Current failed QA notes can be read with `node scripts/todo.mjs failed-qa` when needed for context. A failed QA result alone does not grant implementation approval.

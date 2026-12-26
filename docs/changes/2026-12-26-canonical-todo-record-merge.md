# Merge canonical TODOs by stable record ID

Parallel agents used to receive line-level Git conflicts when independent ticket edits shared a JSONL shard. The repository now provides a semantic merge driver and a mandatory rebase workflow in AGENTS.md.

Before rebasing, run `node scripts/todo-merge.mjs configure` in the checkout. The driver merges independent IDs and disjoint edits to the same ID, preserves append-only prompt history, and rejects record deletion, revision regression or incompatible verification/status. If two edits genuinely conflict, the responsible agent reads both record versions and reconciles the intended change. The `resolve-shard` command accepts only an explicit per-ID resolution and retains every other independent record; it refuses dropped history and invented verification evidence. It does not choose an entire shard's ours/theirs version.

After the rebase, `node scripts/todo-merge.mjs reconcile-indexes origin/dev` preserves existing upstream indexes and deterministically renumbers only new IDs that collide, including across shards. Run canonical validation, commit any index correction, and fast-forward push the tested work. If the branch moved, rebase again. The merge driver is repository-local, not global; it neither bypasses publication permissions nor changes access or deployment controls.

Tests U13000–U13006 cover independent edits, append-only histories, conflicts, verification coherence, cross-shard collisions and an actual isolated Git rebase. Existing canonical TODO management tests also pass.

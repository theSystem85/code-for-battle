# Save compression evaluation

Codex using GPT-6. Local isolated experiment requested by Patrick.

> Evaluate dramatically reducing roughly 6 MB Code for Battle saves before deciding adoption. Stay in this isolated worktree. No pushing, publishing, live TODO updates, migrations, production or gameplay changes, targeting or weapon work, private saves or personal data. Treat snapshots as opaque and retain every byte and all metadata. Use only repository fixtures and newly generated ordinary neutral maps. No external network or new packages without approval.
>
> Inspect importer, exporter, storage, compression, size sources, tracked missions, fixtures, extensions and schemas without dumping contents. Compare plain JSON and offline lossless compression. Consider a simple versioned binary container with validation and bounded inflation, IndexedDB, base64, asynchronous behavior and iPadOS 16 WebView compatibility.
>
> Build a bench-only importer/exporter. Demonstrate exact recovery, semantic game load and safe failure. Run focused unit tests and real Google Chrome Playwright through the normal entry point. Measure serial repeated encode/decode, Blob sizes, ratios, MiB and percent smaller across map sizes including about 6 MB. Distinguish gzip assets from decoded data and label untested devices.
>
> Deliver specs/savegame-compression-evaluation.md with commands, per-fixture evidence, tradeoffs, recommendation, future legacy compatibility, verified mission and saved fixture transition and rollback. Use collision-free U99901+ and E99901+ IDs. Commit the clean local candidate without release notes. Report commit, tree, counts, measurements, direct time and remaining work.

## Work log

Codex using GPT-6. Measured local work through report completion on 2026-12-28 from 23:03:55 to 23:09:44 UTC (5m 49s). Approximately 310 seconds of direct investigation, implementation, verification and reporting, about 35 seconds waiting on tools. Browser and suite runs overlapped other work and are counted once. Local commit bookkeeping follows this interval. Dev verification pending by design.

Focused Vitest passed 3/3 and Chrome Playwright passed 2/2. npm run lint:fix:changed and focused ESLint passed. npm run test:unit -- --configLoader runner reproduced 22 baseline failures. npm run lint and npm run test:ids reproduced existing failures. See [measurements and verification](../specs/savegame-compression-evaluation.md) for commands, times and exceptions.

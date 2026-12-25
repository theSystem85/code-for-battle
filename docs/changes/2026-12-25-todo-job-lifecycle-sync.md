# 2026-12-25 — TODO job lifecycle sync adapter

## Feature

- [x] **Report actual broker job lifecycle through the canonical TODO list** — a narrow scheduler adapter (`scripts/todoJobSync.mjs`, `src/todo/jobSync.js`) maps explicit ticket/alias batches onto the existing validated job reports via `reportJob`/`listJobs`, gates claimed stages on evidence, confirms deployment only from verified fresh receipts and never overrides other writers or canonical records.
  - Spec: [specs/live-agent-job-tracking.md](../../specs/live-agent-job-tracking.md)

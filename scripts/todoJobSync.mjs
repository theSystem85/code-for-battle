#!/usr/bin/env node
// FEAT-3864dc2b77ce4d40af0c6ecce2860ff0 — lifecycle sync adapter for the
// canonical shared TODO job reports.
//
// Narrow CLI for an authorized AI Lab scheduler to report actual broker
// states (queued/active/tested/blocked/completed) through the existing
// `scripts/todo.mjs` reportJob/listJobs path. The caller supplies the
// canonical ticket ID and broker job alias mapping explicitly; nothing is
// auto-discovered, no command is executed, and no credential is read,
// printed or persisted here. Network access uses only the runner's existing
// authorized token environment (TODO_READ_TOKEN / TODO_ACCESS_TOKEN); the
// existing compare-and-set conflict handling is never bypassed.
//
// Usage (from the repository root):
//   node scripts/todoJobSync.mjs report --input jobs.json [--dry-run]
//   node scripts/todoJobSync.mjs report            (job document on stdin)
//   node scripts/todoJobSync.mjs list              (read-only live reports)
//
// Input document:
//   { "jobs": [ { "ticket": "FEAT-<32 hex>", "alias": "agent/example-1225",
//       "state": "active", "model": "...", "environment": "...",
//       "commit": "<hex>", "tests": "...", "remaining": "...",
//       "openQuestions": 0,
//       "deployment": { "claimed": "deployed|pending|unavailable",
//         "verified": true, "at": "<ISO timestamp>", "commit": "<hex>" } } ] }
//
// A claimed tested/completed stage is only reported when commit, tests and
// environment evidence is present; deployment is only reported as DEPLOYED
// with an explicit verified, fresh receipt matching the candidate commit.
// Missing or expired metadata yields an "unable to verify" report, never a
// false completion. Canonical TODO records, approvals and QA are never
// written by this adapter.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { jobSummary, normalizeJob, parseSyncInput, planJobs, resolveWrite, SYNC_INPUT_LIMIT } from '../src/todo/jobSync.js'
import { listJobs, readFeedback, reportJob } from './todo.mjs'

/**
 * Report one validated batch. Reads the live reports once, then writes only
 * this adapter's own attributed reports through the existing CAS path.
 * Per-job failures are isolated; the batch result marks conflicts and
 * failures so the caller can reconcile without guessing.
 */
export async function syncJobs(input, { env = process.env, now = Date.now() } = {}) {
  const parsed = parseSyncInput(input)
  if (!parsed.ok) return { ok: false, error: parsed.error, jobs: [] }
  let live
  try {
    live = await readFeedback(env)
  } catch (error) {
    // Missing tokens or an unreachable store fail the whole batch before any write.
    return { ok: false, error: error.message, jobs: [] }
  }
  const jobs = []
  for (const job of parsed.jobs) {
    const normalized = normalizeJob(job, { now })
    if (!normalized.ok) {
      jobs.push({ ticket: job.ticket, alias: job.alias, claimed: job.state, action: 'failed', notes: [normalized.error] })
      continue
    }
    const summary = jobSummary(job.ticket, job.alias, job.state, normalized)
    const decision = resolveWrite(live?.[job.ticket]?.job ?? null, job.alias, normalized.report)
    if (decision.action !== 'write') {
      jobs.push({ ...summary, action: decision.action, notes: [decision.reason, ...normalized.notes] })
      continue
    }
    try {
      await reportJob(job.ticket, normalized.report, { env, expectedJob: live?.[job.ticket]?.job ?? null })
      jobs.push({ ...summary, action: 'written', notes: normalized.notes })
    } catch (error) {
      jobs.push({ ...summary, action: 'failed', notes: [...normalized.notes, error.message] })
    }
  }
  return { ok: !jobs.some(job => job.action === 'failed' || job.action === 'conflict'), jobs }
}

function readInputDocument(file, inputText) {
  if (inputText !== undefined) return inputText
  if (file) {
    if (file.split(/[\\/]/).includes('..')) throw new Error('--input must not contain parent path segments')
    const text = readFileSync(file, 'utf8')
    if (text.length > SYNC_INPUT_LIMIT) throw new Error('Input document is too large.')
    return text
  }
  return readFileSync(0, 'utf8')
}

export async function run(argv, { env = process.env, inputText, now = Date.now() } = {}) {
  const [command, ...rest] = argv
  if (command === 'list') return { ok: true, jobs: await listJobs({ env }) }
  if (command !== 'report') throw new Error('Usage: node scripts/todoJobSync.mjs report [--input <file>] [--dry-run] | list')
  let file = null
  let dryRun = false
  for (let index = 0; index < rest.length; index++) {
    const flag = rest[index]
    if (flag === '--dry-run') {
      dryRun = true
      continue
    }
    if (flag !== '--input') throw new Error(`Unknown flag ${flag}`)
    const value = rest[++index]
    if (value === undefined) throw new Error(`Missing value for ${flag}`)
    file = value
  }
  const text = readInputDocument(file, inputText)
  if (!text.trim()) throw new Error('Provide a job document with --input <file> or on stdin.')
  let document
  try {
    document = JSON.parse(text)
  } catch {
    throw new Error('Input is not valid JSON.')
  }
  if (dryRun) return planJobs(document, { now })
  return syncJobs(document, { env, now })
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const result = await run(process.argv.slice(2))
    console.log(JSON.stringify(result, null, 2))
    if (!result.ok) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

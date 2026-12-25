/**
 * FEAT-3864dc2b77ce4d40af0c6ecce2860ff0 — lifecycle sync adapter for the
 * canonical shared TODO job reports.
 *
 * Pure, offline translation between an authorized scheduler's broker job
 * mapping and the validated job metadata consumed by scripts/todo.mjs
 * (`reportJob`/`listJobs`). Guarantees enforced here:
 *
 * - The caller supplies every canonical ticket ID and broker alias mapping
 *   explicitly. Nothing is auto-discovered from paths, logs or processes.
 * - Credentials are never read, printed, persisted or accepted here; the
 *   network layer only uses the runner's existing authorized token
 *   environment (TODO_READ_TOKEN / TODO_ACCESS_TOKEN).
 * - A claimed stage is reported only when the caller supplies bounded,
 *   fresh evidence for it. Missing or expired metadata produces an explicit
 *   "unable to verify" report instead of a false completion.
 * - `deploy: 'DEPLOYED'` requires an explicit verified deployment receipt
 *   that is fresh and matches the reported candidate commit. A report is
 *   never a deployment receipt on its own.
 * - Canonical TODO records, approvals and QA are never touched; only the
 *   inert feedback job report is written, through the existing CAS path.
 */

import { ID_PATTERN, isTimestamp } from './schema.js'
import {
  JOB_COMMIT_PATTERN, JOB_QUESTIONS_LIMIT, JOB_WORKTREE_LIMIT, JOB_WORKTREE_PATTERN,
  parseJobMetadata
} from './jobMetadata.js'

// Broker-facing claim names accepted from the scheduler mapping.
export const SYNC_STATES = ['queued', 'active', 'tested', 'blocked', 'completed']
// A deployment receipt older than this no longer confirms the current Dev
// deployment; the report then says so instead of claiming a stale deploy.
export const JOB_RECEIPT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
export const SYNC_BATCH_LIMIT = 50
export const SYNC_INPUT_LIMIT = 65536

const STATE_BY_CLAIM = { queued: 'QUEUED', active: 'ACTIVE', tested: 'CANDIDATE_TESTED', blocked: 'BLOCKED', completed: 'COMPLETED' }
const CLAIMED_DEPLOYS = ['deployed', 'pending', 'unavailable']
// Fields of one caller-supplied mapping entry and of its deployment receipt.
const JOB_FIELDS = ['ticket', 'alias', 'state', 'model', 'environment', 'commit', 'tests', 'remaining', 'openQuestions', 'deployment']
const DEPLOYMENT_FIELDS = ['claimed', 'verified', 'at', 'commit']
// Wire fields compared for idempotency; the server-owned `spec`/`at` never count.
const REPORT_KEYS = ['state', 'worktree', 'model', 'commit', 'tests', 'remaining', 'openQuestions', 'deploy']

const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
const isHexCommit = value => typeof value === 'string' && JOB_COMMIT_PATTERN.test(value)
const field = (job, key) => job?.[key] ?? null

/**
 * Validate one caller-supplied batch document `{ jobs: [...] }`. Returns
 * `{ ok: true, jobs }` with structural copies or `{ ok: false, error }`.
 * Text content safety (limits, secrets, paths) is re-checked against the
 * shared job metadata validation when the report is composed.
 */
export function parseSyncInput(raw) {
  if (!isObject(raw) || !Array.isArray(raw.jobs) || !raw.jobs.length) return { ok: false, error: 'Input needs a non-empty jobs array.' }
  if (raw.jobs.length > SYNC_BATCH_LIMIT) return { ok: false, error: `At most ${SYNC_BATCH_LIMIT} jobs per batch.` }
  const seen = new Set()
  const jobs = []
  for (const [position, job] of raw.jobs.entries()) {
    if (!isObject(job)) return { ok: false, error: `Job ${position} must be an object.` }
    const keys = Object.keys(job)
    if (!keys.every(key => JOB_FIELDS.includes(key))) return { ok: false, error: `Job ${position} has an unknown field.` }
    for (const required of ['ticket', 'alias', 'state']) {
      if (!keys.includes(required)) return { ok: false, error: `Job ${position} is missing ${required}.` }
    }
    if (!ID_PATTERN.test(job.ticket)) return { ok: false, error: `Job ${position}: ticket must be a canonical TODO ID.` }
    if (seen.has(job.ticket)) return { ok: false, error: `Duplicate ticket ${job.ticket} in batch.` }
    seen.add(job.ticket)
    if (typeof job.alias !== 'string' || job.alias.length > JOB_WORKTREE_LIMIT || job.alias.includes('..') ||
        !JOB_WORKTREE_PATTERN.test(job.alias)) {
      return { ok: false, error: `Job ${position}: alias must be a safe relative worktree alias.` }
    }
    if (!SYNC_STATES.includes(job.state)) return { ok: false, error: `Job ${position}: state must be one of ${SYNC_STATES.join(', ')}.` }
    for (const text of ['model', 'environment', 'tests', 'remaining']) {
      if (job[text] !== undefined && (typeof job[text] !== 'string' || !job[text].trim())) {
        return { ok: false, error: `Job ${position}: ${text} must be non-empty text.` }
      }
    }
    if (job.commit !== undefined && !isHexCommit(job.commit)) return { ok: false, error: `Job ${position}: commit must be a hexadecimal id.` }
    if (job.openQuestions !== undefined && (!Number.isSafeInteger(job.openQuestions) || job.openQuestions < 0 || job.openQuestions > JOB_QUESTIONS_LIMIT)) {
      return { ok: false, error: `Job ${position}: openQuestions must be a bounded integer.` }
    }
    if (job.deployment !== undefined) {
      const deployment = job.deployment
      if (!isObject(deployment)) return { ok: false, error: `Job ${position}: deployment must be an object.` }
      if (!Object.keys(deployment).every(key => DEPLOYMENT_FIELDS.includes(key))) return { ok: false, error: `Job ${position}: deployment has an unknown field.` }
      if (!CLAIMED_DEPLOYS.includes(deployment.claimed)) return { ok: false, error: `Job ${position}: deployment.claimed must be deployed, pending or unavailable.` }
      if (deployment.verified !== undefined && typeof deployment.verified !== 'boolean') return { ok: false, error: `Job ${position}: deployment.verified must be boolean.` }
      if (deployment.at !== undefined && !isTimestamp(deployment.at)) return { ok: false, error: `Job ${position}: deployment.at must be an ISO timestamp.` }
      if (deployment.commit !== undefined && !isHexCommit(deployment.commit)) return { ok: false, error: `Job ${position}: deployment.commit must be a hexadecimal id.` }
    }
    jobs.push({ ...job })
  }
  return { ok: true, jobs }
}

/**
 * Check an explicit deployment receipt against the reported candidate.
 * Only a verified, fresh, matching receipt confirms a deployment; every
 * other case is "unable to verify" and must not become `DEPLOYED`.
 */
export function verifyDeployReceipt(deployment, commit, now = Date.now()) {
  if (!isObject(deployment)) return { ok: false, reason: 'no receipt provided' }
  if (deployment.verified !== true) return { ok: false, reason: 'receipt is not marked verified' }
  if (!isTimestamp(deployment.at)) return { ok: false, reason: 'receipt timestamp is invalid' }
  const at = Date.parse(deployment.at)
  if (at > now) return { ok: false, reason: 'receipt timestamp is in the future' }
  if (now - at > JOB_RECEIPT_MAX_AGE_MS) return { ok: false, reason: `receipt is older than ${JOB_RECEIPT_MAX_AGE_MS / (24 * 60 * 60 * 1000)} days` }
  if (!commit) return { ok: false, reason: 'candidate commit is missing, cannot match the receipt' }
  if (deployment.commit !== commit) return { ok: false, reason: 'receipt commit does not match the reported commit' }
  return { ok: true, reason: 'verified' }
}

/**
 * Normalize one validated mapping entry into a wire job report. A claimed
 * `tested`/`completed` stage without complete evidence is reported as the
 * strongest supported state with an explicit "unable to verify" summary;
 * deployment is only confirmed through a valid receipt. Returns
 * `{ ok: true, report, ...summary }` or `{ ok: false, error }`.
 */
export function normalizeJob(job, { now = Date.now() } = {}) {
  const notes = []
  const claimed = job.state
  let state = STATE_BY_CLAIM[claimed]
  if (claimed === 'tested' || claimed === 'completed') {
    const missing = []
    if (!job.commit) missing.push('candidate commit')
    if (!job.tests) missing.push('tests summary')
    if (!job.environment) missing.push('test environment')
    if (missing.length) {
      notes.push(`Unable to verify ${claimed} report: missing ${missing.join(', ')}.`)
      state = 'ACTIVE'
    }
  }
  let deploy = 'PENDING'
  let deploymentVerified = false
  const claim = job.deployment?.claimed
  if (claim === 'unavailable') deploy = 'UNAVAILABLE'
  else if (claim === 'deployed') {
    const receipt = verifyDeployReceipt(job.deployment, job.commit, now)
    if (receipt.ok) {
      deploy = 'DEPLOYED'
      deploymentVerified = true
      notes.push(`Deployment receipt verified for ${job.deployment.commit}.`)
    } else {
      notes.push(`Deployment not verified: ${receipt.reason}.`)
    }
  }
  const parts = [...(state !== STATE_BY_CLAIM[claimed] ? [notes[0]] : []), job.tests, job.environment ? `environment: ${job.environment}` : null].filter(Boolean)
  const report = { state, worktree: job.alias, deploy }
  if (job.model) report.model = job.model
  if (job.commit) report.commit = job.commit
  if (parts.length) report.tests = parts.join(' · ')
  if (job.remaining) report.remaining = job.remaining
  if (job.openQuestions !== undefined) report.openQuestions = job.openQuestions
  const parsed = parseJobMetadata(report)
  if (!parsed.ok) return { ok: false, error: parsed.error }
  return {
    ok: true, report: parsed.job, claimed, state, deploy, deploymentVerified,
    environment: job.environment ?? null, commit: job.commit ?? null,
    downgraded: state !== STATE_BY_CLAIM[claimed], notes
  }
}

/** Shape shared by the dry-run plan and the live report results. */
export function jobSummary(ticket, alias, claimed, normalized) {
  return {
    ticket, alias, claimed, state: normalized.state, downgraded: normalized.downgraded,
    deploy: normalized.deploy, environment: normalized.environment, commit: normalized.commit,
    deploymentVerified: normalized.deploymentVerified, report: normalized.report, notes: normalized.notes
  }
}

/**
 * Network-free dry run: parse and normalize the batch and show the reports
 * that would be sent. Idempotency and conflict checks need the live reports,
 * so they only run on an actual report run.
 */
export function planJobs(document, { now = Date.now() } = {}) {
  const parsed = parseSyncInput(document)
  if (!parsed.ok) return { ok: false, error: parsed.error, jobs: [] }
  const jobs = parsed.jobs.map(job => {
    const normalized = normalizeJob(job, { now })
    if (!normalized.ok) return { ticket: job.ticket, alias: job.alias, claimed: job.state, action: 'failed', notes: [normalized.error] }
    return { ...jobSummary(job.ticket, job.alias, job.state, normalized), action: 'planned' }
  })
  return { ok: !jobs.some(job => job.action === 'failed'), dryRun: true, jobs }
}

/**
 * Decide whether this batch may write the live report for one ticket.
 * The adapter only writes its own attributed reports: a live report from
 * another alias or without alias attribution is a conflict for a human or
 * scheduler to reconcile, and an identical live report is a no-op.
 */
export function resolveWrite(liveJob, alias, desired) {
  if (!liveJob) return { action: 'write', reason: 'No live report yet for this ticket.' }
  if (liveJob.worktree !== alias) {
    return liveJob.worktree
      ? { action: 'conflict', reason: `Live report belongs to another alias (${liveJob.worktree}). Reconcile before reporting.` }
      : { action: 'conflict', reason: 'Live report has no alias attribution. Reconcile before reporting.' }
  }
  const changed = REPORT_KEYS.some(key => field(liveJob, key) !== field(desired, key))
  return changed ? { action: 'write', reason: 'Own report changed.' } : { action: 'unchanged', reason: 'Live report already matches.' }
}

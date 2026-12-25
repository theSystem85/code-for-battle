/**
 * FEAT-3864dc2b77ce4d40af0c6ecce2860ff0 — validated live agent job metadata.
 * Shared by the Netlify TODO feedback function, the repository CLI and the
 * in-game TODO panel. Job data is opt-in, bounded and inert: it is rendered as
 * plain text, never executed, and never feeds approvals, canonical counters,
 * the implementation queue or QA. Only the canonical record remains the
 * source of completion and authorization.
 */

export const JOB_STATES = ['QUEUED', 'ACTIVE', 'CANDIDATE_TESTED', 'BLOCKED', 'COMPLETED']
export const JOB_DEPLOYS = ['PENDING', 'DEPLOYED', 'UNAVAILABLE']
export const JOB_MODEL_LIMIT = 120
export const JOB_TEXT_LIMIT = 400
export const JOB_WORKTREE_LIMIT = 64
export const JOB_QUESTIONS_LIMIT = 999
// Relative worktree/branch alias such as `agent/cfb-live-todo-jobs-1225`.
// Segments start alphanumeric and allow [A-Za-z0-9._-]; absolute paths,
// `..` segments, backslashes, spaces, URLs and emails can never match.
export const JOB_WORKTREE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*){0,3}$/
export const JOB_COMMIT_PATTERN = /^[0-9a-f]{4,40}$/

const JOB_KEYS = ['state', 'worktree', 'model', 'commit', 'tests', 'remaining', 'openQuestions', 'deploy']
// Report fields whose absence marks the report as partial in the UI.
export const JOB_REPORT_FIELDS = ['worktree', 'model', 'commit', 'tests', 'deploy']

const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
// Credential-like content, private URLs and emails must never be stored or shown.
const SECRET_PATTERN = /-----BEGIN |\b(?:gh[pousr]_|github_pat_|sk-|AKIA|xox[baprs]-)[A-Za-z0-9_-]{8,}|\bbearer\s+[A-Za-z0-9._~+/=-]{8,}|(?:api[_-]?key|access[_-]?token|secret|password|passwd|authorization|credential)\s*[:=]\s*\S|:\/\/|@/i
// Control characters other than tab and newline are rejected.
const hasControlCharacter = text => [...text].some(character => {
  const code = character.codePointAt(0)
  return (code < 32 && code !== 9 && code !== 10) || code === 127
})

export const JOB_STATE_LABELS = {
  QUEUED: 'Queued',
  ACTIVE: 'Active',
  CANDIDATE_TESTED: 'Candidate tested',
  BLOCKED: 'Blocked',
  COMPLETED: 'Completed (report)'
}
export const JOB_DEPLOY_LABELS = { PENDING: 'Pending', DEPLOYED: 'Deployed', UNAVAILABLE: 'Unavailable' }

export const jobStateLabel = state => JOB_STATE_LABELS[state] ?? 'Report'
export const jobDeployLabel = deploy => JOB_DEPLOY_LABELS[deploy] ?? 'Unknown'

function safeText(value, limit) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text || text.length > limit) return null
  // Reject obvious absolute/home/UNC paths anywhere in a text summary. Relative
  // public repository paths are allowed, but never paste a machine path or raw log.
  const privatePath = /(?:^|[\s'"`(=:])(?:~[\\/]|[A-Za-z]:[\\/]|[\\/](?:[A-Za-z0-9._-]+[\\/]|[A-Za-z0-9._-]+\b)|\\\\)/
  if (hasControlCharacter(text) || SECRET_PATTERN.test(text) || privatePath.test(text)) return null
  return text
}

/**
 * Validate one opt-in job report. Returns `{ ok: true, clear: true }` for
 * `null`, `{ ok: true, job }` with only validated known fields, or
 * `{ ok: false, error }`. The server adds the authoritative `spec` and `at`.
 */
export function parseJobMetadata(raw) {
  if (raw === null) return { ok: true, clear: true }
  if (!isObject(raw)) return { ok: false, error: 'Job metadata must be an object or null.' }
  const keys = Object.keys(raw)
  if (!keys.length) return { ok: false, error: 'Job metadata needs at least a state.' }
  if (!keys.every(key => JOB_KEYS.includes(key))) return { ok: false, error: 'Unknown job metadata field.' }
  if (!JOB_STATES.includes(raw.state)) return { ok: false, error: 'Unknown job state.' }
  const job = { state: raw.state }
  if (raw.worktree !== undefined) {
    if (typeof raw.worktree !== 'string' || raw.worktree.length > JOB_WORKTREE_LIMIT ||
        raw.worktree.includes('..') || !JOB_WORKTREE_PATTERN.test(raw.worktree)) {
      return { ok: false, error: 'Worktree must be a safe relative alias.' }
    }
    job.worktree = raw.worktree
  }
  if (raw.model !== undefined) {
    const model = safeText(raw.model, JOB_MODEL_LIMIT)
    if (!model) return { ok: false, error: 'Model must be bounded plain text.' }
    job.model = model
  }
  if (raw.commit !== undefined) {
    if (typeof raw.commit !== 'string' || !JOB_COMMIT_PATTERN.test(raw.commit)) {
      return { ok: false, error: 'Commit must be a short hexadecimal id.' }
    }
    job.commit = raw.commit
  }
  for (const field of ['tests', 'remaining']) {
    if (raw[field] === undefined) continue
    const text = safeText(raw[field], JOB_TEXT_LIMIT)
    if (!text) return { ok: false, error: `${field} must be bounded plain text.` }
    job[field] = text
  }
  if (raw.openQuestions !== undefined) {
    if (!Number.isSafeInteger(raw.openQuestions) || raw.openQuestions < 0 || raw.openQuestions > JOB_QUESTIONS_LIMIT) {
      return { ok: false, error: 'Open questions must be a bounded integer.' }
    }
    job.openQuestions = raw.openQuestions
  }
  if (raw.deploy !== undefined) {
    if (!JOB_DEPLOYS.includes(raw.deploy)) return { ok: false, error: 'Unknown deployment receipt.' }
    job.deploy = raw.deploy
  }
  return { ok: true, job }
}

/**
 * Pure display helper for the TODO panel. Never throws and never implies
 * approval or completion: `stale` marks a report written against an older
 * specification, `partial` marks missing report fields.
 */
export function describeJob(job, record) {
  if (!isObject(job)) return { kind: 'none' }
  const known = JOB_STATES.includes(job.state)
  const stale = typeof job.spec !== 'string' || job.spec !== record?.updatedAt
  const missing = JOB_REPORT_FIELDS.filter(field => job[field] === undefined || job[field] === null || job[field] === '')
  return {
    kind: 'job',
    known,
    state: known ? job.state : null,
    stateLabel: jobStateLabel(job.state),
    stale,
    partial: missing.length > 0,
    missing
  }
}

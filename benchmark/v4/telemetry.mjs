/* global process */
/**
 * Protocol 4 quality telemetry: numeric summary (quality.json), structured
 * event log (events.jsonl) and optional public issue events.
 *
 * Telemetry is diagnostics only. It never feeds the score, the judge or the
 * task feedback loop. Issue events are public-safe by construction: stable
 * spec IDs, fixed categories, succinct observed issue plus suggestion, hard
 * length bounds and redaction of credentials, personal data and raw prompt
 * text. Private chain-of-thought is excluded by the worker contract; the
 * redactor below is a best-effort guard, not a proof.
 */
import { openSync, closeSync, writeSync } from 'node:fs'

export const ISSUE_CATEGORIES = ['ambiguity', 'conflict', 'missing-detail', 'unavailable-dependency', 'tool', 'harness']
export const ISSUE_SPEC_ID = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*$/
export const MAX_ISSUES_PER_ANSWER = 8
export const ISSUE_FIELD_MIN = 8
export const ISSUE_FIELD_MAX = 300

const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{8,}/,
  /\bghp_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}/,
  /\bAKIA[0-9A-Z]{12,}/,
  /\bAIza[0-9A-Za-z_-]{20,}/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{8,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
  /\b\d{16,}\b/,
  /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|token)\s*[:=]\s*\S+/i
]

export function containsSecret(text) {
  return SECRET_PATTERNS.some(re => re.test(text))
}

function shingles(text, size = 32) {
  const out = new Set()
  for (let i = 0; i + size <= text.length; i++) out.add(text.slice(i, i + size))
  return out
}

/**
 * Validate the optional issues array of one answer.
 * Returns { structural, accepted, quarantined }:
 * - structural: true when the array itself violates the protocol; the whole
 *   issue metadata is quarantined without affecting the scored answer.
 * - accepted: public-safe events, recorded in events.jsonl only.
 * - quarantined: { reason } entries; content is dropped and never published.
 * inputTexts are the frozen prompt texts; verbatim overlap means the "issue"
 * quotes raw prompt material and is quarantined.
 */
export function validateIssues(issues, inputTexts = []) {
  const result = { structural: false, accepted: [], quarantined: [] }
  if (issues === undefined) return result
  if (!Array.isArray(issues) || issues.length > MAX_ISSUES_PER_ANSWER) {
    result.structural = true
    return result
  }
  const overlap = new Set()
  for (const text of inputTexts) for (const s of shingles(text)) overlap.add(s)
  for (const issue of issues) {
    if (issue === null || typeof issue !== 'object' || Array.isArray(issue)) {
      result.structural = true
      return result
    }
    const keys = Object.keys(issue)
    if (keys.length !== 4 || !['specId', 'category', 'issue', 'suggestion'].every(k => keys.includes(k))) {
      result.structural = true
      return result
    }
    if (typeof issue.specId !== 'string' || issue.specId.length > 40 || !ISSUE_SPEC_ID.test(issue.specId)
        || !ISSUE_CATEGORIES.includes(issue.category)
        || typeof issue.issue !== 'string' || issue.issue.length < ISSUE_FIELD_MIN || issue.issue.length > ISSUE_FIELD_MAX
        || typeof issue.suggestion !== 'string' || issue.suggestion.length < ISSUE_FIELD_MIN || issue.suggestion.length > ISSUE_FIELD_MAX) {
      result.quarantined.push({ reason: 'bounds' })
      continue
    }
    const combined = `${issue.issue}\n${issue.suggestion}`
    if (containsSecret(combined)) {
      result.quarantined.push({ reason: 'redaction' })
      continue
    }
    let quoted = false
    for (let i = 0; i + 32 <= combined.length; i++) {
      if (overlap.has(combined.slice(i, i + 32))) {
        quoted = true
        break
      }
    }
    if (quoted) {
      result.quarantined.push({ reason: 'prompt-overlap' })
      continue
    }
    result.accepted.push({ specId: issue.specId, category: issue.category, issue: issue.issue, suggestion: issue.suggestion })
  }
  return result
}

export function modeLabels(track, a) {
  return {
    assetWorkload: track === 'A' ? 'supplied-library' : 'generated-broker',
    suppliedAssets: track === 'A',
    mediaGenerator: track === 'A' ? 'absent' : 'broker',
    delegation: track === 'A' ? 'none' : 'bounded-same-model',
    feedback: track === 'A' ? 'none' : 'task-receipts-only',
    competitiveConditions: 'not-identical',
    budgetSeconds: a.seconds,
    safetyWallSeconds: track === 'A' ? a.seconds : null,
    finalizationReserveSeconds: track === 'A' ? 0 : a.finalizationReserveSeconds,
    attempt: 1,
    reruns: 'forbidden'
  }
}

const STATUSES = ['ok', 'timeout', 'invalid', 'overflow', 'identity-error', 'reserve', 'engine-error',
  'finalization-rejected', 'conflict', 'pack-error']

/** Build the separated numeric quality summary. Pure function of run state. */
export function buildQuality(state) {
  const { track, config, calls, files, media, jobs, materialized, startMono, endMono, deadlineMs,
    reserveMs, issues, stop } = state
  const byRole = { orchestrator: 0, delegate: 0, assets: 0 }
  const byStatus = {}
  for (const s of STATUSES) byStatus[s] = 0
  let modelMs = 0
  let assetMs = 0
  let integrationMs = 0
  let waitMs = 0
  let unknownElapsed = 0
  const intervals = []
  for (const c of calls) {
    byRole[c.role] = (byRole[c.role] || 0) + 1
    byStatus[c.status] = (byStatus[c.status] || 0) + 1
    if (typeof c.elapsed_ms === 'number') {
      if (c.role === 'assets') assetMs += c.elapsed_ms
      else modelMs += c.elapsed_ms
      if (c.phase === 'finalize') integrationMs += c.elapsed_ms
      const end = c.start_ms + c.elapsed_ms
      intervals.push([c.start_ms, end])
    } else {
      unknownElapsed++
    }
  }
  // Overlapping delegates consume wall time once; summed role durations remain worker time.
  let previousEnd = 0
  for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
    if (start > previousEnd) waitMs += start - previousEnd
    previousEnd = Math.max(previousEnd, end)
  }
  const turns = calls.filter(c => c.role !== 'assets')
  const tokenKeys = ['input', 'output', 'reasoning', 'cached_input', 'total']
  const reported = {}
  const missing = {}
  for (const k of tokenKeys) {
    reported[k] = turns.reduce((sum, c) => sum + (c.usage?.[k] ?? 0), 0)
    missing[k] = turns.filter(c => !(k in (c.usage || {}))).length
  }
  const kindsRequested = { image: 0, video: 0, sfx: 0, voice: 0 }
  const kindsMaterialized = { image: 0, video: 0, sfx: 0, voice: 0 }
  for (const j of jobs) kindsRequested[j.kind] = (kindsRequested[j.kind] || 0) + 1
  for (const m of materialized) kindsMaterialized[m.kind] = (kindsMaterialized[m.kind] || 0) + 1
  return {
    protocol: 4,
    track,
    fixture: config.fixture || null,
    mode: modeLabels(track, config),
    stop,
    calls: {
      total: calls.length,
      model: turns.length,
      broker: calls.length - turns.length,
      byRole,
      byStatus,
      retries: 0,
      retryNote: 'Protocol 4 forbids retries; the controller never re-issues a call.'
    },
    tokens: { reported, missing, note: 'reported counters are known; missing counters stay unknown and are never inferred' },
    timing: {
      wallMs: Math.round(endMono - startMono),
      deadlineMs,
      reserveMs,
      modelMs,
      assetMs,
      integrationMs,
      waitMs,
      unknownElapsedCalls: unknownElapsed,
      note: 'model/asset/integration are summed worker durations, not wall time; waitMs sums gaps in the union of call intervals. Actual engine-switch and queue durations remain unknown unless separately instrumented.'
    },
    coverage: {
      filesText: Object.keys(files).length,
      filesMedia: media.length,
      assetsRequested: jobs.length,
      assetsMaterialized: materialized.length,
      assetsRejected: jobs.length - materialized.length,
      kindsRequested,
      kindsMaterialized,
      delegateTasks: calls.filter(c => c.role === 'delegate').length,
      brokerBatches: calls.filter(c => c.role === 'assets').length,
      modelTurns: turns.length
    },
    issues: { accepted: issues.accepted, quarantined: issues.quarantined },
    toolFailures: {
      byStatus: Object.fromEntries(Object.entries(byStatus).filter(([, v]) => v > 0)),
      note: 'invalid/overflow/identity-error/timeout/engine-error/pack-error counts are the tool-failure categories'
    }
  }
}

/** Bounded JSONL event log. Events carry metadata only, never prompts or bytes. */
export class EventLog {
  constructor(dir) {
    this.path = `${dir}/events.jsonl`
    this.fd = openSync(this.path, 'w', 0o600)
    this.t0 = process.hrtime.bigint()
    this.count = 0
  }

  event(type, fields) {
    const tMs = Number((process.hrtime.bigint() - this.t0) / 1000000n)
    const line = JSON.stringify({ t_ms: tMs, type, ...fields })
    writeSync(this.fd, line + '\n')
    this.count++
  }

  close() {
    closeSync(this.fd)
  }
}

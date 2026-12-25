import { describe, expect, it } from 'vitest'
import {
  JOB_RECEIPT_MAX_AGE_MS, normalizeJob, parseSyncInput, planJobs, resolveWrite, SYNC_STATES
} from '../../src/todo/jobSync.js'

const ticket = `FEAT-${'3'.repeat(32)}`
const alias = 'agent/cfb-live-job-sync-1225'
const now = Date.parse('2026-12-25T12:00:00.000Z')
const validJob = { ticket, alias, state: 'active' }
const doc = jobs => ({ jobs })

describe('TODO job sync input', () => {
  it('[U11205] accepts a bounded batch and copies entries', () => {
    const parsed = parseSyncInput(doc([validJob]))
    expect(parsed.ok).toBe(true)
    expect(parsed.jobs).toEqual([validJob])
    expect(parsed.jobs[0]).not.toBe(validJob)
  })

  it('[U11206] rejects malformed batches, unknown fields and unsafe mappings', () => {
    expect(parseSyncInput({}).ok).toBe(false)
    expect(parseSyncInput(doc([])).error).toMatch(/non-empty/)
    expect(parseSyncInput(doc(Array.from({ length: 51 }, (_, index) => ({ ...validJob, ticket: `FEAT-${String(index).padStart(32, '0')}` })))).error).toMatch(/50 jobs/)
    expect(parseSyncInput(doc([{ ...validJob, owner: 'someone' }])).error).toMatch(/unknown field/)
    expect(parseSyncInput(doc([{ alias, state: 'active' }])).error).toMatch(/missing ticket/)
    expect(parseSyncInput(doc([{ ...validJob, ticket: 'FEAT-xyz' }])).error).toMatch(/canonical TODO ID/)
    expect(parseSyncInput(doc([validJob, { ...validJob }])).error).toMatch(/Duplicate ticket/)
    expect(parseSyncInput(doc([{ ...validJob, alias: '/Users/private/job' }])).error).toMatch(/safe relative worktree alias/)
    expect(parseSyncInput(doc([{ ...validJob, alias: 'agent/../secret' }])).error).toMatch(/safe relative worktree alias/)
    expect(parseSyncInput(doc([{ ...validJob, alias: 'https://example.com/job' }])).error).toMatch(/safe relative worktree alias/)
    expect(parseSyncInput(doc([{ ...validJob, state: 'running' }])).error).toMatch(/state must be one of/)
    expect(parseSyncInput(doc([{ ...validJob, tests: '   ' }])).error).toMatch(/non-empty text/)
    expect(parseSyncInput(doc([{ ...validJob, commit: 'not-hex' }])).error).toMatch(/hexadecimal/)
    expect(parseSyncInput(doc([{ ...validJob, openQuestions: 1000 }])).error).toMatch(/bounded integer/)
    expect(SYNC_STATES).toEqual(['queued', 'active', 'tested', 'blocked', 'completed'])
  })

  it('[U11207] rejects malformed deployment receipts', () => {
    expect(parseSyncInput(doc([{ ...validJob, deployment: 'deployed' }])).error).toMatch(/must be an object/)
    expect(parseSyncInput(doc([{ ...validJob, deployment: { claimed: 'shipped' } }])).error).toMatch(/deployment.claimed/)
    expect(parseSyncInput(doc([{ ...validJob, deployment: { claimed: 'deployed', verified: 'yes' } }])).error).toMatch(/verified must be boolean/)
    expect(parseSyncInput(doc([{ ...validJob, deployment: { claimed: 'deployed', at: 'yesterday' } }])).error).toMatch(/ISO timestamp/)
    expect(parseSyncInput(doc([{ ...validJob, deployment: { claimed: 'deployed', commit: 'zzz' } }])).error).toMatch(/hexadecimal/)
    expect(parseSyncInput(doc([{ ...validJob, deployment: { claimed: 'deployed', owner: 'x' } }])).error).toMatch(/unknown field/)
  })
})

describe('TODO job sync stage mapping', () => {
  it('[U11208] maps broker claims to report states and always attributes the alias', () => {
    const evidence = { commit: 'abc1234', tests: '12/12 passed', environment: 'mocked-api' }
    const expected = { queued: 'QUEUED', active: 'ACTIVE', tested: 'CANDIDATE_TESTED', blocked: 'BLOCKED', completed: 'COMPLETED' }
    for (const claim of SYNC_STATES) {
      const normalized = normalizeJob({ ...validJob, state: claim, ...evidence }, { now })
      expect(normalized.ok).toBe(true)
      expect(normalized.report.state).toBe(expected[claim])
      expect(normalized.report.worktree).toBe(alias)
      expect(normalized.report.deploy).toBe('PENDING')
      expect(normalized.downgraded).toBe(false)
    }
  })

  it('[U11209] carries bounded evidence fields into the report', () => {
    const normalized = normalizeJob({
      ...validJob, state: 'tested', model: 'qwen-local', commit: 'abc1234', environment: 'mocked-api',
      tests: '12/12 vitest passed', remaining: 'live receipt pending', openQuestions: 2
    }, { now })
    expect(normalized.report).toEqual({
      state: 'CANDIDATE_TESTED', worktree: alias, deploy: 'PENDING', model: 'qwen-local', commit: 'abc1234',
      tests: '12/12 vitest passed · environment: mocked-api', remaining: 'live receipt pending', openQuestions: 2
    })
    expect(normalized.environment).toBe('mocked-api')
    expect(normalized.deploymentVerified).toBe(false)
  })

  it('[U11210] downgrades tested and completed claims without evidence to unable-to-verify reports', () => {
    const tested = normalizeJob({ ...validJob, state: 'tested' }, { now })
    expect(tested.state).toBe('ACTIVE')
    expect(tested.downgraded).toBe(true)
    expect(tested.report.state).toBe('ACTIVE')
    expect(tested.report.tests).toBe('Unable to verify tested report: missing candidate commit, tests summary, test environment.')
    expect(tested.notes[0]).toMatch(/Unable to verify/)

    const completed = normalizeJob({ ...validJob, state: 'completed', commit: 'abc1234' }, { now })
    expect(completed.state).toBe('ACTIVE')
    expect(completed.report.tests).toMatch(/^Unable to verify completed report: missing tests summary, test environment\./)
    // The tests summary is still carried next to the verification note.
    const partial = normalizeJob({ ...validJob, state: 'completed', tests: '12/12 passed', environment: 'local' }, { now })
    expect(partial.report.tests).toBe('Unable to verify completed report: missing candidate commit. · 12/12 passed · environment: local')
    // queued, active and blocked are never gated.
    for (const state of ['queued', 'active', 'blocked']) {
      expect(normalizeJob({ ...validJob, state }, { now }).downgraded).toBe(false)
    }
  })
})

describe('TODO job sync deployment receipts', () => {
  const receipt = { claimed: 'deployed', verified: true, at: '2026-12-25T10:00:00.000Z', commit: 'abc1234' }
  const job = { ...validJob, state: 'completed', commit: 'abc1234', tests: '12/12 passed', environment: 'dev-preview' }

  it('[U11211] only confirms a deployment with a verified, fresh, matching receipt', () => {
    const verified = normalizeJob({ ...job, deployment: receipt }, { now })
    expect(verified.report.deploy).toBe('DEPLOYED')
    expect(verified.deploymentVerified).toBe(true)
    expect(verified.notes.join(' ')).toMatch(/receipt verified/)
    expect(now - Date.parse(receipt.at)).toBeLessThanOrEqual(JOB_RECEIPT_MAX_AGE_MS)

    const unverified = normalizeJob({ ...job, deployment: { ...receipt, verified: false } }, { now })
    expect(unverified.report.deploy).toBe('PENDING')
    expect(unverified.deploymentVerified).toBe(false)
    expect(unverified.notes.join(' ')).toMatch(/not marked verified/)

    const expired = normalizeJob({ ...job, deployment: { ...receipt, at: '2026-12-01T10:00:00.000Z' } }, { now })
    expect(expired.report.deploy).toBe('PENDING')
    expect(expired.notes.join(' ')).toMatch(/older than/)

    const future = normalizeJob({ ...job, deployment: { ...receipt, at: '2026-12-26T10:00:00.000Z' } }, { now })
    expect(future.report.deploy).toBe('PENDING')
    expect(future.notes.join(' ')).toMatch(/future/)

    const mismatch = normalizeJob({ ...job, deployment: { ...receipt, commit: 'dead999' } }, { now })
    expect(mismatch.report.deploy).toBe('PENDING')
    expect(mismatch.notes.join(' ')).toMatch(/does not match/)

    const noCandidate = normalizeJob({ ...job, commit: undefined, deployment: receipt }, { now })
    expect(noCandidate.report.deploy).toBe('PENDING')
    expect(noCandidate.notes.join(' ')).toMatch(/cannot match/)

    // An unverifiable deployment never downgrades otherwise-verified completion evidence,
    // and never produces DEPLOYED without an explicit verified receipt.
    expect(noCandidate.report.state).toBe('ACTIVE')
    expect(normalizeJob({ ...job, deployment: { claimed: 'pending' } }, { now }).report.deploy).toBe('PENDING')
    expect(normalizeJob({ ...job, deployment: { claimed: 'unavailable' } }, { now }).report.deploy).toBe('UNAVAILABLE')
  })
})

describe('TODO job sync write resolution', () => {
  const live = job => ({ ...job, spec: '2026-12-25T11:00:00.000Z', at: '2026-12-25T11:30:00.000Z' })
  const desired = { state: 'ACTIVE', worktree: alias, deploy: 'PENDING' }

  it('[U11212] writes first reports and own changed reports, skips identical ones', () => {
    expect(resolveWrite(null, alias, desired)).toEqual({ action: 'write', reason: expect.stringContaining('No live report') })
    expect(resolveWrite(live(desired), alias, desired)).toEqual({ action: 'unchanged', reason: expect.any(String) })
    expect(resolveWrite(live({ ...desired, state: 'QUEUED' }), alias, desired).action).toBe('write')
  })

  it('[U11213] refuses to override other aliases or unattributed reports', () => {
    expect(resolveWrite(live({ ...desired, worktree: 'agent/other-job' }), alias, desired)).toEqual({
      action: 'conflict', reason: expect.stringContaining('another alias')
    })
    expect(resolveWrite(live({ ...desired, worktree: undefined }), alias, desired)).toEqual({
      action: 'conflict', reason: expect.stringContaining('no alias attribution')
    })
  })
})

describe('TODO job sync dry run', () => {
  it('[U11214] plans reports without network access and flags failures', () => {
    const planned = planJobs(doc([{ ...validJob, state: 'tested', commit: 'abc1234', tests: '12/12 passed', environment: 'mocked-api' }]), { now })
    expect(planned.dryRun).toBe(true)
    expect(planned.ok).toBe(true)
    expect(planned.jobs[0].action).toBe('planned')
    expect(planned.jobs[0].report.state).toBe('CANDIDATE_TESTED')
    const invalid = planJobs(doc([{ ...validJob, alias: '/abs/path' }]), { now })
    expect(invalid.ok).toBe(false)
    const badJob = planJobs(doc([{ ...validJob, state: 'tested', tests: 'x'.repeat(500) }]), { now })
    expect(badJob.jobs[0].action).toBe('failed')
  })
})

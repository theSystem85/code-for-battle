import { afterEach, describe, expect, it, vi } from 'vitest'
import todoState, { createTodoStateHandler } from '../../netlify/functions/todo-state.mjs'
import { implementationQueue } from '../../scripts/todo.mjs'
import { describeJob, JOB_DEPLOYS, JOB_STATES, parseJobMetadata } from '../../src/todo/jobMetadata.js'
import { approvedForImplementation, canApprove } from '../../src/todo/requirements.js'

const spec = '2026-12-05T00:00:00.000Z'
const id = `IMP-${'a'.repeat(32)}`
const target = {
  id, index: 1, title: 'Track live agent jobs', description: 'Report agent jobs in the shared TODO.',
  type: 'improvement', subsystem: 'UI', status: 'NEEDS_CLARIFICATION', verificationStatus: 'NOT_TESTED',
  priority: 'high', complexity: 'S', acceptanceCriteria: ['Jobs render in the TODO panel.'],
  questions: ['Which viewport should the job chips prioritize?'],
  questionInputs: [{ id: 'viewport', type: 'choice', prompt: 'Which viewport should the job chips prioritize?', options: ['Mobile first', 'Desktop first'] }],
  references: [], dependencies: [], implementationRefs: [],
  createdAt: spec, updatedAt: spec
}
const cancelled = { ...target, id: `IMP-${'c'.repeat(32)}`, status: 'CANCELLED' }
const implemented = { ...target, id: `IMP-${'d'.repeat(32)}`, status: 'IMPLEMENTED', revision: 1, verificationStatus: 'NOT_TESTED' }

const fullJob = {
  state: 'ACTIVE', worktree: 'agent/cfb-live-todo-jobs-1225', model: 'Qwen4 35B-A3B (Splash)',
  commit: 'f0cc367ee12a2bba716f38ac5c88a19924d2138f', tests: 'Unit and handler suites passed.',
  remaining: 'Waiting for desktop and mobile review.', openQuestions: 2, deploy: 'PENDING'
}

function request(update, token = 'write-token') {
  return new Request('https://example.com/api/todo-state', {
    method: update ? 'POST' : 'GET',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: update ? JSON.stringify(update) : undefined
  })
}

function setup() {
  const values = new Map()
  const store = {
    get: vi.fn(key => values.get(key) ?? null),
    list: () => Object.fromEntries([...values].map(([key, raw]) => [key, JSON.parse(raw)])),
    write: vi.fn((key, previous, next) => {
      if ((values.get(key) ?? null) !== previous) return false
      values.set(key, next)
      return true
    })
  }
  const handler = createTodoStateHandler({
    writeToken: 'write-token',
    readToken: 'read-token',
    store,
    loadRecords: async() => [target, cancelled, implemented]
  })
  const post = (fields = {}, token) => handler(request({ action: 'job', id, version: 0, spec, ...fields }, token))
  return { handler, post, store }
}

describe('live agent job metadata', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('[U11103] validates the opt-in job schema before storing anything', () => {
    expect(parseJobMetadata(null)).toEqual({ ok: true, clear: true })
    expect(parseJobMetadata({ state: 'ACTIVE' })).toEqual({ ok: true, job: { state: 'ACTIVE' } })
    expect(parseJobMetadata({})).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'DONE' })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 7 })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'ACTIVE', owner: 'patrick' })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'ACTIVE', deploy: 'SHIPPED' })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'ACTIVE', commit: 'not-a-sha' })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'ACTIVE', commit: 'g'.repeat(40) })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'ACTIVE', openQuestions: -1 })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'ACTIVE', openQuestions: 1.5 })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'ACTIVE', openQuestions: 1000 })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'ACTIVE', openQuestions: '2' })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'ACTIVE', model: 'x'.repeat(121) })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata({ state: 'ACTIVE', tests: 'y'.repeat(401) })).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata([])).toEqual({ ok: false, error: expect.any(String) })
    expect(parseJobMetadata('ACTIVE')).toEqual({ ok: false, error: expect.any(String) })
  })

  it('[U11104] rejects machine paths, emails, credentials, URLs and control data', () => {
    const hostile = [
      { worktree: '/Users/patrickbeyer/ai-projects/worktrees/cfb-live-todo-jobs-1225' },
      { worktree: '../../etc/passwd' },
      { worktree: 'C:\\work\\private' },
      { worktree: 'agent/job name' },
      { worktree: 'patrick@machine' },
      { worktree: 'agent/-leading-dash' },
      { model: 'ghp_16C7e42F292c6912E7710c83834996112B91e3a' },
      { model: 'Bearer abcdefghijklmnop' },
      { model: 'api_key=supersecretvalue' },
      { tests: 'see https://internal.example.invalid/logs for details' },
      { remaining: 'contact patrick@example.invalid for the log file' },
      { remaining: 'Local path /Users/example/private' },
      { tests: 'Log at ~/private/path' },
      { remaining: 'Open C:\\private\\path' },
      { remaining: 'step\u0000one' },
      { remaining: 'step\u007Fone' }
    ]
    for (const fields of hostile) {
      expect(parseJobMetadata({ state: 'ACTIVE', ...fields })).toEqual({ ok: false, error: expect.any(String) })
    }
    expect(parseJobMetadata({ state: 'ACTIVE', ...fullJob })).toEqual({ ok: true, job: fullJob })
    expect(parseJobMetadata({ state: 'BLOCKED', remaining: 'Line one\nLine two' })).toEqual({
      ok: true, job: { state: 'BLOCKED', remaining: 'Line one\nLine two' }
    })
  })

  it('[U11105] keeps job access behind the existing write authorization and safe reads', async() => {
    const { handler, post, store } = setup()
    expect((await post({}, null)).status).toBe(401)
    expect((await post({}, 'read-token')).status).toBe(401)
    expect(store.write).not.toHaveBeenCalled()
    const stored = await post({ job: fullJob })
    expect(stored.status).toBe(200)
    const read = await handler(request(null, 'read-token'))
    expect(read.status).toBe(200)
    const { records, canWrite } = await read.json()
    expect(canWrite).toBe(false)
    expect(records[id].job).toMatchObject({ state: 'ACTIVE', worktree: fullJob.worktree, model: fullJob.model })
    expect(records[id].job.spec).toBe(spec)
    expect(typeof records[id].job.at).toBe('string')
    expect(records[id].requirements).toBeUndefined()
    // An implemented record can receive a deployment receipt, a cancelled one cannot.
    const receipt = await handler(request({ action: 'job', id: implemented.id, version: 0,
      spec: implemented.updatedAt, job: { state: 'COMPLETED', deploy: 'DEPLOYED' } }))
    expect(receipt.status).toBe(200)
    expect((await handler(request({ action: 'job', id: cancelled.id, version: 0,
      spec: cancelled.updatedAt, job: { state: 'ACTIVE' } }))).status).toBe(422)
    expect((await handler(request({ action: 'job', id: `IMP-${'e'.repeat(32)}`, version: 0, spec, job: { state: 'ACTIVE' } }))).status).toBe(404)
  })

  it('[U11106] rejects stale specs and versions and resolves conflicts through CAS', async() => {
    const { post } = setup()
    expect((await post({ job: fullJob, spec: '2026-12-05T01:00:00.000Z' })).status).toBe(422)
    expect((await post({ job: fullJob, version: 3 })).status).toBe(409)
    const [first, second] = await Promise.all([post({ job: fullJob }), post({ job: fullJob })])
    expect([first.status, second.status].sort()).toEqual([200, 409])
    const winner = first.status === 200 ? first : second
    const stored = (await winner.json()).feedback
    expect(stored.version).toBe(1)
    // The version chain continues across actions and clears the job slot.
    const cleared = await post({ version: 1, job: null })
    expect(cleared.status).toBe(200)
    expect((await cleared.json()).feedback.job).toBeUndefined()
    expect((await post({ version: 2, job: null })).status).toBe(200)
  })

  it('[U11107] never lets job data approve, queue or complete a canonical TODO', async() => {
    const { handler, post } = setup()
    const records = [target, cancelled, implemented]
    const implementedIds = new Set([implemented.id])
    expect(implementationQueue(records, {})).toEqual([])
    const reported = await post({ job: { ...fullJob, state: 'COMPLETED', deploy: 'DEPLOYED' } })
    expect(reported.status).toBe(200)
    const feedback = (await reported.json()).feedback
    expect(feedback.requirements).toBeUndefined()
    expect(feedback.qa).toBeUndefined()
    expect(approvedForImplementation(target, feedback, implementedIds)).toBe(false)
    expect(canApprove(target, feedback, implementedIds)).toBe(false) // unanswered question, not the job
    expect(implementationQueue(records, { [id]: feedback })).toEqual([])
    // Player answers and approval still work independently on the same version chain.
    const answer = await handler(request({ action: 'answer', id, version: 1, spec, question: 'viewport', value: 'Mobile first' }))
    expect(answer.status).toBe(200)
    const approve = await handler(request({ action: 'approve', id, version: 2, spec }))
    expect(approve.status).toBe(200)
    const approved = (await approve.json()).feedback
    expect(approvedForImplementation(target, approved, implementedIds)).toBe(true)
    expect(implementationQueue(records, { [id]: approved })).toHaveLength(1)
  })

  it('[U11108] describes stale, partial and missing reports without implying approval', () => {
    const record = { id, updatedAt: spec }
    expect(describeJob(undefined, record)).toEqual({ kind: 'none' })
    expect(describeJob(null, record).kind).toBe('none')
    const fresh = describeJob({ state: 'ACTIVE', spec, worktree: 'agent/x', model: 'M', commit: 'abc1', tests: 'ok', deploy: 'PENDING' }, record)
    expect(fresh).toMatchObject({ kind: 'job', state: 'ACTIVE', stale: false, partial: false })
    const stale = describeJob({ state: 'ACTIVE', spec: '2026-12-04T00:00:00.000Z' }, record)
    expect(stale).toMatchObject({ kind: 'job', stale: true, partial: true })
    expect(stale.missing).toEqual(['worktree', 'model', 'commit', 'tests', 'deploy'])
    const missingSpec = describeJob({ state: 'ACTIVE' }, record)
    expect(missingSpec.stale).toBe(true)
    const unknown = describeJob({ state: 'SOMETHING_NEW', spec }, record)
    expect(unknown).toMatchObject({ kind: 'job', known: false, state: null })
    expect(JOB_STATES).toContain('QUEUED')
    expect(JOB_DEPLOYS).toContain('UNAVAILABLE')
  })

  it('[U11109] confines job storage to the isolated dev Redis key', async() => {
    vi.stubEnv('TODO_ACCESS_TOKEN', 'write-token')
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example.invalid')
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'server-token')
    const fetch = vi.fn(async() => Response.json([{ result: [] }]))
    vi.stubGlobal('fetch', fetch)
    const jobPost = request({ action: 'job', id, version: 0, spec, job: { state: 'ACTIVE' } })
    vi.stubEnv('REDIS_KEY_PREFIX', '')
    expect((await todoState(jobPost)).status).toBe(404)
    expect(fetch).not.toHaveBeenCalled()
    vi.stubEnv('REDIS_KEY_PREFIX', 'dev:')
    expect((await todoState(request())).status).toBe(200)
    expect(fetch).toHaveBeenCalledWith('https://redis.example.invalid/pipeline', expect.objectContaining({
      body: JSON.stringify([['HGETALL', 'dev:todo-feedback:v1']])
    }))
  })
})

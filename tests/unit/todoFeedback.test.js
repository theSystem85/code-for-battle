import { afterEach, describe, expect, it, vi } from 'vitest'
import todoState, { createTodoStateHandler } from '../../netlify/functions/todo-state.mjs'
import { implementationQueue, makeRecord } from '../../scripts/todo.mjs'

const spec = '2026-12-05T00:00:00.000Z'
const id = `IMP-${'a'.repeat(32)}`
const target = makeRecord({
  index: 1,
  title: 'Tune portrait sidebar',
  description: 'Move the indicators into the safe area.',
  type: 'improvement',
  subsystem: 'UI',
  complexity: 'S',
  acceptanceCriteria: ['Show readable indicators in portrait.'],
  questions: [
    { id: 'position', type: 'choice', prompt: 'Which edge?', options: ['Left', 'Right'] },
    { id: 'width', type: 'number', prompt: 'How wide?', min: 20, max: 100 }
  ]
}, id, spec)

const testable = {
  ...target,
  id: `IMP-${'b'.repeat(32)}`,
  status: 'IMPLEMENTED',
  revision: 2,
  questions: [],
  questionInputs: []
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
    loadRecords: async() => [target, testable]
  })
  const post = (action, fields = {}, token) => handler(request({ action, id, spec, version: 0, ...fields }, token))
  return { handler, post, store }
}

describe('TODO feedback API and implementation queue', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('[U07486] allows authorized reads and rejects unauthenticated or read-token writes before reaching Redis', async() => {
    const { handler, post, store } = setup()
    expect((await handler(request(null, null))).status).toBe(401)
    expect(await (await handler(request(null, 'read-token'))).json()).toEqual({ records: {}, canWrite: false })
    expect((await post('approve', {}, 'read-token')).status).toBe(401)
    expect(store.get).not.toHaveBeenCalled()
  })

  it('[U07487] validates typed answers and only queues the current explicitly approved specification', async() => {
    const { post, store } = setup()
    expect((await post('approve')).status).toBe(422)
    expect((await post('answer', { question: 'position', value: 'Top' })).status).toBe(422)
    expect((await post('answer', { question: 'width', value: '25' })).status).toBe(422)
    expect((await post('answer', { question: 'position', value: 'Right' })).status).toBe(200)
    expect((await post('answer', { version: 0, question: 'width', value: 25 })).status).toBe(409)
    expect((await post('answer', { version: 1, question: 'width', value: 25 })).status).toBe(200)
    expect(implementationQueue([target], store.list())).toEqual([])
    expect((await post('approve', { version: 2 })).status).toBe(200)
    expect(implementationQueue([target], store.list())[0].requirementAnswers).toEqual([
      { question: 'Which edge?', answer: 'Right' }, { question: 'How wide?', answer: 25 }
    ])
    const revised = { ...target, updatedAt: '2026-12-05T01:00:00.000Z' }
    expect(implementationQueue([revised], store.list())).toEqual([])
    expect(implementationQueue([{ ...target, dependencies: [testable.id] }], store.list())).toEqual([])
    expect((await post('answer', { version: 3, question: 'width', value: 40 })).status).toBe(200)
    expect(implementationQueue([target], store.list())).toEqual([])
  })

  it('[U07488] rejects concurrent overwrites and requires a report against the current implementation revision', async() => {
    const { post, store } = setup()
    const answers = await Promise.all([
      post('answer', { question: 'position', value: 'Left' }),
      post('answer', { question: 'position', value: 'Right' })
    ])
    expect(answers.map(result => result.status).sort()).toEqual([200, 409])
    const failure = { id: testable.id, revision: 2, status: 'FAILED', notes: 'Rotate twice to reproduce.' }
    expect((await post('qa', { ...failure, revision: 1 })).status).toBe(422)
    expect((await post('qa', { ...failure, notes: ' ' })).status).toBe(422)
    expect((await post('qa', failure)).status).toBe(200)
    expect(store.list()[testable.id].qa).toMatchObject({ revision: 2, status: 'FAILED', notes: failure.notes })
    expect((await post('qa', { ...failure, version: 1, status: 'PASSED', notes: '' })).status).toBe(200)
    expect(store.list()[testable.id].qa.status).toBe('PASSED')

  })

  it('[U07489] only uses the isolated dev Redis key', async() => {
    vi.stubEnv('TODO_ACCESS_TOKEN', 'write-token')
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example.invalid')
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'server-token')
    const fetch = vi.fn(async() => Response.json([{ result: [] }]))
    vi.stubGlobal('fetch', fetch)
    vi.stubEnv('REDIS_KEY_PREFIX', '')
    expect((await todoState(request())).status).toBe(404)
    expect(fetch).not.toHaveBeenCalled()
    vi.stubEnv('REDIS_KEY_PREFIX', 'dev:')
    expect((await todoState(request())).status).toBe(200)
    expect(fetch).toHaveBeenCalledWith('https://redis.example.invalid/pipeline', expect.objectContaining({
      body: JSON.stringify([['HGETALL', 'dev:todo-feedback:v1']])
    }))
  })
})

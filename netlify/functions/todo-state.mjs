import { createHash, timingSafeEqual } from 'node:crypto'
import { readRuntimeRedisEnv, upstashPipeline } from '../../src/network/multiplayerStats.js'
import { readStorageKeyPrefix } from '../../src/network/storageKeyPrefix.js'
import { loadTodos } from '../../src/todo/publication.js'
import { ID_PATTERN } from '../../src/todo/schema.js'
import { parseJobMetadata } from '../../src/todo/jobMetadata.js'
import { canApprove, isStructuredQuestion, QA_NOTE_LIMIT, requirementAnswers, todoQuestions, validAnswer } from '../../src/todo/requirements.js'

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const digest = value => createHash('sha256').update(value).digest()
const authorized = (token, secret) => Boolean(secret && token && timingSafeEqual(digest(token), digest(secret)))
const replaceIfCurrent = `
local previous = redis.call('HGET', KEYS[1], ARGV[1]) or ''
if previous ~= ARGV[2] then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
return 1
`

function redisStore(redis, prefix) {
  const key = `${prefix}todo-feedback:v1`
  async function command(name, ...args) {
    const [result] = await upstashPipeline((url, options) => fetch(url, {
      ...options, signal: AbortSignal.timeout(8000)
    }), redis, [[name, ...args]])
    return result
  }
  return {
    async list() {
      const pairs = await command('HGETALL', key)
      const records = {}
      for (let i = 0; i < pairs.length; i += 2) records[pairs[i]] = JSON.parse(pairs[i + 1])
      return records
    },
    get: id => command('HGET', key, id),
    async write(id, previous, next) {
      return (await command('EVAL', replaceIfCurrent, 1, key, id, previous ?? '', next)) === 1
    }
  }
}

let backlog
let cacheUntil = 0
let loading
async function recordsFromDev() {
  if (Date.now() < cacheUntil) return backlog.records
  loading ??= loadTodos(backlog, { local: false }).then(next => {
    backlog = next
    cacheUntil = Date.now() + 5000
    return next.records
  }).finally(() => { loading = null })
  return loading
}

function nextFeedback(record, current, input, implemented) {
  const { action } = input
  // FEAT-3864dc2b77ce4d40af0c6ecce2860ff0 — opt-in live agent job reports.
  // Validated metadata only; requirements/approvals and QA stay untouched so
  // job data can never grant approval or imply canonical completion.
  if (action === 'job') {
    if (record.status === 'CANCELLED') return null
    if (input.spec !== record.updatedAt) return null
    const parsed = parseJobMetadata(input.job)
    if (!parsed.ok) return null
    if (parsed.clear) {
      if (current.job === undefined) return { ...current }
      const removed = { ...current }
      delete removed.job
      return removed
    }
    return { ...current, job: { ...parsed.job, spec: record.updatedAt, at: new Date().toISOString() } }
  }
  if (['answer', 'approve', 'withdraw'].includes(action)) {
    if (!['NEEDS_CLARIFICATION', 'READY', 'PARTIALLY_IMPLEMENTED', 'BLOCKED', 'IN_PROGRESS'].includes(record.status)) return null
    if (input.spec !== record.updatedAt) return null
    const requirements = { spec: record.updatedAt, answers: requirementAnswers(record, current), approved: false }
    if (action === 'answer') {
      const question = todoQuestions(record).find(item => isStructuredQuestion(item) && item.id === input.question)
      if (!question || !validAnswer(question, input.value)) return null
      const value = question.type === 'text' ? input.value.trim() : input.value
      if (requirements.answers[question.id] === value) return { ...current }
      requirements.answers = { ...requirements.answers, [question.id]: value }
    }
    if (action === 'approve') {
      if (!canApprove(record, { requirements }, implemented)) return null
      requirements.approved = true
    }
    return { ...current, requirements }
  }
  if (action !== 'qa' || record.status !== 'IMPLEMENTED' || record.verificationStatus === 'NOT_APPLICABLE' ||
      input.revision !== record.revision || !['PASSED', 'FAILED'].includes(input.status) ||
      typeof input.notes !== 'string' || input.notes.length > QA_NOTE_LIMIT ||
      (input.status === 'FAILED' && !input.notes.trim())) return null
  return {
    ...current,
    qa: { revision: record.revision, status: input.status, notes: input.notes.trim(), at: new Date().toISOString() }
  }
}

export function createTodoStateHandler({ writeToken, readToken, store, loadRecords }) {
  return async request => {
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    const canWrite = authorized(token, writeToken)
    if (!canWrite && !(request.method === 'GET' && authorized(token, readToken))) {
      return json({ error: 'A valid TODO access token is required.' }, 401)
    }
    if (!store) return json({ error: 'TODO storage is unavailable.' }, 503)
    try {
      if (request.method === 'GET') return json({ records: await store.list(), canWrite })
      if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)
      const raw = await request.text()
      if (raw.length > 12000) return json({ error: 'Request is too large.' }, 413)
      let input
      try {
        input = JSON.parse(raw)
      } catch {
        return json({ error: 'Invalid TODO update.' }, 400)
      }
      if (!input || typeof input.id !== 'string' || !ID_PATTERN.test(input.id) ||
        !Number.isSafeInteger(input.version) || input.version < 0) return json({ error: 'Invalid TODO update.' }, 400)
      const records = await loadRecords()
      const record = records.find(item => item.id === input.id)
      if (!record) return json({ error: 'TODO not found.' }, 404)
      const stored = await store.get(input.id)
      const current = stored ? JSON.parse(stored) : { version: 0 }
      if (input.version !== current.version) {
        return json({ error: 'This TODO was updated elsewhere. Refresh and retry.' }, 409)
      }
      const next = nextFeedback(record, current, input, new Set(records.filter(item => item.status === 'IMPLEMENTED').map(item => item.id)))
      if (!next) return json({ error: 'This update is invalid or no longer matches the current TODO. Refresh and check its requirements.' }, 422)
      next.version = current.version + 1
      if (!await store.write(input.id, stored, JSON.stringify(next))) {
        return json({ error: 'This TODO was updated elsewhere. Refresh and retry.' }, 409)
      }
      return json({ feedback: next })
    } catch {
      return json({ error: 'TODO storage or repository data is temporarily unavailable.' }, 503)
    }
  }
}

export default async function todoState(request) {
  const env = process.env
  const prefix = readStorageKeyPrefix(env)
  // The todo UI and its queue belong to the isolated dev deploy.
  if (prefix !== 'dev:') {
    return json({ error: 'TODO feedback is available on the dev deploy.' }, 404)
  }
  const redis = readRuntimeRedisEnv()
  return createTodoStateHandler({
    writeToken: env['TODO_ACCESS_TOKEN'],
    readToken: env['TODO_READ_TOKEN'],
    store: redis && redisStore(redis, prefix),
    loadRecords: recordsFromDev
  })(request)
}

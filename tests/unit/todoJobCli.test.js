import { afterEach, describe, expect, it, vi } from 'vitest'
import { jobUpdate, listJobs, reportJob } from '../../scripts/todo.mjs'

const spec = '2026-12-20T10:00:00.000Z'
const id = `FEAT-${'3'.repeat(32)}`
const record = { id, index: 1413, title: 'Track live agent jobs', status: 'IN_PROGRESS', updatedAt: spec }

function jsonResponse(body, status = 200) {
  return { ok: status < 400, status, json: async() => body }
}

describe('TODO job CLI', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('[U11100] parses job flags, refuses mixed clears and converts counts', () => {
    expect(jobUpdate([id, '--state', 'ACTIVE', '--worktree', 'agent/x', '--open-questions', '3', '--deploy', 'PENDING'])).toEqual({
      id,
      job: { state: 'ACTIVE', worktree: 'agent/x', openQuestions: 3, deploy: 'PENDING' }
    })
    expect(jobUpdate([id, '--clear'])).toEqual({ id, job: null })
    expect(() => jobUpdate([id, '--clear', '--state', 'ACTIVE'])).toThrow(/--clear/)
    expect(() => jobUpdate([id, '--owner', 'x'])).toThrow(/Unknown job flag/)
    expect(() => jobUpdate([id, '--state'])).toThrow(/Missing value/)
    expect(jobUpdate([id]).job).toEqual({})
  })

  it('[U11101] reports jobs with local validation, write tokens and one CAS retry', async() => {
    const loadRecord = vi.fn(() => record)
    const post = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'This TODO was updated elsewhere. Refresh and retry.' }, 409))
      .mockResolvedValueOnce(jsonResponse({ feedback: { version: 2, job: { state: 'ACTIVE', spec } } }))
    const fetch = vi.fn(async(url, init) => {
      if (init?.method === 'POST') return post(url, init)
      return jsonResponse({ records: post.mock.calls.length ? { [id]: { version: 1 } } : {}, canWrite: true })
    })
    vi.stubGlobal('fetch', fetch)
    vi.stubEnv('TODO_READ_TOKEN', 'read-token')
    vi.stubEnv('TODO_ACCESS_TOKEN', 'write-token')

    await expect(reportJob(id, { state: 'ACTIVE' }, { loadRecord })).resolves.toEqual({ state: 'ACTIVE', spec })
    const writes = fetch.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(writes).toHaveLength(2)
    expect(JSON.parse(writes[1][1].body)).toEqual({
      action: 'job', id, version: 1, spec, job: { state: 'ACTIVE' }
    })
    expect(writes[1][1].headers.Authorization).toBe('Bearer write-token')

    // Invalid jobs fail locally before any network access.
    fetch.mockClear()
    await expect(reportJob(id, { state: 'ACTIVE', worktree: '/Users/private/job' }, { loadRecord })).rejects.toThrow(/safe relative alias/)
    expect(fetch).not.toHaveBeenCalled()
    // Missing tokens fail before any network access.
    await expect(reportJob(id, { state: 'ACTIVE' }, { env: {}, loadRecord })).rejects.toThrow(/TODO_READ_TOKEN/)
    await expect(reportJob(id, { state: 'ACTIVE' }, { env: { TODO_READ_TOKEN: 'read-token' }, loadRecord })).rejects.toThrow(/TODO_ACCESS_TOKEN/)
    // Unknown ids never reach the network.
    await expect(reportJob(`FEAT-${'9'.repeat(32)}`, { state: 'ACTIVE' }, { loadRecord: () => null })).rejects.toThrow(/Unknown TODO/)
  })

  it('[U11112] does not overwrite a new competing job report on a CAS conflict', async() => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ records: {} }))
      .mockResolvedValueOnce(jsonResponse({}, 409))
      .mockResolvedValueOnce(jsonResponse({ records: { [id]: { version: 1, job: { state: 'ACTIVE', spec } } } }))
    vi.stubGlobal('fetch', fetch)
    await expect(reportJob(id, { state: 'BLOCKED' }, {
      env: { TODO_ACCESS_TOKEN: 'write-token' }, loadRecord: () => record
    })).rejects.toThrow(/Another job report changed/)
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
  })

  it('[U11102] lists current job reports with staleness against the canonical records', async() => {
    vi.stubGlobal('fetch', vi.fn(async() => jsonResponse({
      records: {
        [id]: { version: 1, job: { state: 'ACTIVE', spec, at: '2026-12-25T12:00:00.000Z' } },
        [`IMP-${'a'.repeat(32)}`]: { version: 1, job: { state: 'BLOCKED', spec: '2026-12-01T00:00:00.000Z', at: '2026-12-21T09:00:00.000Z' } },
        [`IMP-${'b'.repeat(32)}`]: { version: 1 }
      },
      canWrite: false
    })))
    vi.stubEnv('TODO_READ_TOKEN', 'read-token')
    const jobs = await listJobs({
      records: [record, { ...record, id: `IMP-${'a'.repeat(32)}`, status: 'BLOCKED', updatedAt: '2026-12-24T10:00:00.000Z' }]
    })
    expect(jobs).toEqual([
      { id, index: 1413, title: 'Track live agent jobs', status: 'IN_PROGRESS', state: 'ACTIVE',
        worktree: null, model: null, deploy: null, openQuestions: null, stale: false, at: '2026-12-25T12:00:00.000Z' },
      { id: `IMP-${'a'.repeat(32)}`, index: 1413, title: 'Track live agent jobs', status: 'BLOCKED',
        state: 'BLOCKED', worktree: null, model: null, deploy: null, openQuestions: null, stale: true, at: '2026-12-21T09:00:00.000Z' }
    ])
  })
})

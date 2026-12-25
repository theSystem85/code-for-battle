import { afterEach, describe, expect, it, vi } from 'vitest'
import { run } from '../../scripts/todoJobSync.mjs'

// The canonical ticket of this feature exists in TODO/records/0.jsonl; the
// CLI tests use it read-only against a mocked feedback endpoint. Synthetic
// token values below are placeholders, never real credentials.
const ticket = 'FEAT-3864dc2b77ce4d40af0c6ecce2860ff0'
const alias = 'agent/cfb-live-job-sync-1225'
const env = { TODO_READ_TOKEN: 'read-token', TODO_ACCESS_TOKEN: 'write-token' }
const input = JSON.stringify({
  jobs: [{ ticket, alias, state: 'tested', commit: 'abc1234', tests: '12/12 vitest passed', environment: 'mocked-api' }]
})
const desiredReport = {
  state: 'CANDIDATE_TESTED', worktree: alias, deploy: 'PENDING', commit: 'abc1234',
  tests: '12/12 vitest passed · environment: mocked-api'
}

function jsonResponse(body, status = 200) {
  return { ok: status < 400, status, json: async() => body }
}

describe('TODO job sync CLI', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('[U11215] reports through the existing CAS endpoint, keeps its own report and never leaks tokens', async() => {
    let liveRecords = {}
    const post = vi.fn(async() => jsonResponse({ feedback: { version: 1, job: desiredReport } }))
    const fetch = vi.fn(async(url, init) => {
      if (init?.method === 'POST') return post(url, init)
      return jsonResponse({ records: liveRecords, canWrite: true })
    })
    vi.stubGlobal('fetch', fetch)

    const first = await run(['report'], { env, inputText: input })
    expect(first.ok).toBe(true)
    expect(first.jobs[0]).toMatchObject({ action: 'written', state: 'CANDIDATE_TESTED', deploy: 'PENDING', deploymentVerified: false })
    expect(first.jobs[0].report).toEqual(desiredReport)
    const writes = fetch.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(writes).toHaveLength(1)
    expect(String(writes[0][0])).toContain('/api/todo-state')
    expect(JSON.parse(writes[0][1].body)).toEqual({ action: 'job', id: ticket, version: 0, spec: expect.any(String), job: desiredReport })
    expect(writes[0][1].headers.Authorization).toBe('Bearer write-token')
    // Only the inert job feedback route is used; no canonical writes, no token echo.
    expect(fetch.mock.calls.every(([url]) => String(url).includes('/api/todo-state'))).toBe(true)
    expect(JSON.stringify(first)).not.toMatch(/read-token|write-token/)

    // An identical re-run is a no-op: the live report already matches.
    fetch.mockClear()
    post.mockClear()
    liveRecords = { [ticket]: { version: 1, job: { ...desiredReport, spec: '2026-12-25T12:00:00.000Z', at: '2026-12-25T12:05:00.000Z' } } }
    const second = await run(['report'], { env, inputText: input })
    expect(second.jobs[0]).toMatchObject({ action: 'unchanged' })
    expect(fetch.mock.calls).toHaveLength(1)
    expect(post).not.toHaveBeenCalled()
  })

  it('[U11216] refuses to override a live report attributed to another alias or no alias', async() => {
    const fetch = vi.fn(async() => jsonResponse({
      records: { [ticket]: { version: 3, job: { state: 'ACTIVE', worktree: 'agent/other-job', spec: 'x', at: 'y' } } },
      canWrite: true
    }))
    vi.stubGlobal('fetch', fetch)
    const result = await run(['report'], { env, inputText: input })
    expect(result.ok).toBe(false)
    expect(result.jobs[0]).toMatchObject({ action: 'conflict' })
    expect(result.jobs[0].notes[0]).toMatch(/another alias/)
    expect(fetch.mock.calls.every(([, init]) => !init?.method)).toBe(true)

    const unattributed = vi.fn(async() => jsonResponse({
      records: { [ticket]: { version: 3, job: { state: 'ACTIVE', spec: 'x', at: 'y' } } },
      canWrite: true
    }))
    vi.stubGlobal('fetch', unattributed)
    const refused = await run(['report'], { env, inputText: input })
    expect(refused.jobs[0].notes[0]).toMatch(/no alias attribution/)
  })

  it('[U11217] fails before any network access without the authorized token environment', async() => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const result = await run(['report'], { env: {}, inputText: input })
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/TODO_READ_TOKEN/)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('[U11218] plans reports locally for --dry-run without touching the network', async() => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const result = await run(['report', '--dry-run'], { env, inputText: input })
    expect(result).toMatchObject({ ok: true, dryRun: true })
    expect(result.jobs[0]).toMatchObject({ action: 'planned', state: 'CANDIDATE_TESTED' })
    expect(result.jobs[0].report).toEqual(desiredReport)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('[U11219] lists live reports read-only with staleness against the canonical records', async() => {
    const fetch = vi.fn(async() => jsonResponse({
      records: { [ticket]: { version: 1, job: { state: 'ACTIVE', worktree: alias, spec: '2020-01-01T00:00:00.000Z', at: '2026-12-25T12:00:00.000Z' } } },
      canWrite: true
    }))
    vi.stubGlobal('fetch', fetch)
    const result = await run(['list'], { env })
    expect(result.ok).toBe(true)
    expect(result.jobs).toHaveLength(1)
    expect(result.jobs[0]).toMatchObject({ id: ticket, state: 'ACTIVE', worktree: alias, stale: true, at: '2026-12-25T12:00:00.000Z' })
    expect(fetch.mock.calls.every(([, init]) => !init?.method)).toBe(true)
  })

  it('[U11220] reports a competing change during the write instead of overriding it', async() => {
    let reads = 0
    const post = vi.fn(async() => jsonResponse({ error: 'This TODO was updated elsewhere. Refresh and retry.' }, 409))
    const fetch = vi.fn(async(url, init) => {
      if (init?.method === 'POST') return post(url, init)
      reads++
      if (reads <= 2) return jsonResponse({ records: {}, canWrite: true })
      return jsonResponse({
        records: { [ticket]: { version: 1, job: { state: 'ACTIVE', worktree: 'agent/other-job', spec: 'x', at: 'y' } } },
        canWrite: true
      })
    })
    vi.stubGlobal('fetch', fetch)
    const result = await run(['report'], { env, inputText: input })
    expect(result.ok).toBe(false)
    expect(result.jobs[0]).toMatchObject({ action: 'failed' })
    expect(result.jobs[0].notes.join(' ')).toMatch(/Another job report changed/)
    // The existing CAS path attempted exactly one write and never retried over a changed report.
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('[U11222] never overwrites a report created between planning and the CAS read', async() => {
    let reads = 0
    const post = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async(url, init) => {
      if (init?.method === 'POST') return post(url, init)
      reads++
      return jsonResponse({ records: reads === 1 ? {} : {
        [ticket]: { version: 1, job: { state: 'ACTIVE', worktree: 'agent/other-job' } }
      }, canWrite: true })
    }))
    const result = await run(['report'], { env, inputText: input })
    expect(result.ok).toBe(false)
    expect(result.jobs[0].notes.join(' ')).toMatch(/Another job report changed/)
    expect(post).not.toHaveBeenCalled()
  })

  it('[U11221] fails unknown tickets locally without touching the store', async() => {
    const fetch = vi.fn(async() => jsonResponse({ records: {}, canWrite: true }))
    vi.stubGlobal('fetch', fetch)
    const unknown = JSON.stringify({ jobs: [{ ticket: `FEAT-${'9'.repeat(32)}`, alias, state: 'active' }] })
    const result = await run(['report'], { env, inputText: unknown })
    expect(result.ok).toBe(false)
    expect(result.jobs[0].action).toBe('failed')
    expect(result.jobs[0].notes.join(' ')).toMatch(/Unknown TODO/)
    expect(fetch.mock.calls.every(([, init]) => !init?.method)).toBe(true)
  })
})

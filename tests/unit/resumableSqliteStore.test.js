import { mkdtempSync, rmSync, chmodSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createLocalResumableStore } from '../../scripts/lib/resumableSqliteStore.mjs'
import { handleResumableSessionRequest } from '../../netlify/functions/lib/resumableSessions.mjs'

let directories = []
let stores = []
const time = 1700000000000
const world = 'a'.repeat(64)
const temp = () => { const dir = mkdtempSync(join(tmpdir(), 'cfb-resumable-sqlite-')); directories.push(dir); return dir }
const store = (directory, now = time) => { const result = createLocalResumableStore({ directory, now: () => now }); stores.push(result); return result }
async function post(localStore, body, capability, now = time) {
  const response = await handleResumableSessionRequest(new Request('https://localhost/api/signalling/resume/v1', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(capability ? { Authorization: `Bearer ${capability}` } : {}) }, body: JSON.stringify(body) }), localStore, now)
  return { status: response.status, data: await response.json() }
}
afterEach(() => {
  for (const localStore of stores) { try { localStore.close() } catch { /* test may close explicitly */ } }
  for (const directory of directories) rmSync(directory, { recursive: true, force: true })
  directories = []
  stores = []
})

describe('local-only durable resumable session store', () => {
  it('[U09609] persists authorization in owner-only SQLite and enforces claims across two independently opened stores', async() => {
    const directory = temp()
    const one = store(directory)
    const two = store(directory)
    const created = await post(one, { action: 'create', hostParty: 'player1', partyIds: ['player2'], world })
    expect(created.status).toBe(201)
    const s = created.data
    const attempts = await Promise.all([one, two].map(local => post(local, { action: 'claim', locator: s.locator, partyId: 'player2' }, s.invitations[0].claim)))
    expect(attempts.map(result => result.status).sort()).toEqual([200, 401])
    const guest = attempts.find(result => result.status === 200).data.guestCapability
    one.close()
    two.close()
    const reopened = store(directory)
    expect((await post(reopened, { action: 'poll', locator: s.locator, partyId: 'player2' }, guest)).status).toBe(200)
    const { data } = await reopened.getWithMetadata(`resume:v1:${s.locator}`)
    for (const secret of [s.ownerCapability, guest, s.invitations[0].claim]) expect(JSON.stringify(data)).not.toContain(secret)
    expect(statSync(join(directory, 'resumable-sessions.sqlite')).mode & 0o077).toBe(0)
    expect((await post(reopened, { action: 'begin', locator: s.locator, generation: 1, world }, s.ownerCapability)).data.generation).toBe(2)
    expect((await post(reopened, { action: 'revoke', locator: s.locator, generation: 2 }, s.ownerCapability)).status).toBe(200)
    expect((await post(reopened, { action: 'poll', locator: s.locator, partyId: 'player2' }, guest)).status).toBe(401)
  })

  it('[U09610] declines shared storage permissions and expired sessions cannot be restored by a reopened local store', async() => {
    const shared = temp()
    chmodSync(shared, 0o755)
    expect(() => createLocalResumableStore({ directory: shared })).toThrow('owner-only')
    const directory = temp()
    const local = store(directory)
    const s = (await post(local, { action: 'create', hostParty: 'player1', partyIds: ['player2'], world })).data
    local.close()
    const expired = store(directory, s.expiresAt)
    expect((await post(expired, { action: 'poll', locator: s.locator }, s.ownerCapability, s.expiresAt)).status).toBe(401)
  })
})

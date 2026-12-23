import { describe, expect, it } from 'vitest'
import { handleResumableSessionRequest, RESUME_ROUTE } from '../../netlify/functions/lib/resumableSessions.mjs'
import { createResumeRedisStore, RESUME_CAS_LUA, RESUME_CREATE_RATE_LUA } from '../../netlify/functions/lib/resumableRedisStore.mjs'

class AtomicStore {
  entries = new Map()
  async getWithMetadata(key) { const result = this.entries.get(key); return result ? globalThis.structuredClone(result) : null }
  async setJSON(key, data, options) {
    const old = this.entries.get(key)
    if ((options.onlyIfNew && old) || (options.onlyIfMatch && options.onlyIfMatch !== old?.etag)) return { modified: false }
    const etag = String(Number(old?.etag || 0) + 1)
    this.entries.set(key, { etag, data: globalThis.structuredClone(data) })
    return { modified: true, etag }
  }
}
const world = 'a'.repeat(64)
const restoredWorld = 'b'.repeat(64)
const connectionId = 'c'.repeat(32)
const otherConnection = 'd'.repeat(32)
const initialTime = 10000000
const offer = JSON.stringify({ type: 'offer', sdp: 'v=0' })
const answer = JSON.stringify({ type: 'answer', sdp: 'v=0' })
const candidate = JSON.stringify({ candidate: 'fixture-candidate' })

async function call(store, body, capability, now = initialTime, origin) {
  const request = new Request(`https://test.invalid/api${RESUME_ROUTE}`, { method: 'POST', headers: {
    'Content-Type': 'application/json', ...(capability ? { Authorization: `Bearer ${capability}` } : {}), ...(origin ? { Origin: origin } : {})
  }, body: JSON.stringify(body) })
  const response = await handleResumableSessionRequest(request, store, now)
  return { status: response.status, data: await response.json() }
}

async function create(store) {
  const result = await call(store, { action: 'create', hostParty: 'player1', partyIds: ['player2', 'player3'], world })
  expect(result.status).toBe(201)
  return result.data
}

async function claim(store, session, partyId) {
  const result = await call(store, { action: 'claim', locator: session.locator, partyId }, session.invitations.find(seat => seat.partyId === partyId).claim)
  expect(result.status).toBe(200)
  return result.data.guestCapability
}

async function action(store, s, name, auth, fields = {}, generation = 1) {
  return call(store, { action: name, locator: s.locator, generation, ...fields }, auth)
}

async function prepareGuest(store, s, auth, partyId, id, generation = 1, fingerprint = world) {
  expect((await action(store, s, 'offer', auth, { partyId, connectionId: id, revision: 1, offer }, generation)).status).toBe(200)
  expect((await action(store, s, 'answer', s.ownerCapability, { partyId, connectionId: id, revision: 1, answer }, generation)).status).toBe(200)
  expect((await action(store, s, 'ready', auth, { partyId, connectionId: id, world: fingerprint }, generation)).status).toBe(200)
}

describe('prospective durable multiplayer capability protocol', () => {
  it('[U09600] treats the locator as public, stores only digests, and binds one-time claims atomically to the seat', async() => {
    const store = new AtomicStore()
    const s = await create(store)
    const claimCode = s.invitations[0].claim
    const attempts = await Promise.all([1, 2].map(() => call(store, { action: 'claim', locator: s.locator, partyId: 'player2' }, claimCode)))
    expect(attempts.map(result => result.status).sort()).toEqual([200, 401])
    const guest = attempts.find(result => result.status === 200).data.guestCapability
    const stored = JSON.stringify([...store.entries])
    expect(stored).not.toContain(s.ownerCapability)
    expect(stored).not.toContain(guest)
    expect(stored).not.toContain(claimCode)
    expect(stored).not.toContain(s.invitations[1].claim)
    expect((await call(store, { action: 'poll', locator: s.locator })).status).toBe(401)
    expect((await call(store, { action: 'poll', locator: s.locator, partyId: 'player2' }, 'f'.repeat(64))).status).toBe(401)
    expect((await call(store, { action: 'poll', locator: s.locator, partyId: 'player3' }, guest)).status).toBe(401)
    const poll = await call(store, { action: 'poll', locator: s.locator, partyId: 'player2' }, guest)
    expect(poll.data.seats.map(seat => seat.partyId)).toEqual(['player2'])
    expect(JSON.stringify(poll.data)).not.toContain('Digest')
    expect((await call(store, { action: 'poll', locator: s.locator, partyId: 'player2' }, guest, initialTime, 'https://other.invalid')).status).toBe(401)
  })

  it('[U09601] isolates authenticated signaling from other seats and checks every generation and connection', async() => {
    const store = new AtomicStore()
    const s = await create(store)
    const g2 = await claim(store, s, 'player2')
    const g3 = await claim(store, s, 'player3')
    expect((await action(store, s, 'offer', g2, { partyId: 'player2', connectionId, revision: 1, offer })).status).toBe(200)
    expect((await action(store, s, 'answer', g2, { partyId: 'player2', connectionId, revision: 1, answer })).status).toBe(401)
    expect((await action(store, s, 'answer', s.ownerCapability, { partyId: 'player2', connectionId: otherConnection, revision: 1, answer })).status).toBe(409)
    expect((await action(store, s, 'answer', s.ownerCapability, { partyId: 'player2', connectionId, revision: 1, answer })).status).toBe(200)
    expect((await action(store, s, 'candidate', g3, { partyId: 'player2', connectionId, revision: 1, candidate })).status).toBe(401)
    const candidateFields = { partyId: 'player2', connectionId, revision: 1, candidate }
    expect((await action(store, s, 'candidate', g2, candidateFields)).status).toBe(200)
    expect((await action(store, s, 'candidate', g2, candidateFields)).status).toBe(200)
    expect((await action(store, s, 'candidate', s.ownerCapability, candidateFields)).status).toBe(200)
    const own = (await call(store, { action: 'poll', locator: s.locator, partyId: 'player2' }, g2)).data
    expect(own.seats[0].peer.candidates).toHaveLength(2)
    expect((await call(store, { action: 'poll', locator: s.locator, partyId: 'player3' }, g3)).data.seats[0].peer).toBeNull()
    expect((await action(store, s, 'begin', s.ownerCapability, { world: restoredWorld })).status).toBe(200)
    expect((await action(store, s, 'candidate', g2, candidateFields)).status).toBe(409)
    const restored = await call(store, { action: 'poll', locator: s.locator, partyId: 'player2' }, g2)
    expect(restored.data).toMatchObject({ locator: s.locator, generation: 2, world: restoredWorld, state: 'waiting' })
    expect(restored.data.seats[0].peer).toBeNull()
    expect((await action(store, s, 'begin', g2, { world }, 2)).status).toBe(401)
  })

  it('[U09602] holds waiting state across reload, rejects stale readiness, and allows only explicit owner seat release', async() => {
    const store = new AtomicStore()
    const s = await create(store)
    const g2 = await claim(store, s, 'player2')
    const g3 = await claim(store, s, 'player3')
    await prepareGuest(store, s, g2, 'player2', connectionId)
    expect((await action(store, s, 'hostReady', s.ownerCapability, { world })).status).toBe(200)
    expect((await action(store, s, 'start', s.ownerCapability)).status).toBe(409)
    await prepareGuest(store, s, g3, 'player3', otherConnection)
    expect((await action(store, s, 'start', s.ownerCapability)).data.state).toBe('running')
    expect((await action(store, s, 'leave', g2, { partyId: 'player2', connectionId })).data.state).toBe('waiting')
    expect((await action(store, s, 'start', s.ownerCapability)).status).toBe(409)
    expect((await action(store, s, 'release', g2, { partyId: 'player2' })).status).toBe(401)
    expect((await action(store, s, 'begin', s.ownerCapability, { world: restoredWorld })).data.generation).toBe(2)
    expect((await action(store, s, 'ready', g2, { partyId: 'player2', connectionId, world }, 2)).status).toBe(409)
    await prepareGuest(store, s, g3, 'player3', otherConnection, 2, restoredWorld)
    expect((await action(store, s, 'hostReady', s.ownerCapability, { world: restoredWorld }, 2)).status).toBe(200)
    expect((await action(store, s, 'start', s.ownerCapability, {}, 2)).status).toBe(409)
    expect((await action(store, s, 'release', s.ownerCapability, { partyId: 'player2' }, 2)).status).toBe(200)
    expect((await action(store, s, 'start', s.ownerCapability, {}, 2)).data.state).toBe('running')
    expect((await call(store, { action: 'poll', locator: s.locator, partyId: 'player2' }, g2)).status).toBe(401)
  })

  it('[U09603] expires claims and sessions, revokes prior grants on explicit reissue and never reopens revoked sessions', async() => {
    const store = new AtomicStore()
    const s = await create(store)
    const g2 = await claim(store, s, 'player2')
    const pending = s.invitations.find(item => item.partyId === 'player3')
    expect((await call(store, { action: 'claim', locator: s.locator, partyId: 'player3' }, pending.claim, pending.expiresAt)).status).toBe(401)
    const reissued = await action(store, s, 'reissue', s.ownerCapability, { partyId: 'player2' })
    expect(reissued.status).toBe(200)
    expect(reissued.data.locator).toBe(s.locator)
    expect((await call(store, { action: 'poll', locator: s.locator, partyId: 'player2' }, g2)).status).toBe(401)
    const replacement = await call(store, { action: 'claim', locator: s.locator, partyId: 'player2' }, reissued.data.claim)
    expect(replacement.status).toBe(200)
    expect((await call(store, { action: 'poll', locator: s.locator }, s.ownerCapability, s.expiresAt)).status).toBe(401)
    expect((await action(store, s, 'revoke', s.ownerCapability)).status).toBe(200)
    expect((await action(store, s, 'begin', s.ownerCapability, { world })).status).toBe(401)
    expect((await call(store, { action: 'poll', locator: s.locator, partyId: 'player2' }, replacement.data.guestCapability)).status).toBe(401)
  })

  it('[U09604] fails closed if atomic storage or confirmation is unavailable', async() => {
    expect((await call({ setJSON: async() => undefined }, { action: 'create', hostParty: 'player1', partyIds: ['player2'], world })).status).toBe(503)
    const unreliable = { getWithMetadata: async() => null, setJSON: async() => undefined }
    expect((await call(unreliable, { action: 'create', hostParty: 'player1', partyIds: ['player2'], world })).status).toBe(503)
    expect((await call(new AtomicStore(), { action: 'create', hostParty: 'player1', partyIds: ['player2'], world, secret: 'unexpected' })).status).toBe(400)
  })

  it('[U09608] passes explicit Redis atomic commands, TTL and Dev namespace through a synthetic REST edge', async() => {
    const entries = new Map()
    const commands = []
    const edge = async(url, options) => {
      expect(url).toBe('https://test.invalid')
      const command = JSON.parse(options.body)
      commands.push(command)
      expect(command[0]).toMatch(/^(HMGET|EVAL)$/)
      if (command[0] === 'HMGET') {
        const entry = entries.get(command[1])
        return Response.json({ result: entry ? [entry.revision, entry.data] : [null, null] })
      }
      expect(command[2]).toBe('1')
      const [, script, , key, mode, oldRevision, data, expiry] = command
      expect(key.startsWith('dev:cfb:resume:v1:')).toBe(true)
      if (script === RESUME_CREATE_RATE_LUA) return Response.json({ result: 1 })
      expect(script).toBe(RESUME_CAS_LUA)
      const old = entries.get(key)
      if ((mode === 'create' && old) || (mode === 'update' && oldRevision !== old?.revision)) return Response.json({ result: [0] })
      const revision = String(Number(old?.revision || 0) + 1)
      expect(Number(expiry)).toBeGreaterThan(initialTime)
      entries.set(key, { revision, data })
      return Response.json({ result: [1, revision] })
    }
    const store = createResumeRedisStore({ url: 'https://test.invalid', token: 'synthetic-server-token', keyPrefix: 'dev:', fetchImpl: edge })
    const s = await create(store)
    const attempts = await Promise.all([1, 2].map(() => call(store, { action: 'claim', locator: s.locator, partyId: 'player2' }, s.invitations[0].claim)))
    expect(attempts.map(result => result.status).sort()).toEqual([200, 401])
    expect([...entries.keys()]).toEqual([`dev:cfb:resume:v1:${s.locator}`])
    expect(commands.filter(command => command[1] === RESUME_CAS_LUA).map(command => command[4])).toContain('update')
    expect(RESUME_CAS_LUA).toContain('PEXPIREAT')
    expect(createResumeRedisStore({ url: 'http://test.invalid', token: 'synthetic' })).toBeNull()
    const rateLimited = createResumeRedisStore({ url: 'https://test.invalid', token: 'synthetic', fetchImpl: async() => Response.json({ result: 0 }) })
    expect((await call(rateLimited, { action: 'create', hostParty: 'player1', partyIds: ['player2'], world })).status).toBe(429)
  })
})

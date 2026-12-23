import { webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createResumableClient, parseResumableInvite, resumableInviteUrl, savedWorldFingerprint } from '../../src/network/resumableClient.js'
import { createResumableVault } from '../../src/network/resumableVault.js'
import { handleResumableSessionRequest } from '../../netlify/functions/lib/resumableSessions.mjs'

class RecordStore {
  entries = new Map()
  async ensureKey(candidate) { if (!this.entries.has('key')) this.entries.set('key', candidate); return this.entries.get('key') }
  async get(id) { return this.entries.get(id) }
  async put(id, value) { this.entries.set(id, value) }
  async remove(id) { this.entries.delete(id) }
}
class AtomicServerStore {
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
const origin = 'https://test.invalid'
const save = '{"label":"Private synthetic world","state":{"gameState":{"gamePaused":true}}}'
const time = 1700000000000
const connection = 'c'.repeat(32)
const offer = JSON.stringify({ type: 'offer', sdp: 'v=0' })
const answer = JSON.stringify({ type: 'answer', sdp: 'v=0' })

function client(server, records, now = time) {
  const vault = createResumableVault({ crypto: webcrypto, secureContext: true, records, now: () => now })
  const fetchImpl = (path, options) => handleResumableSessionRequest(new Request(`${origin}${path}`, options), server, now)
  return { vault, api: createResumableClient({ vault, fetchImpl, origin, secureContext: true }) }
}

describe('prospective protected local resumable-session client', () => {
  it('[U09605] restores the same locator and seat only in authorized browsers after a save binding', async() => {
    const server = new AtomicServerStore()
    const hostRecords = new RecordStore()
    const guestRecords = new RecordStore()
    const host = client(server, hostRecords)
    const guest = client(server, guestRecords)
    const world = await savedWorldFingerprint(save, webcrypto)
    const created = await host.api.create('player1', ['player2'], world)
    const invitation = parseResumableInvite(created.invitations[0].url)
    expect(invitation.locator).toBe(created.binding.locator)
    expect(invitation.partyId).toBe('player2')
    const guestBinding = await guest.api.claim(invitation)
    expect(guestBinding).toEqual({ locator: invitation.locator, role: 'guest', partyId: 'player2' })
    expect((await guest.api.poll(guestBinding)).state).toBe('waiting')
    await host.vault.bindSave('rts_save_match', { locator: invitation.locator, hostParty: 'player1', world, saveTime: time })
    // Reopen the protected stores as a new browser session, not a new identity.
    const reopenedHost = client(server, hostRecords)
    const reopenedGuest = client(server, guestRecords)
    const unrelated = client(server, new RecordStore())
    const restored = await reopenedHost.api.beginSaved('rts_save_match', time, world)
    expect(restored.status).toMatchObject({ locator: invitation.locator, generation: 2, world, state: 'waiting' })
    const rejoin = await reopenedGuest.api.existingGuest(invitation.locator, 'player2')
    expect(rejoin).toEqual(guestBinding)
    await expect(unrelated.api.existingGuest(invitation.locator, 'player2')).rejects.toThrow('no current authorization')
    await expect(unrelated.api.claim(invitation)).rejects.toThrow('(401)')
    await expect(reopenedHost.api.beginSaved('rts_save_match', time + 1, world)).rejects.toThrow('No matching owner-authorized')
    await expect(reopenedHost.api.beginSaved('rts_save_match', time, 'a'.repeat(64))).rejects.toThrow('No matching owner-authorized')
    await expect(reopenedHost.api.start(restored.binding, 2)).rejects.toThrow('(409)')
    await reopenedGuest.api.guestOffer(rejoin, 2, connection, 1, offer)
    await reopenedHost.api.hostAnswer(restored.binding, 2, 'player2', connection, 1, answer)
    await reopenedHost.api.hostReady(restored.binding, 2, world)
    await expect(reopenedHost.api.start(restored.binding, 2)).rejects.toThrow('(409)')
    await reopenedGuest.api.guestReady(rejoin, 2, connection, world)
    expect((await reopenedHost.api.start(restored.binding, 2)).state).toBe('running')
    expect((await reopenedGuest.api.poll(rejoin)).state).toBe('running')
    // The identical stable locator is valid across these reopen operations.
    expect(resumableInviteUrl(origin, invitation.locator, 'player2')).toBe(created.invitations[0].url.split('#')[0])
    await reopenedHost.api.revoke(restored.binding, 2)
    await expect(reopenedGuest.api.existingGuest(invitation.locator, 'player2')).rejects.toThrow('(401)')
    await expect(reopenedHost.api.beginSaved('rts_save_match', time, world)).rejects.toThrow('No matching owner-authorized')
  })

  it('[U09606] encrypts local capabilities under nonextractable keys, rejects relocated ciphertext and expired grants', async() => {
    const records = new RecordStore()
    const vault = createResumableVault({ crypto: webcrypto, records, secureContext: true, now: () => time })
    const locator = 'a'.repeat(48)
    const cap = 'e'.repeat(64)
    await vault.putCredential({ locator, role: 'owner', partyId: 'player1', capability: cap, expiresAt: time + 100 })
    expect(JSON.stringify([...records.entries])).not.toContain(cap)
    expect(records.entries.get('key').extractable).toBe(false)
    const id = `owner:${locator}:player1`
    const wrong = `guest:${locator}:player2`
    records.entries.set(wrong, records.entries.get(id))
    expect(await vault.getCredential(locator, 'guest', 'player2')).toBeNull()
    expect((await vault.getCredential(locator, 'owner', 'player1')).capability).toBe(cap)
    const expired = createResumableVault({ crypto: webcrypto, records, secureContext: true, now: () => time + 100 })
    expect(await expired.getCredential(locator, 'owner', 'player1')).toBeNull()
    records.entries.delete('key')
    const recreated = createResumableVault({ crypto: webcrypto, records, secureContext: true, now: () => time })
    expect(await recreated.getCredential(locator, 'owner', 'player1')).toBeNull()
  })

  it('[U09607] blocks untrusted transport and never emits an invitation until the owner grant is protected', async() => {
    expect(() => createResumableVault({ secureContext: false, crypto: webcrypto, records: new RecordStore() })).toThrow('Secure browser storage')
    expect(() => resumableInviteUrl('http://192.0.2.1:4191', 'a'.repeat(48), 'player2')).toThrow('Secure transport')
    expect(parseResumableInvite('https://test.invalid/?resume=legacy-raw-token&party=player2')).toBeNull()
    const server = new AtomicServerStore()
    const vault = { putCredential: async() => { throw new Error('test storage failure') } }
    const api = createResumableClient({ vault, secureContext: true, origin, fetchImpl: (path, options) => handleResumableSessionRequest(new Request(`${origin}${path}`, options), server, time) })
    await expect(api.create('player1', ['player2'], await savedWorldFingerprint(save, webcrypto))).rejects.toThrow('Could not protect owner authorization')
    expect([...server.entries.values()][0].data.revoked).toBe(true)
  })
})

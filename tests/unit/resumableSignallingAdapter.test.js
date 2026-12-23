import { webcrypto } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createResumableSignallingAdapter } from '../../src/network/resumableSignallingAdapter.js'

const locator = 'a'.repeat(48)
const guestBinding = { locator, role: 'guest', partyId: 'player2' }
const hostBinding = { locator, role: 'owner', partyId: 'player1' }
const peerId = 'c'.repeat(32)
const world = 'd'.repeat(64)
const api = () => ({ poll: vi.fn(), guestOffer: vi.fn(), hostAnswer: vi.fn(), candidate: vi.fn(), leave: vi.fn(), disconnect: vi.fn() })

describe('prospective adapter for existing CFB WebRTC lifecycle', () => {
  it('[U09613] buffers pre-offer ICE candidates and never forwards raw legacy URL/alias as an authorization input', async() => {
    const client = api()
    const adapter = createResumableSignallingAdapter({ api: client, binding: guestBinding, generation: 2, crypto: webcrypto })
    const connection = adapter.createPeerId()
    expect(connection).toMatch(/^[a-f0-9]{32}$/)
    adapter.beforeDescription(connection, 1)
    await adapter.postCandidate({ inviteToken: 'legacy-label', alias: 'untrusted alias', peerId: connection, candidate: 'fixture' })
    expect(client.candidate).not.toHaveBeenCalled()
    await adapter.postOffer({ inviteToken: 'legacy-label', peerId: connection, offerRevision: 1, offer: 'fixture-offer' })
    expect(client.guestOffer).toHaveBeenCalledExactlyOnceWith(guestBinding, 2, connection, 1, 'fixture-offer', undefined)
    expect(client.candidate).toHaveBeenCalledExactlyOnceWith(guestBinding, 2, 'player2', connection, 1, 'fixture')
    await adapter.onConnectionLost(connection)
    expect(client.leave).toHaveBeenCalledExactlyOnceWith(guestBinding, 2, connection)
  })

  it('[U09614] host monitor gets only its expected seat and reconnect generation; lost connection does not release the reserved seat', async() => {
    const client = api()
    const adapter = createResumableSignallingAdapter({ api: client, binding: hostBinding, partyId: 'player2', generation: 2, alias: 'Original Guest', crypto: webcrypto })
    client.poll.mockResolvedValue({ locator, generation: 2, world, state: 'waiting', seats: [{ partyId: 'player2', peer: { connectionId: peerId, offer: 'fixture-offer', revision: 1, candidates: [] } }, { partyId: 'player3', peer: { connectionId: 'other', offer: 'foreign-offer' } }] })
    expect(await adapter.fetchPendingSessions('ignored-public-label')).toEqual([{ peerId, alias: 'Original Guest', offer: 'fixture-offer', offerRevision: 1, answer: undefined, candidates: [] }])
    expect(adapter.isRunning).toBe(false)
    adapter.beforeDescription(peerId, 1)
    await adapter.postCandidate({ peerId, candidate: 'fixture-candidate' })
    await adapter.postAnswer({ peerId, offerRevision: 1, answer: 'fixture-answer' })
    expect(client.hostAnswer).toHaveBeenCalledExactlyOnceWith(hostBinding, 2, 'player2', peerId, 1, 'fixture-answer')
    expect(client.candidate).toHaveBeenCalledExactlyOnceWith(hostBinding, 2, 'player2', peerId, 1, 'fixture-candidate')
    await adapter.onConnectionLost(peerId)
    expect(client.disconnect).toHaveBeenCalledExactlyOnceWith(hostBinding, 2, 'player2', peerId)
    client.poll.mockResolvedValue({ locator, generation: 3, world, state: 'waiting', seats: [] })
    await expect(adapter.fetchPendingSessions()).rejects.toThrow('generation changed')
  })
})

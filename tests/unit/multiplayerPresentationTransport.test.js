import { describe, expect, it, vi } from 'vitest'
import { createPresentationTransport } from '../../src/network/multiplayerPresentationTransport.js'

const locator = '1'.repeat(48), world = '2'.repeat(64), connectionId = '3'.repeat(32)
const packet = (type = 'offer') => ({ protocol: 1, type, id: '4'.repeat(32), proof: '5'.repeat(64) })
function setup(role = 'owner') {
  const channel = { readyState: 'open', send: vi.fn() }
  const session = { dataChannel: channel }
  const endpoint = { session, channel, partyId: 'player2', connectionId, connectionRevision: 3 }
  const status = { locator, world, generation: 1, revision: 5, state: 'running', hostReady: true,
    hostParty: 'player1', seats: [{ partyId: 'player2', claimed: true, ready: true, released: false,
      peer: { connectionId, revision: 3, answer: 'verified-sdp' } }] }
  let roster = [endpoint]
  const opts = { enabled: true, role, binding: { locator, role, partyId: role === 'owner' ? 'player1' : 'player2' },
    generation: 1, world, pollAuthorizedStatus: vi.fn(async() => status), currentEndpoints: () => roster,
    authorizeBoundary: vi.fn(async() => true), onMessage: vi.fn(async() => true) }
  return { channel, session, endpoint, status, opts, transport: createPresentationTransport(opts), replaceRoster: replacement => { roster = replacement } }
}

describe('authorized presentation transport prerequisites', () => {
  it('[U09623] refuses default activation and absent durable authority', () => {
    const { opts } = setup()
    expect(createPresentationTransport({ ...opts, enabled: false })).toBe(null)
    expect(createPresentationTransport({ ...opts, authorizeBoundary: undefined })).toBe(null)
    expect(createPresentationTransport({ ...opts, binding: { ...opts.binding, role: 'guest' } })).toBe(null)
  })
  it('[U09624] routes a host offer and guest readiness via only the exact channel', async() => {
    const { channel, session, transport, opts } = setup()
    expect(await transport.send(session, channel, packet())).toBe(true)
    expect(channel.send).toHaveBeenCalledWith(JSON.stringify(packet()))
    expect(await transport.receive(session, channel, packet('ready'))).toBe(true)
    expect(opts.onMessage).toHaveBeenCalledWith(session, packet('ready'))
    expect(await transport.send({ ...session }, channel, packet())).toBe(false)
    expect(await transport.receive(session, { ...channel }, packet('ready'))).toBe(false)
  })
  it('[U09625] scopes messages by direction and rejects extra fields', async() => {
    const { channel, session, transport } = setup('guest')
    expect(await transport.send(session, channel, packet('ready'))).toBe(true)
    expect(await transport.receive(session, channel, packet('offer'))).toBe(true)
    expect(await transport.receive(session, channel, packet('ready'))).toBe(false)
    expect(await transport.send(session, channel, packet('offer'))).toBe(false)
    expect(await transport.send(session, channel, { ...packet('ready'), url: '/assets/other.js' })).toBe(false)
  })
  it.each([
    { generation: 2 }, { world: '0'.repeat(64) }, { locator: '0'.repeat(48) }, { state: 'waiting' },
    { hostReady: false }, { hostParty: 'player3' }, { seats: [] }
  ])('[U09626] fails closed on changed authoritative status %j', async(change) => {
    const { channel, session, transport, status } = setup()
    Object.assign(status, change)
    expect(await transport.send(session, channel, packet())).toBe(false)
    expect(channel.send).not.toHaveBeenCalled()
  })
  it('[U09627] refuses unclaimed or unready seats and changed revisions', async() => {
    const { channel, session, transport, status } = setup()
    status.seats[0].claimed = false
    expect(await transport.send(session, channel, packet())).toBe(false)
    status.seats[0].claimed = true
    status.seats[0].ready = false
    expect(await transport.send(session, channel, packet())).toBe(false)
    status.seats[0].ready = true
    status.seats[0].peer.revision++
    expect(await transport.send(session, channel, packet())).toBe(false)
  })
  it('[U09628] rejects a stale server poll after a newer authority revision', async() => {
    const { channel, session, transport, status } = setup()
    expect(await transport.send(session, channel, packet())).toBe(true)
    status.revision--
    expect(await transport.send(session, channel, packet())).toBe(false)
  })
  it('[U09629] verifies roster again while authority is looking up the durable decision', async() => {
    const { channel, session, transport, opts, endpoint, replaceRoster } = setup()
    opts.authorizeBoundary.mockImplementation(async() => {
      replaceRoster([{ ...endpoint, session: { dataChannel: channel } }])
      return true
    })
    expect(await transport.send(session, channel, packet())).toBe(false)
    expect(channel.send).not.toHaveBeenCalled()
  })
  it('[U09630] fails closed on denied/failed authority, disconnect or teardown', async() => {
    const { channel, session, transport, opts } = setup()
    opts.authorizeBoundary.mockResolvedValueOnce(false)
    expect(await transport.send(session, channel, packet())).toBe(false)
    opts.pollAuthorizedStatus.mockRejectedValueOnce(new Error('offline'))
    expect(await transport.send(session, channel, packet())).toBe(false)
    channel.readyState = 'closed'
    expect(await transport.send(session, channel, packet())).toBe(false)
    channel.readyState = 'open'
    transport.close()
    expect(await transport.receive(session, channel, packet('ready'))).toBe(false)
  })
  it('[U09631] passes only bounded public identifiers to the trusted authority', async() => {
    const { channel, session, transport, opts } = setup()
    expect(await transport.send(session, channel, packet())).toBe(true)
    expect(opts.authorizeBoundary).toHaveBeenCalledWith({ locator, world, generation: 1, statusRevision: 5,
      role: 'owner', partyId: 'player2', connectionId, connectionRevision: 3, direction: 'out', packet: packet() })
    expect(Object.isFrozen(opts.authorizeBoundary.mock.calls[0][0].packet)).toBe(true)
  })
})

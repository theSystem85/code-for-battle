import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  state: { partyStates: [], gamePaused: false },
  peers: new Map(),
  broadcast: vi.fn(),
  snapshot: vi.fn(() => ({ mapSeed: '12', gamePaused: true })),
  stop: vi.fn(),
  start: vi.fn(),
  disable: vi.fn(),
  initialize: vi.fn(),
  kick: vi.fn(async() => true)
}))
vi.mock('../../src/gameState.js', () => ({ gameState: runtime.state }))
vi.mock('../../src/network/webrtcSession.js', () => ({
  getActiveHostMonitor: partyId => ({ activeSession: runtime.peers.get(partyId) }),
  kickPlayer: runtime.kick
}))
vi.mock('../../src/network/commandBroadcast.js', () => ({ isHost: () => true, broadcastToAllPeers: runtime.broadcast }))
vi.mock('../../src/network/lockstepSync.js', () => ({ disableLockstep: runtime.disable, initializeLockstepSession: runtime.initialize }))
vi.mock('../../src/network/stateSync.js', () => ({
  createGameStateSnapshot: runtime.snapshot, stopGameStateSync: runtime.stop, startGameStateSync: runtime.start
}))
import { clearClientRound, receiveHostRound, receiveRoundResponse, runHostRoundChange } from '../../src/network/roundTransition.js'

describe('multiplayer round transitions', () => {
  let a, b
  beforeEach(() => {
    vi.clearAllMocks()
    runtime.state.gamePaused = false
    a = { partyId: 'player2', dataChannel: { readyState: 'open' }, sendHostStatus: vi.fn() }
    b = { partyId: 'player3', dataChannel: { readyState: 'open' }, sendHostStatus: vi.fn() }
    runtime.state.partyStates = [a, b]
    runtime.peers = new Map([[a.partyId, a], [b.partyId, b]])
    document.body.innerHTML = ''
    window.HTMLDialogElement.prototype.showModal = vi.fn()
  })
  afterEach(clearClientRound)

  it('[U09234] waits for every accepted participant to prepare before starting', async() => {
    const prepare = vi.fn(async() => true)
    const result = runHostRoundChange(prepare)
    const { id } = runtime.broadcast.mock.calls[0][0]
    expect(runtime.state.gamePaused).toBe(true)
    expect(receiveRoundResponse(a, { type: 'round-accept', id: 'stale' })).toBe(false)
    receiveRoundResponse(a, { type: 'round-accept', id })
    expect(prepare).not.toHaveBeenCalled()
    receiveRoundResponse(b, { type: 'round-accept', id })
    await vi.waitFor(() => expect(a.sendHostStatus).toHaveBeenCalledWith(expect.objectContaining({ type: 'round-prepare', id })))
    receiveRoundResponse(a, { type: 'round-ready', id })
    expect(runtime.state.gamePaused).toBe(true)
    receiveRoundResponse(b, { type: 'round-ready', id })
    await expect(result).resolves.toBe(true)
    expect(runtime.broadcast).toHaveBeenLastCalledWith({ type: 'round-start', id })
    expect(runtime.state.gamePaused).toBe(false)
    expect(runtime.initialize).toHaveBeenCalledOnce()
  })

  it('[U09235] drops only a declining participant', async() => {
    const result = runHostRoundChange(async() => true)
    const { id } = runtime.broadcast.mock.calls[0][0]
    receiveRoundResponse(a, { type: 'round-accept', id })
    receiveRoundResponse(b, { type: 'round-leave', id })
    await vi.waitFor(() => expect(a.sendHostStatus).toHaveBeenCalled())
    expect(b.sendHostStatus).not.toHaveBeenCalled()
    expect(runtime.kick).toHaveBeenCalledWith('player3', 'You left the new round.')
    receiveRoundResponse(a, { type: 'round-ready', id })
    await expect(result).resolves.toBe(true)
  })

  it('[U09236] presents consent and waits until local preparation finishes', async() => {
    const send = vi.fn()
    let done
    const prepare = vi.fn(() => new Promise(resolve => { done = resolve }))
    const id = 'round1'
    receiveHostRound({ type: 'round-offer', id }, { send, prepare })
    expect(document.querySelector('dialog').textContent).toContain('OKLeave')
    document.querySelector('dialog button').click()
    expect(send).toHaveBeenCalledWith({ type: 'round-accept', id })
    receiveHostRound({ type: 'round-prepare', id, snapshot: { mapSeed: '12' } }, { send, prepare })
    expect(receiveHostRound({ type: 'round-start', id }, { send, prepare })).toBe(false)
    expect(runtime.state.gamePaused).toBe(true)
    done()
    await vi.waitFor(() => expect(send).toHaveBeenLastCalledWith({ type: 'round-ready', id }))
    receiveHostRound({ type: 'round-start', id }, { send, prepare })
    expect(runtime.state.gamePaused).toBe(false)
  })
})

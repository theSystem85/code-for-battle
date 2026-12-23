import { beforeEach, describe, expect, it, vi } from 'vitest'
import { captureMultiplayerRoster, clearSavedMultiplayerRoster, confirmFreshLoadForSavedRoster, readSavedMultiplayerRoster, storeSavedMultiplayerRoster } from '../../src/network/savedMultiplayerRoster.js'
import { createResumeReadiness } from '../../src/network/resumeReadiness.js'
import { getStoredEntries, resetGameStorageForTests } from '../../src/storage/indexedDbStorage.js'

const state = {
  multiplayerSession: { localRole: 'host', isRemote: true, inviteToken: 'do-not-store' },
  humanPlayer: 'player1', gameInstanceId: 'private-instance', hostId: 'private-host',
  partyStates: [
    { partyId: 'player1', owner: 'Host', aiActive: false },
    { partyId: 'player2', owner: 'Guest A', aiActive: false, lastConnectedAt: 123, inviteToken: 'secret-token', shortCode: 'secret-code' },
    { partyId: 'player3', owner: 'AI', aiActive: true, lastConnectedAt: 124 },
    { partyId: 'player4', owner: 'Guest B', aiActive: false, lastConnectedAt: 125 }
  ]
}

beforeEach(() => resetGameStorageForTests())

describe('private multiplayer roster binding', () => {
  it('[U09620] keeps human party assignments in private sidecar without session identifiers or credentials', () => {
    const key = 'rts_save_test'
    storeSavedMultiplayerRoster(key, state, 1234)
    expect(readSavedMultiplayerRoster(key, 1234)).toEqual({ version: 1, saveTime: 1234, hostParty: 'player1', seats: [{ partyId: 'player2', alias: 'Guest A' }, { partyId: 'player4', alias: 'Guest B' }] })
    const raw = JSON.stringify(getStoredEntries('cfb-private-multiplayer-roster:'))
    for (const secret of ['secret-token', 'secret-code', 'private-instance', 'private-host', 'do-not-store']) expect(raw).not.toContain(secret)
    expect(getStoredEntries('rts_save_')).toHaveLength(0)
  })

  it('[U09621] rejects client/replay contexts and invalidates imported, edited, deleted or overwritten saves', () => {
    expect(captureMultiplayerRoster({ ...state, multiplayerSession: { localRole: 'client', isRemote: true } }, 1234)).toBeNull()
    expect(captureMultiplayerRoster({ ...state, replayMode: true }, 1234)).toBeNull()
    storeSavedMultiplayerRoster('rts_save_test', state, 1234)
    expect(readSavedMultiplayerRoster('rts_save_test', 4567)).toBeNull()
    expect(readSavedMultiplayerRoster('rts_save_other', 1234)).toBeNull()
    clearSavedMultiplayerRoster('rts_save_test')
    expect(readSavedMultiplayerRoster('rts_save_test', 1234)).toBeNull()
    storeSavedMultiplayerRoster('rts_save_test', state, 1234)
    storeSavedMultiplayerRoster('rts_save_test', { ...state, partyStates: [] }, 5678)
    expect(readSavedMultiplayerRoster('rts_save_test', 1234)).toBeNull()
  })

  it('[U09622] requires an explicit opt-out before fresh load, while ordinary saves need no prompt', () => {
    const confirm = vi.fn(() => false)
    expect(confirmFreshLoadForSavedRoster(null, confirm)).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    const roster = captureMultiplayerRoster(state, 1234)
    expect(confirmFreshLoadForSavedRoster(roster, confirm)).toBe(false)
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Secure multiplayer resume is not available yet'))
    confirm.mockReturnValue(true)
    expect(confirmFreshLoadForSavedRoster(roster, confirm)).toBe(true)
  })

  it('[U09593] holds the prospective lobby until all authenticated parties and host report ready; disconnect invalidates readiness', () => {
    const lobby = createResumeReadiness(['player2', 'player4'])
    lobby.setHostReady(true)
    expect(lobby.ready('player2', 'connection-a')).toBe(false)
    expect(lobby.connected('player3', 'unknown')).toBe(false)
    expect(lobby.connected('player2', 'connection-a')).toBe(true)
    expect(lobby.ready('player2', 'connection-a')).toBe(true)
    expect(lobby.canResume()).toBe(false)
    expect(lobby.connected('player4', 'connection-a')).toBe(false)
    expect(lobby.connected('player4', 'connection-b')).toBe(true)
    expect(lobby.ready('player4', 'connection-b')).toBe(true)
    expect(lobby.canResume()).toBe(true)
    expect(lobby.disconnected('player2', 'stale-connection')).toBe(false)
    expect(lobby.disconnected('player2', 'connection-a')).toBe(true)
    expect(lobby.canResume()).toBe(false)
    expect(lobby.waitingFor()).toEqual(['player2'])
    expect(lobby.connected('player2', 'new-connection')).toBe(true)
    expect(lobby.ready('player2', 'connection-a')).toBe(false)
    expect(lobby.canResume()).toBe(false)
    expect(lobby.releaseSeat('player2')).toBe(true)
    expect(lobby.canResume()).toBe(true)
  })
})

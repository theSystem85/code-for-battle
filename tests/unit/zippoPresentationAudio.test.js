import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  gameState: { humanPlayer: 'player1', multiplayerSession: null },
  applyMapAction: vi.fn(), broadcastGameCommand: vi.fn(), playZippoFireCue: vi.fn()
}))
vi.mock('../../src/gameState.js', () => ({ gameState: mocks.gameState }))
vi.mock('../../src/network/commandBroadcast.js', () => ({ broadcastGameCommand: mocks.broadcastGameCommand }))
vi.mock('../../src/ui/mapActions/mapActionCommands.js', () => ({ applyMapAction: mocks.applyMapAction }))
vi.mock('../../src/audio/fireAudio.js', () => ({ playZippoFireCue: mocks.playZippoFireCue }))

import { dispatchMapAction } from '../../src/ui/mapActions/mapActionDispatch.js'

const flush = () => vi.dynamicImportSettled()

beforeEach(() => {
  vi.clearAllMocks()
  mocks.gameState.multiplayerSession = null
})

describe('Zippo local decorative confirmation', () => {
  it('[U09843] plays on local accepted action, not rejected or guest-only request', async() => {
    const payload = { action: 'flameCarpet' }
    mocks.applyMapAction.mockReturnValue(false)
    expect(dispatchMapAction(payload, {})).toBe(false)
    await flush()
    expect(mocks.playZippoFireCue).not.toHaveBeenCalled()
    expect(mocks.broadcastGameCommand).not.toHaveBeenCalled()
    mocks.applyMapAction.mockReturnValue(true)
    expect(dispatchMapAction(payload, {})).toBe(true)
    await flush()
    expect(mocks.playZippoFireCue).toHaveBeenCalledOnce()
    expect(mocks.broadcastGameCommand).toHaveBeenCalledOnce()
    mocks.gameState.multiplayerSession = { isRemote: true, localRole: 'guest' }
    expect(dispatchMapAction(payload, {})).toBe(true)
    await flush()
    expect(mocks.playZippoFireCue).toHaveBeenCalledOnce()
    expect(mocks.broadcastGameCommand).toHaveBeenCalledTimes(2)
  })
})

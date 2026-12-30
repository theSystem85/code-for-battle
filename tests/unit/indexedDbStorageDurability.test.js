import { describe, expect, it, vi } from 'vitest'
import * as saveGameModule from '../../src/saveGame.js'

describe('indexedDb save durability', () => {
  it('[U99001] saveGame awaits the per-key durable write chain before returning', async() => {
    const storage = await import('../../src/storage/indexedDbStorage.js')
    const waitSpy = vi.spyOn(storage, 'waitForStoredItemWrite').mockResolvedValue()
    const verifySpy = vi.spyOn(storage, 'verifyStoredItemPersisted').mockResolvedValue(true)
    vi.spyOn(storage, 'persistsToIndexedDb').mockReturnValue(true)
    const { gameState } = await import('../../src/gameState.js')
    const oldStarted = gameState.gameStarted
    gameState.gameStarted = true
    try {
      await saveGameModule.saveGame('Durable browser wait')
      expect(waitSpy).toHaveBeenCalledWith('rts_save_Durable browser wait')
      expect(verifySpy).toHaveBeenCalledWith('rts_save_Durable browser wait')
    } finally {
      gameState.gameStarted = oldStarted
      waitSpy.mockRestore()
      verifySpy.mockRestore()
      saveGameModule.deleteGame('Durable browser wait')
    }
  })
})

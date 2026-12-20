import { describe, expect, it, vi } from 'vitest'

vi.mock('../../src/sound.js', () => ({ playSound: vi.fn() }))
vi.mock('../../src/ui/notifications.js', () => ({ showNotification: vi.fn() }))
import { playSound } from '../../src/sound.js'
import { showNotification } from '../../src/ui/notifications.js'
import { notifyCrewlessCapacity } from '../../src/audio/crewlessCapacityCue.js'

describe('crewless capacity notification', () => {
  it('[U07608] announces an offline event to its owner only and throttles clustered transitions', () => {
    const state = { gameStarted: true, humanPlayer: 'player1' }
    expect(notifyCrewlessCapacity(state, 'player2', 1000)).toBe(false)
    expect(notifyCrewlessCapacity(state, 'player', 1000)).toBe(true)
    expect(notifyCrewlessCapacity(state, 'player1', 1400)).toBe(false)
    expect(showNotification).toHaveBeenCalledOnce()
    expect(showNotification).toHaveBeenCalledWith(expect.stringContaining('Build another AI Center'), 6500)
    expect(playSound).toHaveBeenCalledWith('aiCenterCapacityReached', 1, 0, true)
    expect(notifyCrewlessCapacity(state, 'player1', 9000)).toBe(true)
  })
})

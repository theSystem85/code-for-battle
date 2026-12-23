import { beforeEach, describe, expect, it, vi } from 'vitest'

const audio = vi.hoisted(() => ({
  playFixedPositionalSound: vi.fn(async() => ({
    source: { stop: vi.fn() },
    gainNode: { gain: { value: 1 } },
    panner: { pan: { value: 0 } }
  })),
  playFixedSound: vi.fn(),
  playFixedLoop: vi.fn(async() => ({ source: { stop: vi.fn() }, gainNode: { gain: { value: 1 } } })),
  updateFixedGain: vi.fn(),
  updateFixedPositionalGain: vi.fn(),
  stopFixedSound: vi.fn(),
  resetters: []
}))

vi.mock('../../src/sound.js', () => ({
  playFixedPositionalSound: audio.playFixedPositionalSound,
  playFixedSound: audio.playFixedSound,
  playFixedLoop: audio.playFixedLoop,
  updateFixedGain: audio.updateFixedGain,
  updateFixedPositionalGain: audio.updateFixedPositionalGain,
  stopFixedSound: audio.stopFixedSound,
  onAudioSessionReset: listener => {
    audio.resetters.push(listener)
    return () => {}
  }
}))

vi.mock('../../src/utils/headlessAudioMute.js', () => ({
  isHeadlessAudioMuted: () => false
}))

const gameRandom = vi.hoisted(() => vi.fn(() => 0.2))
vi.mock('../../src/utils/gameRandom.js', () => ({ gameRandom }))

import { playFireEngineReady, playZippoReady, playZippoFireCue, resetFireAudio, syncFireAudio, visibleFireTileCount, fireAmbientTargetGain } from '../../src/audio/fireAudio.js'

function fire(x, y) {
  return { x, y, age: 1 }
}

async function flush() {
  for (let i = 0; i < 8; i += 1) await new Promise(resolve => setTimeout(resolve, 0))
}

beforeEach(async() => {
  await import('../../src/sound.js')
  audio.playFixedPositionalSound.mockClear()
  audio.playFixedSound.mockClear()
  audio.playFixedLoop.mockClear()
  audio.updateFixedGain.mockClear()
  document.getElementById('gameCanvas')?.remove()
  const canvas = document.createElement('canvas')
  canvas.id = 'gameCanvas'
  canvas.width = 320
  canvas.height = 320
  document.body.appendChild(canvas)
  audio.updateFixedPositionalGain.mockClear()
  audio.stopFixedSound.mockClear()
  gameRandom.mockClear()
  resetFireAudio()
})

describe('Fire audio', () => {
  it('[U07237] keeps one shared fire bed and the nearest hoses without simulation randomness', async() => {
    const fires = [fire(0, 0), fire(2, 0), fire(30, 30), fire(1, 1), fire(3, 0)]
    const engines = [
      { id: 'near', type: 'fireEngine', health: 40, extinguishing: { x: 1, y: 1 }, x: 32, y: 32, owner: 'player1' },
      { id: 'mid', type: 'fireEngine', health: 40, extinguishing: { x: 2, y: 1 }, x: 96, y: 32, owner: 'player1' },
      { id: 'far', type: 'fireEngine', health: 40, extinguishing: { x: 8, y: 8 }, x: 800, y: 800, owner: 'player1' }
    ]
    const state = { fires, scrollOffset: { x: 0, y: 0 }, shadowOfWarEnabled: false, humanPlayer: 'player1' }
    syncFireAudio(engines, state, [])
    await flush()
    const started = audio.playFixedPositionalSound.mock.calls.map(call => call[0])
    expect(audio.playFixedLoop).toHaveBeenCalledOnce()
    expect(audio.playFixedLoop.mock.calls[0][0]).toBe('zippoFireAmbience')
    expect(started.filter(name => name === 'fireHoseLoop')).toHaveLength(2)
    expect(started).not.toContain(undefined)
    expect(gameRandom).not.toHaveBeenCalled()
    syncFireAudio(engines, state, [])
    await flush()
    expect(audio.playFixedPositionalSound).toHaveBeenCalledTimes(2)
    expect(audio.playFixedLoop).toHaveBeenCalledOnce()
    expect(audio.updateFixedPositionalGain).toHaveBeenCalled()
  })

  it('[U07238] silences an enemy fire hidden by the fog of war', async() => {
    const state = {
      fires: [fire(1, 1)],
      scrollOffset: { x: 0, y: 0 },
      shadowOfWarEnabled: true,
      humanPlayer: 'player1',
      visibilityMap: [[{ visible: false }, { visible: false }], [{ visible: false }, { visible: false }]],
      mapGrid: [[{}, {}], [{}, {}]]
    }
    const grid = [[{}, { building: { owner: 'enemy1' } }], [{}, {}]]
    syncFireAudio([], state, grid)
    await flush()
    expect(audio.playFixedPositionalSound).not.toHaveBeenCalled()
    expect(audio.playFixedLoop).not.toHaveBeenCalled()
  })

  it('[U07239] plays the ready line once inside its cooldown', async() => {
    const now = vi.spyOn(performance, 'now')
    now.mockReturnValue(1000)
    playFireEngineReady()
    playFireEngineReady()
    await flush()
    now.mockReturnValue(6000)
    playFireEngineReady()
    await flush()
    expect(audio.playFixedSound).toHaveBeenCalledTimes(2)
    expect(audio.playFixedSound).toHaveBeenCalledWith('fireEngineReady', 0.85)
    expect(gameRandom).not.toHaveBeenCalled()
    now.mockRestore()
  })

  it('[U09840] counts visible ordinary and lit terrain markers once, scales one loop and fades when clear', async() => {
    const grid = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({})))
    grid[4][4].fire = true
    const state = {
      fires: [fire(4, 4), fire(5, 5), fire(30, 30)],
      oilTrails: [{ x: 1, y: 1, litAt: 0 }, { x: 4, y: 4, litAt: 2 }, { x: 0, y: 1, litAt: null }],
      scrollOffset: { x: 0, y: 0 }, shadowOfWarEnabled: false, humanPlayer: 'player1'
    }
    const canvas = document.getElementById('gameCanvas')
    expect(visibleFireTileCount(state, grid, canvas)).toBe(3)
    expect(fireAmbientTargetGain(1)).toBeLessThan(fireAmbientTargetGain(3))
    expect(fireAmbientTargetGain(1000)).toBeLessThanOrEqual(0.28)
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    syncFireAudio([], state, grid)
    await flush()
    expect(audio.playFixedLoop).toHaveBeenCalledOnce()
    expect(audio.playFixedPositionalSound).not.toHaveBeenCalled()
    now.mockReturnValue(1800)
    syncFireAudio([], state, grid)
    const sustainedGain = audio.updateFixedGain.mock.calls.at(-1)[1]
    expect(sustainedGain).toBeGreaterThan(0.1)
    state.fires = []
    state.oilTrails = []
    now.mockReturnValue(1900)
    syncFireAudio([], state, grid)
    expect(audio.updateFixedGain.mock.calls.at(-1)[1]).toBeLessThan(sustainedGain)
    expect(audio.stopFixedSound).not.toHaveBeenCalled()
    now.mockReturnValue(2900)
    syncFireAudio([], state, grid)
    expect(audio.stopFixedSound).toHaveBeenCalledOnce()
    expect(gameRandom).not.toHaveBeenCalled()
    now.mockRestore()
  })

  it('[U09845] excludes expired lit markers before the authoritative sweep', () => {
    const state = {
      simulationTime: 100,
      oilTrails: [{ x: 1, y: 1, litAt: 0, expiresAt: 100 }, { x: 2, y: 1, litAt: 0, expiresAt: 101 }],
      shadowOfWarEnabled: false, scrollOffset: { x: 0, y: 0 }
    }
    expect(visibleFireTileCount(state, [], document.getElementById('gameCanvas'))).toBe(1)
    state.simulationTime = 101
    expect(visibleFireTileCount(state, [], document.getElementById('gameCanvas'))).toBe(0)
  })

  it('[U09841] keeps hidden markers silent and throttles local decorative cues', async() => {
    const state = {
      oilTrails: [{ x: 1, y: 1, litAt: 0 }], scrollOffset: { x: 0, y: 0 },
      shadowOfWarEnabled: true, humanPlayer: 'player1',
      visibilityMap: [[{ visible: false }, { visible: false }], [{ visible: false }, { visible: false }]],
      mapGrid: [[{}, {}], [{}, {}]]
    }
    syncFireAudio([], state, state.mapGrid)
    await flush()
    expect(audio.playFixedPositionalSound).not.toHaveBeenCalled()
    expect(audio.playFixedLoop).not.toHaveBeenCalled()
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    playZippoReady()
    playZippoReady()
    playZippoFireCue()
    playZippoFireCue()
    await flush()
    expect(audio.playFixedSound.mock.calls).toEqual([['zippoReady', 0.85], ['zippoFireCue', 0.58]])
    expect(gameRandom).not.toHaveBeenCalled()
    now.mockRestore()
  })

})

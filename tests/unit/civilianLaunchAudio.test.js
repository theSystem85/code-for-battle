import { describe, expect, it, vi } from 'vitest'

vi.mock('../../src/sound.js', () => ({ playFixedPositionalSound: vi.fn(), stopFixedSound: vi.fn() }))
vi.mock('../../src/benchmark/tutorialGuard.js', () => ({ benchmarkBlocksTutorial: () => false }))

import { createCivilianLaunchAudio } from '../../src/audio/civilianLaunchAudio.js'

const flush = () => Promise.resolve()

describe('civilian launch artwork audio', () => {
  it('[U13120] plays each scripted phase just once, with separate return cues', async() => {
    const play = vi.fn().mockResolvedValue({ id: 1 }), stop = vi.fn()
    const audio = createCivilianLaunchAudio({ play, stop })
    audio.cue('departure', 100, 200)
    audio.cue('departure', 100, 200)
    await flush()
    audio.cue('booster', 100, 200)
    await flush()
    audio.cue('ship', 100, 200)
    await flush()
    expect(play.mock.calls).toEqual([['civilianLaunch', 100, 200, .86], ['civilianLanding', 100, 200, .86], ['civilianLanding', 100, 200, .86]])
    expect(stop).toHaveBeenCalledTimes(2)
  })
  it('[U13121] cancels a late decode after stop or replay', async() => {
    let finish
    const play = vi.fn(() => new Promise(resolve => { finish = resolve })), stop = vi.fn()
    const audio = createCivilianLaunchAudio({ play, stop })
    audio.cue('departure', 10, 20)
    audio.clear()
    const handle = { id: 'late' }
    finish(handle)
    await flush()
    expect(stop).toHaveBeenCalledWith(handle)
    audio.cue('departure', 10, 20)
    expect(play).toHaveBeenCalledTimes(2)
  })
  it('[U13122] suppresses preview audio for benchmark and invalid phase coordinates', () => {
    const play = vi.fn(), stop = vi.fn()
    const audio = createCivilianLaunchAudio({ play, stop, muted: () => true })
    audio.cue('departure', 10, 20)
    audio.cue('other', 10, 20)
    audio.cue('ship', NaN, 20)
    expect(play).not.toHaveBeenCalled()
  })
})

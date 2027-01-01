import { describe, expect, it, vi, beforeEach } from 'vitest'

const audio = vi.hoisted(() => ({
  volume: 1, reset: null, change: null, loop: vi.fn(), one: vi.fn(), stop: vi.fn(), gain: vi.fn()
}))
vi.mock('../../src/sound.js', () => ({
  getEffectsVolume: () => audio.volume,
  onAudioSessionReset: cb => { audio.reset = cb },
  onAudioVolumeChange: cb => { audio.change = cb },
  playFixedLoop: audio.loop,
  playFixedSound: audio.one,
  stopFixedSound: audio.stop,
  updateFixedGain: audio.gain
}))
import { startPerkResearchAudio, stopPerkResearchAudio, completePerkResearchAudio } from '../../src/audio/perkResearchAudio.js'
import { isLicensedPerkBuild, resolvePerkCuePath, LICENSED_MEDIA_ENDPOINT } from '../../src/audio/licensedDevMedia.js'

const flush = () => Promise.resolve()
describe('local perk research audio', () => {
  beforeEach(() => {
    stopPerkResearchAudio()
    vi.clearAllMocks()
    audio.volume = 1
    audio.loop.mockResolvedValue({ source: {} })
    audio.one.mockResolvedValue({})
  })
  it('[U99930] starts one quiet loop and stops on reset', async() => {
    startPerkResearchAudio()
    startPerkResearchAudio()
    await flush()
    expect(audio.loop).toHaveBeenCalledTimes(1)
    expect(audio.loop.mock.calls[0].slice(0, 2)).toEqual(['perkResearchLoop', 0.30])
    audio.reset()
    expect(audio.stop).toHaveBeenCalledTimes(1)
  })
  it('[U05229] a cancellation during decode cannot start a stale loop', async() => {
    let finish
    audio.loop.mockReturnValue(new Promise(resolve => { finish = resolve }))
    startPerkResearchAudio()
    const guard = audio.loop.mock.calls[0][2]
    stopPerkResearchAudio()
    expect(guard()).toBe(false)
    finish({ source: {} })
    await flush()
    expect(audio.stop).toHaveBeenCalledTimes(1)
  })
  it('[U05230] mute stops the loop and does not play completion, unmute restarts an active hold', async() => {
    startPerkResearchAudio()
    await flush()
    audio.volume = 0
    audio.change()
    expect(audio.stop).toHaveBeenCalledTimes(1)
    audio.volume = 1
    audio.change()
    await flush()
    expect(audio.loop).toHaveBeenCalledTimes(2)
    audio.volume = 0
    completePerkResearchAudio()
    expect(audio.one).not.toHaveBeenCalled()
  })
  it('[U99933] completion stops the loop and emits a separate one-shot', async() => {
    startPerkResearchAudio()
    await flush()
    completePerkResearchAudio()
    expect(audio.stop).toHaveBeenCalledTimes(1)
    expect(audio.one.mock.calls[0].slice(0, 2)).toEqual(['perkResearchComplete', .60])
    expect(audio.one.mock.calls[0][2]()).toBe(true)
  })
  it('[U99934] keeps licensed cues separately gated to ready Dev and resolves local fallback or explicit opt-in', () => {
    const env = { CONTEXT: 'branch-deploy', BRANCH: 'dev', CFB_DEV_LICENSED_MEDIA_READY: '1' }
    expect(isLicensedPerkBuild(env)).toBe(false)
    expect(isLicensedPerkBuild({ ...env, CFB_DEV_LICENSED_PERK_READY: '1' })).toBe(true)
    expect(resolvePerkCuePath('perkResearchLoop.wav', false, false)).toBe('sound/perkResearchLoop.wav')
    expect(resolvePerkCuePath('perkResearchLoop.wav', false, true)).toBe(LICENSED_MEDIA_ENDPOINT + '?asset=perkResearchLoop.wav')
    expect(resolvePerkCuePath('perkResearchLoop.wav', true, true)).toBe('sound/perkResearchLoop.wav')
    expect(resolvePerkCuePath('../unknown.wav', false, true)).toBeNull()
  })
})

import { afterEach, expect, it, vi } from 'vitest'

// FEAT-beb962fd14f443d5bfc78eb710d7019d: local status voice gates. All
// speech is mocked; no real audio, network or game state is involved.
const mocks = vi.hoisted(() => ({
  getMasterVolume: vi.fn(() => 0.8),
  isHeadlessAudioMuted: vi.fn(() => false),
  readFromStorage: vi.fn(() => ({ speechEnabled: true, selectedVoice: null }))
}))

vi.mock('../../src/sound.js', () => ({ getMasterVolume: mocks.getMasterVolume }))
vi.mock('../../src/utils/headlessAudioMute.js', () => ({ isHeadlessAudioMuted: mocks.isHeadlessAudioMuted }))
vi.mock('../../src/ui/tutorialSystem/storage.js', () => ({ readFromStorage: mocks.readFromStorage }))

import { speakOrdinaryStatusNotice } from '../../src/audio/ordinaryStatusVoice.js'

const MESSAGE = 'I’m leaking oil!'

class FakeUtterance {
  constructor(text) {
    this.text = text
    this.lang = ''
    this.volume = 1
    this.voice = null
  }
}

function installSpeech(voices = [{ name: 'Default', lang: 'en-US', localService: true }]) {
  const spoken = []
  const synth = {
    spoken,
    speak: vi.fn(utterance => spoken.push(utterance)),
    cancel: vi.fn(),
    getVoices: () => voices
  }
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true, writable: true })
  // The module resolves the bare constructor on the global scope; expose it
  // on both window and globalThis so the lookup works in every environment.
  globalThis.SpeechSynthesisUtterance = FakeUtterance
  window.SpeechSynthesisUtterance = FakeUtterance
  return synth
}

afterEach(() => {
  delete window.speechSynthesis
  delete globalThis.SpeechSynthesisUtterance
  delete window.SpeechSynthesisUtterance
  vi.clearAllMocks()
  mocks.getMasterVolume.mockReturnValue(0.8)
  mocks.isHeadlessAudioMuted.mockReturnValue(false)
  mocks.readFromStorage.mockReturnValue({ speechEnabled: true, selectedVoice: null })
})

it('[U11270] speaks the notice once with the English lang and the current master volume', () => {
  const synth = installSpeech()
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(true)
  expect(synth.cancel).not.toHaveBeenCalled()
  expect(synth.speak).toHaveBeenCalledTimes(1)
  const [utterance] = synth.spoken
  expect(utterance.text).toBe(MESSAGE)
  expect(utterance.lang).toBe('en-US')
  expect(utterance.volume).toBe(0.8)
  expect(mocks.readFromStorage).toHaveBeenCalledWith('rts_tutorial_settings', expect.any(Object))
})

it('[U11271] stays silent when the player’s existing voice toggle is off', () => {
  const synth = installSpeech()
  mocks.readFromStorage.mockReturnValue({ speechEnabled: false, selectedVoice: null })
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(false)
  expect(synth.speak).not.toHaveBeenCalled()
  expect(synth.cancel).not.toHaveBeenCalled()
})

it('[U11272] stays silent at zero master volume and follows the slider level', () => {
  const synth = installSpeech()
  mocks.getMasterVolume.mockReturnValue(0)
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(false)
  expect(synth.speak).not.toHaveBeenCalled()
  mocks.getMasterVolume.mockReturnValue(1)
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(true)
  expect(synth.spoken[0].volume).toBe(1)
})

it('[U11273] stays silent in headless automation like the tutorial narration', () => {
  const synth = installSpeech()
  mocks.isHeadlessAudioMuted.mockReturnValue(true)
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(false)
  expect(synth.speak).not.toHaveBeenCalled()
})

it('[U11274] degrades quietly without speech synthesis support or text', () => {
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(false)
  const synth = installSpeech()
  delete globalThis.SpeechSynthesisUtterance
  delete window.SpeechSynthesisUtterance
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(false)
  expect(synth.speak).not.toHaveBeenCalled()
  globalThis.SpeechSynthesisUtterance = FakeUtterance
  window.SpeechSynthesisUtterance = FakeUtterance
  delete window.speechSynthesis
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(false)
  expect(speakOrdinaryStatusNotice('')).toBe(false)
  expect(speakOrdinaryStatusNotice(null)).toBe(false)
})

it('[U11275] applies the stored voice selection and ignores a stale index', () => {
  const synth = installSpeech([{ name: 'First', lang: 'en-US', localService: true }, { name: 'Second', lang: 'en-GB', localService: true }])
  mocks.readFromStorage.mockReturnValue({ speechEnabled: true, selectedVoice: 1 })
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(true)
  expect(synth.spoken[0].voice.name).toBe('Second')
  mocks.readFromStorage.mockReturnValue({ speechEnabled: true, selectedVoice: 9 })
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(true)
  expect(synth.spoken[1].voice.name).toBe('First')
})


it('[U11278] never uses a remote or unidentified voice and keeps the text notice silent when no local English voice exists', () => {
  const synth = installSpeech([{ name: 'Remote', lang: 'en-US', localService: false }, { name: 'Unknown', lang: 'en-US' }])
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(false)
  expect(synth.speak).not.toHaveBeenCalled()
  const local = installSpeech([{ name: 'Remote', lang: 'en-US', localService: false }, { name: 'Local', lang: 'en-GB', localService: true }])
  mocks.readFromStorage.mockReturnValue({ speechEnabled: true, selectedVoice: 0 })
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(true)
  expect(local.spoken[0].voice.name).toBe('Local')
})

it('[U11279] does not interrupt or queue behind existing narration', () => {
  const synth = installSpeech()
  synth.speaking = true
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(false)
  synth.speaking = false
  synth.pending = true
  expect(speakOrdinaryStatusNotice(MESSAGE)).toBe(false)
  expect(synth.speak).not.toHaveBeenCalled()
  expect(synth.cancel).not.toHaveBeenCalled()
})

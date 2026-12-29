import { describe, it, expect, beforeEach } from 'vitest'

import '../setup.js'
import { speakAiaCommentary, resetAiaSpeechState } from '../../src/aia/aiaSpeech.js'

class FakeUtterance {
  constructor(text) {
    this.text = text
  }
}

function makeSynth({ voices = [{ localService: true, lang: 'en-US', name: 'Local English' }] } = {}) {
  return {
    spoken: [],
    cancelCount: 0,
    speaking: false,
    pending: false,
    speak(utterance) {
      this.spoken.push(utterance)
      this.speaking = true
    },
    cancel() {
      this.cancelCount += 1
      this.speaking = false
    },
    getVoices() {
      return voices
    }
  }
}

const baseOptions = {
  isMuted: () => false,
  getVolume: () => 0.8
}

describe('AIA narration (TTS)', () => {
  beforeEach(() => {
    resetAiaSpeechState()
  })

  it('[U11466] speaks a commentary entry through the injected synth', () => {
    const synth = makeSynth()
    const ok = speakAiaCommentary('Your economy is stable.', {
      ...baseOptions,
      synth,
      utteranceCtor: FakeUtterance,
      entryId: 'entry-1',
      ttsEnabled: true
    })
    expect(ok).toBe(true)
    expect(synth.spoken).toHaveLength(1)
    expect(synth.spoken[0].text).toBe('Your economy is stable.')
    expect(synth.spoken[0].lang).toBe('en-US')
    expect(synth.spoken[0].volume).toBe(0.8)
    expect(synth.spoken[0].voice?.name).toBe('Local English')
  })

  it('[U11467] honours the AIA TTS toggle, mute and zero volume', () => {
    const synth = makeSynth()
    expect(speakAiaCommentary('hi', { ...baseOptions, synth, utteranceCtor: FakeUtterance, ttsEnabled: false })).toBe(false)
    expect(speakAiaCommentary('hi', { ...baseOptions, synth, utteranceCtor: FakeUtterance, isMuted: () => true })).toBe(false)
    expect(speakAiaCommentary('hi', { ...baseOptions, synth, utteranceCtor: FakeUtterance, getVolume: () => 0 })).toBe(false)
    expect(synth.spoken).toHaveLength(0)
  })

  it('[U11468] never narrates the same entry twice', () => {
    const synth = makeSynth()
    const options = { ...baseOptions, synth, utteranceCtor: FakeUtterance, entryId: 'entry-dup', ttsEnabled: true }
    expect(speakAiaCommentary('Same line.', options)).toBe(true)
    expect(speakAiaCommentary('Same line.', options)).toBe(false)
    expect(synth.spoken).toHaveLength(1)
    // A different entry may still speak.
    expect(speakAiaCommentary('Same line.', { ...options, entryId: 'entry-other' })).toBe(true)
    expect(synth.spoken).toHaveLength(2)
  })

  it('[U11469] replaces a stale utterance instead of piling up narration', () => {
    const synth = makeSynth()
    const options = { ...baseOptions, synth, utteranceCtor: FakeUtterance, ttsEnabled: true }
    speakAiaCommentary('Old commentary.', { ...options, entryId: 'old' })
    expect(synth.speaking).toBe(true)
    const ok = speakAiaCommentary('New commentary.', { ...options, entryId: 'new' })
    expect(ok).toBe(true)
    expect(synth.cancelCount).toBe(1)
    expect(synth.spoken).toHaveLength(2)
    expect(synth.spoken[1].text).toBe('New commentary.')
  })

  it('[U11470] refuses speech if no explicitly local English voice exists', () => {
    const synth = makeSynth({ voices: [] })
    const ok = speakAiaCommentary('Voiceless readout.', {
      ...baseOptions,
      synth,
      utteranceCtor: FakeUtterance,
      entryId: 'voiceless'
    })
    expect(ok).toBe(false)
    expect(synth.spoken).toHaveLength(0)
  })

  it('[U11471] refuses empty text and missing synths', () => {
    expect(speakAiaCommentary('', { ...baseOptions, synth: makeSynth(), utteranceCtor: FakeUtterance })).toBe(false)
    expect(speakAiaCommentary('text', { ...baseOptions, synth: null, utteranceCtor: FakeUtterance })).toBe(false)
    expect(speakAiaCommentary('text', { ...baseOptions, synth: makeSynth() })).toBe(false)
  })
})

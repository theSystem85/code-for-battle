// AIA narration (TTS) with duplicate and stale-utterance protection.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// Uses the browser speechSynthesis engine (the same local engine the
// tutorial/ordinary-status narration falls back to). Honours the existing
// effective effects/master volume (sidebar Volume and balance/mute) and the headless automation
// mute gate. AIA narration never uses remote synthesis services: only local
// English voices are selected, exactly like the existing ordinary status
// voice. Duplicate narration of the same commentary entry is skipped, and a
// newer commentary replaces a still-playing older AIA utterance so stale
// lines never pile up.

import { isHeadlessAudioMuted } from '../utils/headlessAudioMute.js'
import { getEffectsVolume, onAudioVolumeChange } from '../sound.js'
import { readFromStorage } from '../ui/tutorialSystem/storage.js'
import { DEFAULT_SETTINGS, TUTORIAL_SETTINGS_KEY } from '../ui/tutorialSystem/constants.js'

const state = {
  lastSpokenEntryId: null,
  activeUtterance: null,
  activeToken: 0,
  synth: null
}

/** Test helper: forget spoken history and active utterance tracking. */
export function stopAiaSpeech() {
  if (state.activeUtterance && state.synth) {
    try { state.synth.cancel?.() } catch { /* local browser speech unavailable */ }
  }
  state.activeUtterance = null
  state.synth = null
  state.activeToken++
}
onAudioVolumeChange(() => { if (getEffectsVolume() <= 0) stopAiaSpeech() })

export function resetAiaSpeechState() {
  stopAiaSpeech()
  state.lastSpokenEntryId = null
}

function pickLocalEnglishVoice(synth) {
  const isLocalEnglish = voice => voice?.localService === true && /^en(?:[-_]|$)/i.test(voice.lang || '')
  const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : []
  // Reuse the player's existing tutorial voice choice when it is a valid
  // local English voice; never pick a voice backed by a remote service.
  const tutorial = readFromStorage(TUTORIAL_SETTINGS_KEY, DEFAULT_SETTINGS)
  const selected = Number.isInteger(tutorial?.selectedVoice) ? voices[tutorial.selectedVoice] : null
  if (isLocalEnglish(selected)) return selected
  return voices.find(isLocalEnglish) || null
}

/**
 * Speak one AIA commentary entry.
 *
 * @param {string} text commentary text
 * @param {object} options
 * @param {string} options.entryId stable id of the commentary entry
 * @param {boolean} options.ttsEnabled AIA TTS toggle
 * @param {object} [options.synth] injectable speechSynthesis (tests)
 * @param {() => number} [options.getVolume] injectable master volume (tests)
 * @param {() => boolean} [options.isMuted] injectable headless-mute (tests)
 * @returns {boolean} true when an utterance was actually queued
 */
export function speakAiaCommentary(text, options = {}) {
  if (typeof text !== 'string' || !text.trim()) return false
  if (options.ttsEnabled === false) return false
  const synth = options.synth !== undefined ? options.synth : (typeof window !== 'undefined' ? window.speechSynthesis : null)
  const UtteranceCtor = options.utteranceCtor ||
    (typeof SpeechSynthesisUtterance !== 'undefined' ? SpeechSynthesisUtterance : null)
  if (!synth || typeof synth.speak !== 'function' || !UtteranceCtor) return false
  const isMuted = options.isMuted || isHeadlessAudioMuted
  if (isMuted()) return false
  const getVolume = options.getVolume || getEffectsVolume
  const volume = Number(getVolume())
  if (!(volume > 0)) return false

  // Duplicate narration guard: the same commentary entry is never spoken twice.
  const entryId = options.entryId || null
  if (entryId && state.lastSpokenEntryId === entryId) return false

  const utterance = new UtteranceCtor(text)
  utterance.lang = 'en-US'
  utterance.volume = Math.min(1, volume)
  const voice = pickLocalEnglishVoice(synth)
  if (!voice) return false
  utterance.voice = voice

  const token = ++state.activeToken
  utterance.onend = () => {
    if (state.activeToken === token && state.activeUtterance === utterance) state.activeUtterance = null
  }
  utterance.onerror = utterance.onend

  // Stale-utterance guard: a newer AIA line replaces an older one that is
  // still speaking instead of queueing behind it.
  try {
    if (state.activeUtterance && state.synth === synth) {
      if (typeof synth.cancel === 'function') synth.cancel()
    } else if (synth.speaking || synth.pending) return false // don't cancel other narration
    state.activeUtterance = utterance
    state.synth = synth
    synth.speak(utterance)
    if (entryId) state.lastSpokenEntryId = entryId
    return true
  } catch (err) {
    window.logger?.warn?.('[AIA] Narration failed:', err)
    return false
  }
}

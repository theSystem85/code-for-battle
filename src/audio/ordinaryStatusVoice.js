// FEAT-beb962fd14f443d5bfc78eb710d7019d (partial): short English status
// voice for the own ordinary maintenance notice. Local browser speech
// synthesis only — no audio file, no network call, no game-state or
// simulation change. Reuses the player's existing local TTS preferences
// (the “Enable tutorial voice” toggle and voice selection stored under
// rts_tutorial_settings) and the master volume / benchmark mute as the
// audio preference. Headless automation stays silent through the same
// isHeadlessAudioMuted() gate as the tutorial narration (spec 027).
import { readFromStorage } from '../ui/tutorialSystem/storage.js'
import { DEFAULT_SETTINGS, TUTORIAL_SETTINGS_KEY } from '../ui/tutorialSystem/constants.js'
import { isHeadlessAudioMuted } from '../utils/headlessAudioMute.js'
import { getMasterVolume } from '../sound.js'

// Speaks one short status line with the local browser voice. Returns true
// only when an utterance was actually queued. Never throws: a failing voice
// must not affect the text notice that triggered it.
export function speakOrdinaryStatusNotice(text) {
  if (typeof text !== 'string' || !text) return false
  if (typeof window === 'undefined') return false
  const synth = window.speechSynthesis
  if (!synth || typeof synth.speak !== 'function' || typeof SpeechSynthesisUtterance === 'undefined') return false
  // Same automation guard the tutorial narration uses.
  if (isHeadlessAudioMuted()) return false
  // The player's existing voice toggle; the stored default is on, exactly
  // like the tutorial's own speech default.
  const settings = readFromStorage(TUTORIAL_SETTINGS_KEY, DEFAULT_SETTINGS)
  if (!settings.speechEnabled) return false
  // Master volume (0 = muted, and benchmark mute already reports 0) scales
  // the utterance, so the sidebar Volume slider and mute silence the voice.
  const volume = getMasterVolume()
  if (!(volume > 0)) return false
  try {
    // Never choose a default voice that may use a remote synthesis service,
    // and never cancel unrelated narration or build up a backlog of alerts.
    if (synth.speaking || synth.pending) return false
    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : []
    const isLocalEnglish = voice => voice?.localService === true && /^en(?:[-_]|$)/i.test(voice.lang || '')
    const selected = Number.isInteger(settings.selectedVoice) ? voices[settings.selectedVoice] : null
    const voice = isLocalEnglish(selected) ? selected : voices.find(isLocalEnglish)
    if (!voice) return false
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-US'
    utterance.volume = Math.min(1, volume)
    utterance.voice = voice
    synth.speak(utterance)
    return true
  } catch (err) {
    window.logger?.warn?.('Ordinary status voice failed:', err)
    return false
  }
}

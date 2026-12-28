import { language } from './englishCommands.js'

export const recognitionType = () => import.meta.env.CFB_BUNDLED
  ? undefined
  : window.SpeechRecognition || window.webkitSpeechRecognition

// A dictation must never also reach the live command listener.
let releaseCurrent
export function openRecognition(Recognition, continuous, release, locale = language) {
  releaseCurrent?.()
  const session = new Recognition()
  session.lang = locale
  session.continuous = continuous
  session.interimResults = false
  releaseCurrent = release
  return session
}

export function abortRecognition(session) {
  if (!session) return
  releaseCurrent = null
  session.onend = session.onresult = session.onerror = session.onstart = null
  try { session.abort() } catch { /* Already ended. */ }
}

export function stopCurrentRecognition() {
  releaseCurrent?.()
}

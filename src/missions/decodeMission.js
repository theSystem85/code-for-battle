import { decodeText, unpackBytes } from '../saveEnvelope.js'

// Vite inlines these in both web and native builds. No network or async
// initialization is needed by the mission list or synchronous loadGame.
export function decodeMission(url) {
  const binary = globalThis.atob(url.slice(url.indexOf(',') + 1))
  const mission = JSON.parse(decodeText(unpackBytes(Uint8Array.from(binary, char => char.charCodeAt(0)))))
  if (!mission.id || typeof mission.state !== 'string') throw new Error('Invalid mission')
  return Object.assign(mission, { fileSizeBytes: binary.length })
}

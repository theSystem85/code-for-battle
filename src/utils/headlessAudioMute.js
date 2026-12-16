// IMP-1aa9c0d25ade41f6993ae9f5cc45f379 — headed automation is silent too.
export function isHeadlessAudioMuted() {
  if (import.meta.env?.VITE_HEADLESS_E2E_MUTE_AUDIO === '1') return true
  if (typeof globalThis.__PLAYWRIGHT_MUTE_AUDIO__ === 'boolean') return globalThis.__PLAYWRIGHT_MUTE_AUDIO__
  if (globalThis.navigator?.webdriver === true) return true
  const search = globalThis.location?.search
  return Boolean(search && /[?&](heavyBattle|e2eIosBenchmark)=1(?:&|$)/.test(search))
}

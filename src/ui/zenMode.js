import { getStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'

const STORAGE_KEY = 'rts_zen_mode'
let enabled = false

// A local presentation preference, deliberately independent of gameState,
// saves, replays and multiplayer.
export function isZenModeEnabled() {
  return enabled
}

function syncControls() {
  if (typeof document === 'undefined') return
  const button = document.getElementById('zenModeBtn')
  button?.classList.toggle('active', enabled)
  button?.setAttribute('aria-pressed', String(enabled))
  document.body?.classList.toggle('zen-mode', enabled)
}

export function setZenMode(enabledValue) {
  enabled = Boolean(enabledValue)
  setStoredItem(STORAGE_KEY, String(enabled))
  syncControls()
  globalThis.window?.gameInstance?.gameLoop?.requestRender()
}

export function toggleZenMode() {
  setZenMode(!enabled)
}

export function initializeZenMode() {
  enabled = getStoredItem(STORAGE_KEY) === 'true'
  syncControls()
  document.getElementById('zenModeBtn')?.addEventListener('click', toggleZenMode)
}

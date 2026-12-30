import { setOfflineSnapshot } from './pwa/offlineState.js'

export function startNativeShell(win) {
  // The local origin has no signalling or presence service.
  setOfflineSnapshot({ forced: true })
  const doc = win.document
  doc.body.classList.add('native-shell')
  const pause = () => {
    const state = win.gameState
    if (state?.gameStarted && !state.gamePaused && !state.gameOver && !state.mapEditMode) {
      doc.getElementById('pauseBtn')?.click()
    }
  }
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden) pause()
  })
  win.addEventListener('pagehide', pause)
  // Returning to the foreground always leaves resume in the player's hands.
}

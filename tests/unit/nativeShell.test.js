import { expect, it, vi } from 'vitest'
import { startNativeShell } from '../../src/nativeShell.js'
import { getOfflineSnapshot, setOfflineSnapshot } from '../../src/pwa/offlineState.js'
import config from '../../capacitor.config.json'

it('[U99825] restricts both containers to the bundled game and secure local origins', () => {
  expect(config.webDir).toBe('build/native')
  expect(config.server).toEqual({
    hostname: 'localhost', iosScheme: 'capacitor', androidScheme: 'https', cleartext: false
  })
  expect(config.android.allowMixedContent).toBe(false)
  expect(config.cordova.accessOrigins).toEqual([])
})

it('[U99826] opts into offline play only in the native shell without changing saved preferences', () => {
  const snapshot = getOfflineSnapshot()
  const storage = { ...localStorage }
  startNativeShell(new EventTargetWithDocument())
  expect(getOfflineSnapshot()).toMatchObject({ forced: true, effective: true })
  expect({ ...localStorage }).toEqual(storage)
  setOfflineSnapshot(snapshot)
})

class EventTargetWithDocument extends window.EventTarget {
  document = Object.assign(new window.EventTarget(), { body: document.createElement('body') })
  gameState = { gameStarted: true, gamePaused: false }
}

it('[U99827] pauses once on background and never toggles a paused match on return', () => {
  const win = new EventTargetWithDocument()
  const click = vi.fn(() => { win.gameState.gamePaused = !win.gameState.gamePaused })
  win.document.getElementById = id => id === 'pauseBtn' ? { click } : null
  startNativeShell(win)
  win.document.hidden = true
  win.document.dispatchEvent(new Event('visibilitychange'))
  win.dispatchEvent(new Event('pagehide'))
  win.document.hidden = false
  win.document.dispatchEvent(new Event('visibilitychange'))
  expect(click).toHaveBeenCalledTimes(1)
  expect(win.gameState.gamePaused).toBe(true)
})

it('[U98412] marks only the supplied native document for native layout', () => {
  const snapshot = getOfflineSnapshot()
  const win = new EventTargetWithDocument()
  startNativeShell(win)
  expect(win.document.body.classList.contains('native-shell')).toBe(true)
  expect(document.body.classList.contains('native-shell')).toBe(false)
  setOfflineSnapshot(snapshot)
})

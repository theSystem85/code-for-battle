import { APP_VERSION } from '../version.js'
import versionInfo from '../version.json' with { type: 'json' }
import { compareVersions } from '../ui/releaseData.js'

export const RUNNING_BUILD = { version: APP_VERSION, commit: versionInfo.commit, builtAt: versionInfo.builtAt }

// BUG-f729e9219dea4947bf6deac068290212
export function compareUpdateBuilds(candidate, running) {
  if (!/^\d+\.\d+\.\d+$/.test(candidate?.version)) return -1
  const difference = compareVersions(candidate.version, running.version)
  return difference || (Date.parse(candidate.builtAt) - Date.parse(running.builtAt)) || 0
}

export async function readWorkerBuild(win, worker, timeoutMs, replyLimit = 500) {
  const channel = new win.MessageChannel()
  try {
    const response = new Promise(resolve => {
      channel.port1.onmessage = event => resolve(event.data)
    })
    worker.postMessage({ type: 'GET_APP_VERSION' }, [channel.port2])
    return await bounded(response, Math.min(replyLimit, timeoutMs))
  } finally {
    channel.port1.close()
  }
}

// Keep this module independent of the game: no assets or world setup before preflight.
export const UPDATE_RELOAD_GUARD = 'cfb-sw-update-reload'

function bounded(promise, timeoutMs) {
  let timer
  return Promise.race([
    promise,
    new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs) })
  ]).finally(() => clearTimeout(timer))
}

function waitForInstall(registration, timeoutMs) {
  const worker = registration.installing
  if (!worker || worker.state === 'installed' || worker.state === 'redundant') return Promise.resolve()
  return new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer)
      worker.removeEventListener('statechange', changed)
      resolve()
    }
    const changed = () => {
      if (worker.state === 'installed' || worker.state === 'redundant') finish()
    }
    const timer = setTimeout(finish, timeoutMs)
    worker.addEventListener('statechange', changed)
    changed()
  })
}

export function activateUpdateWorker(serviceWorker, waiting, timeoutMs) {
  return new Promise(resolve => {
    const finish = activated => {
      clearTimeout(timer)
      serviceWorker.removeEventListener('controllerchange', changed)
      resolve(activated)
    }
    const changed = () => finish(true)
    const timer = setTimeout(() => finish(false), timeoutMs)
    serviceWorker.addEventListener('controllerchange', changed)
    try {
      waiting.postMessage({ type: 'SKIP_WAITING' })
    } catch {
      finish(false)
    }
  })
}

export async function checkStartupUpdate({ win = window, enabled = import.meta.env.PROD, running = RUNNING_BUILD, timeoutMs = 12000, onStatus = () => {} } = {}) {
  const serviceWorker = win.navigator?.serviceWorker
  if (!enabled || !serviceWorker || win.navigator.onLine === false) return false
  try {
    if (win.localStorage?.getItem('cfb-forced-offline') === '1') return false
    // A reload already activated the update. Never cycle through repeated reloads.
    if (win.sessionStorage?.getItem(UPDATE_RELOAD_GUARD) === '1') return false
    onStatus('Checking for updates')
    const registration = await bounded(serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }), timeoutMs)
    // IMP-aeb90c4a93a9482991b6a66e2a857cf5 A first install has no previous game to replace.
    // Leave precaching to the worker while this page starts.
    if (!registration || (!serviceWorker.controller && !registration.active && !registration.waiting)) return false
    // Explicitly check even when the browser would throttle its automatic check.
    await bounded(registration.update().catch(() => null), timeoutMs)
    if (registration.installing) {
      onStatus('Downloading update')
      await waitForInstall(registration, timeoutMs)
    }
    const waiting = registration.waiting
    if (!waiting || !serviceWorker.controller) return false
    const workerBuild = await readWorkerBuild(win, waiting, timeoutMs)
    const order = compareUpdateBuilds(workerBuild, running)
    const sameBuild = workerBuild?.commit && workerBuild.commit === running.commit && workerBuild.version === running.version
    if ((!sameBuild && order <= 0) || registration.waiting !== waiting) return false
    onStatus('Installing update')
    if (!await activateUpdateWorker(serviceWorker, waiting, timeoutMs) || sameBuild) return false
    try { win.sessionStorage?.setItem(UPDATE_RELOAD_GUARD, '1') } catch { /* Storage is optional. */ }
    win.location.reload()
    return true
  } catch {
    // Offline or failed installs must still allow the cached game to start.
    return false
  }
}

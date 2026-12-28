import { readWorkerBuild } from './startupUpdate.js'

// BUG-0c26c93fb43b454989cdd6c2eaee0a17. Browser update jobs are serialized.
// Join an in-flight install and reuse a waiting worker before requesting another
// update. Re-read state even if a backgrounded tab missed controllerchange.
export async function activateWaitingServiceWorker(win, expected, timeoutMs = 45000, canActivate = () => true) {
  const sw = win.navigator?.serviceWorker
  if (!sw?.getRegistration) throw new Error('Service worker unavailable')
  const deadline = Date.now() + timeoutMs
  let timer
  let cancel
  const interrupted = new Promise((_, reject) => {
    cancel = () => reject(new Error('Update interrupted. Reconnect and try again.'))
    timer = setTimeout(() => reject(new Error('Timed out preparing the update worker')), timeoutMs)
  })
  const check = () => {
    if (Date.now() >= deadline) throw new Error('Timed out preparing the update worker')
    if (win.navigator.onLine === false) throw new Error('Offline. Reconnect and try again.')
  }
  const wait = async job => {
    const value = await Promise.race([job, interrupted])
    check()
    return value
  }
  const matches = async worker => {
    const build = await wait(readWorkerBuild(win, worker, deadline - Date.now(), 3000))
    return build?.commit === expected.commit && build?.version === expected.version
  }
  win.addEventListener?.('pagehide', cancel)
  win.addEventListener?.('offline', cancel)
  try {
    check()
    const registration = await wait(sw.getRegistration())
    if (!registration) throw new Error('Service worker unavailable')
    let refreshed = false
    let activating
    let inspected
    let installing
    while (true) {
      const { waiting, active } = registration
      if (activating && activating.state === 'redundant') throw new Error('Update activation failed')
      if (active && active !== inspected && active === sw.controller && active.state === 'activated' && (!activating || activating === active)) {
        if (await matches(active) && active === sw.controller) return
        inspected = active
        if (activating) throw new Error('Could not verify the active update worker')
      }
      if (!activating && waiting && await matches(waiting) && waiting === registration.waiting) {
        if (!canActivate()) return
        activating = waiting
        waiting.postMessage({ type: 'SKIP_WAITING' })
      }
      if (registration.installing) installing = registration.installing
      if (!activating && !registration.installing && registration.active?.state !== 'activating') {
        if (installing?.state === 'redundant') throw new Error('Update worker installation failed')
        if (refreshed) throw new Error('The update worker does not match the requested build. Try again.')
        refreshed = true
        await wait(registration.update())
        continue
      }
      await wait(new Promise(resolve => setTimeout(resolve, 150)))
    }
  } finally {
    clearTimeout(timer)
    win.removeEventListener?.('pagehide', cancel)
    win.removeEventListener?.('offline', cancel)
  }
}

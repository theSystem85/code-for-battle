import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkStartupUpdate, UPDATE_RELOAD_GUARD } from '../../src/pwa/startupUpdate.js'

const running = { version: '1.2.3', commit: 'current', builtAt: '2026-12-03T05:30:00Z' }

function setup({ waiting = true, installing = false, activate = true, build = { version: '1.2.4', commit: 'next' } } = {}) {
  const serviceWorker = new window.EventTarget()
  const worker = new window.EventTarget()
  worker.state = 'installing'
  worker.postMessage = vi.fn(({ type }, [port] = []) => {
    if (type === 'GET_APP_VERSION') { window.queueMicrotask(() => port({ data: build })); return }
    if (activate) window.queueMicrotask(() => serviceWorker.dispatchEvent(new Event('controllerchange')))
  })
  const registration = {
    waiting: waiting ? worker : null,
    installing: installing ? worker : null,
    update: vi.fn(async() => {})
  }
  serviceWorker.controller = {}
  serviceWorker.register = vi.fn(async() => registration)
  const store = new Map()
  const win = {
    navigator: { onLine: true, serviceWorker },
    MessageChannel: class {
      port1 = { close() {} }
      port2 = event => this.port1.onmessage(event)
    },
    sessionStorage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) },
    location: { reload: vi.fn() }
  }
  return { win, worker, registration, store }
}

afterEach(() => vi.useRealTimers())

describe('startup update preflight', () => {
  it('[U04205] checks explicitly, activates a waiting update, and reloads before game startup', async() => {
    const { win, worker, registration, store } = setup()
    const status = vi.fn()
    expect(await checkStartupUpdate({ win, enabled: true, running, onStatus: status })).toBe(true)
    expect(registration.update).toHaveBeenCalledOnce()
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(win.location.reload).toHaveBeenCalledOnce()
    expect(store.get(UPDATE_RELOAD_GUARD)).toBe('1')
    expect(status).toHaveBeenLastCalledWith('Installing update')
  })

  it('[U04206] waits for an update found during the check to finish installing', async() => {
    const { win, worker, registration } = setup({ waiting: false })
    registration.update.mockImplementation(async() => {
      registration.installing = worker
      setTimeout(() => {
        worker.state = 'installed'
        registration.waiting = worker
        worker.dispatchEvent(new Event('statechange'))
      }, 5)
    })
    expect(await checkStartupUpdate({ win, enabled: true, running })).toBe(true)
    expect(win.location.reload).toHaveBeenCalledOnce()
  })

  it('[U04207] allows game startup when offline, unchanged, or registration fails', async() => {
    const { win } = setup({ waiting: false })
    expect(await checkStartupUpdate({ win, enabled: true, running })).toBe(false)
    win.navigator.onLine = false
    win.navigator.serviceWorker.register.mockClear()
    expect(await checkStartupUpdate({ win, enabled: true, running })).toBe(false)
    expect(win.navigator.serviceWorker.register).not.toHaveBeenCalled()
    win.navigator.onLine = true
    win.navigator.serviceWorker.register.mockRejectedValue(new Error('offline'))
    expect(await checkStartupUpdate({ win, enabled: true, running })).toBe(false)
  })

  it('[U04208] does not reload repeatedly after activation or in forced offline mode', async() => {
    const { win, store } = setup()
    store.set(UPDATE_RELOAD_GUARD, '1')
    expect(await checkStartupUpdate({ win, enabled: true, running })).toBe(false)
    expect(win.navigator.serviceWorker.register).not.toHaveBeenCalled()
    store.clear()
    win.localStorage = { getItem: () => '1' }
    expect(await checkStartupUpdate({ win, enabled: true, running })).toBe(false)
    expect(win.navigator.serviceWorker.register).not.toHaveBeenCalled()
  })

  it('[U04209] bounds a stalled installation and activation without leaving listeners behind', async() => {
    const { win } = setup({ activate: false })
    expect(await checkStartupUpdate({ win, enabled: true, running, timeoutMs: 10 })).toBe(false)
    win.navigator.serviceWorker.dispatchEvent(new Event('controllerchange'))
    expect(win.location.reload).not.toHaveBeenCalled()
    const pending = setup({ waiting: false, installing: true })
    expect(await checkStartupUpdate({ win: pending.win, enabled: true, running, timeoutMs: 10 })).toBe(false)
  })

  it('[U07446] ignores a waiting worker for an older version or an earlier build of the same version', async() => {
    for (const build of [
      { version: '1.2.2', commit: 'older' },
      { ...running, commit: 'older', builtAt: '2026-12-03T05:00:00Z' }
    ]) {
      const { win, worker } = setup({ build })
      expect(await checkStartupUpdate({ win, enabled: true, running })).toBe(false)
      expect(worker.postMessage).not.toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
      expect(win.location.reload).not.toHaveBeenCalled()
    }
  })

  it('[U07447] activates the worker for the loaded build without reloading the page', async() => {
    const { win, worker } = setup({ build: running })
    expect(await checkStartupUpdate({ win, enabled: true, running })).toBe(false)
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(win.location.reload).not.toHaveBeenCalled()
  })

  it('[U04210] does not treat a first installation as an update requiring reload', async() => {
    const { win, registration } = setup({ waiting: false, installing: true })
    win.navigator.serviceWorker.controller = null
    expect(await checkStartupUpdate({ win, enabled: true, running })).toBe(false)
    expect(registration.update).not.toHaveBeenCalled()
    registration.installing = null
    registration.waiting = {}
    expect(await checkStartupUpdate({ win, enabled: true, running })).toBe(false)
    expect(win.location.reload).not.toHaveBeenCalled()
  })
})

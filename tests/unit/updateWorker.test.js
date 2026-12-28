import { describe, expect, it, vi } from 'vitest'
import { activateWaitingServiceWorker } from '../../src/pwa/updateWorker.js'

const target = { commit: 'bbbbbbb', version: '1.2.3' }

function setup() {
  const registration = { update: vi.fn(async() => {}) }
  const sw = { getRegistration: async() => registration }
  const win = Object.assign(new window.EventTarget(), {
    navigator: { serviceWorker: sw, onLine: true },
    MessageChannel: class {
      constructor() {
        this.port1 = this.port2 = { close() {} }
      }
    }
  })
  const worker = {
    state: 'installed',
    postMessage: vi.fn(({ type }, ports) => {
      if (type === 'GET_APP_VERSION') ports[0].onmessage({ data: target })
      else {
        registration.waiting = null
        registration.active = sw.controller = worker
        worker.state = 'activated'
      }
    })
  }
  return { win, registration, worker }
}

describe('reload worker lifecycle', () => {
  it('[U99951] bounds a hung refresh and retries using the completed install without another update job', async() => {
    const { win, registration, worker } = setup()
    registration.update.mockReturnValue(new Promise(() => {}))
    await expect(activateWaitingServiceWorker(win, target, 30)).rejects.toThrow('Timed out')
    registration.waiting = worker
    await activateWaitingServiceWorker(win, target)
    expect(registration.update).toHaveBeenCalledTimes(1)
    expect(win.navigator.serviceWorker.controller).toBe(worker)
  })

  it('[U99952] refuses stale or missing controllers even after a successful update check', async() => {
    const { win } = setup()
    await expect(activateWaitingServiceWorker(win, target)).rejects.toThrow('does not match')
  })

  it('[U99953] aborts on pagehide without activating a late install', async() => {
    const { win, registration, worker } = setup()
    registration.installing = worker
    const result = activateWaitingServiceWorker(win, target)
    win.dispatchEvent(new Event('pagehide'))
    await expect(result).rejects.toThrow('interrupted')
    expect(worker.postMessage).not.toHaveBeenCalled()
  })

  it('[U99954] rejects offline attempts and an unresponsive waiting worker', async() => {
    const { win, registration, worker } = setup()
    win.navigator.onLine = false
    await expect(activateWaitingServiceWorker(win, target)).rejects.toThrow('Offline')
    win.navigator.onLine = true
    registration.waiting = worker
    worker.postMessage.mockImplementation(() => {})
    await expect(activateWaitingServiceWorker(win, target, 40)).rejects.toThrow(/Timed out|does not match/)
    expect(registration.active).toBeUndefined()
  })
})

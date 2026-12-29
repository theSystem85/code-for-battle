import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  announceAppliedUpdate,
  classifyBuildChange,
  createLiveUpdater,
  createUpdateNoticeUi,
  isMultiplayerActive,
  LIVE_UPDATE_APPLIED_KEY,
  planStylesheetSwaps,
  swapStylesheets
} from '../../src/pwa/liveUpdate.js'
import { BUILD_INFO_PATH, shouldBypassServiceWorkerCache } from '../../src/pwa/serviceWorkerCachePolicy.js'
import { classifyOfflinePath } from '../../src/pwa/offlineAssetPlan.js'
import { createLiveSwapScheduler } from '../../src/pwa/liveSwapScheduler.js'
import { UPDATE_RELOAD_GUARD } from '../../src/pwa/startupUpdate.js'

const base = {
  version: '0.62.2',
  commit: 'aaaaaaa',
  jsSignature: 'js-1',
  css: { 'html:0': '/assets/main-AAAAAAAA.css', 'html:1': '/assets/sidebar-BBBBBBBB.css' },
  releases: [{ version: '0.62.2', features: ['Existing feature'], improvements: [], bugfixes: [] }]
}

function memoryStorage() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key)
  }
}

function fakeFetch(sequence) {
  const queue = [...sequence]
  return vi.fn(async() => {
    const next = queue.length > 1 ? queue.shift() : queue[0]
    return { ok: true, json: async() => next }
  })
}

function fakeUi() {
  return { showSafe: vi.fn(), showBreaking: vi.fn(), showApplied: vi.fn(), showDeferred: vi.fn() }
}

describe('dev live update', () => {
  it('[U05300] prevents browsers and Netlify edge nodes from caching the mutable build manifest', () => {
    const netlify = readFileSync('netlify.toml', 'utf8')
    const manifestHeaders = netlify.match(/\[\[headers\]\]\s+for = "\/build-info\.json"[\s\S]*?(?=\n\[\[|$)/)?.[0] || ''
    expect(manifestHeaders).toContain('Cache-Control = "no-store, no-cache, must-revalidate, max-age=0"')
    expect(manifestHeaders).toContain('CDN-Cache-Control = "no-store"')
  })

  it('[U05211] classifies safe and breaking deploys, including the commit trailer and the state schema', () => {
    expect(classifyBuildChange(base, { ...base })).toBe('none')
    expect(classifyBuildChange(base, { ...base, commit: 'bbbbbbb', css: { ...base.css, 'html:1': '/assets/sidebar-CCCCCCCC.css' } })).toBe('safe')
    expect(classifyBuildChange(base, { ...base, commit: 'bbbbbbb' })).toBe('safe')
    expect(classifyBuildChange(base, { ...base, commit: 'bbbbbbb', jsSignature: 'js-2' })).toBe('breaking')
    expect(classifyBuildChange(base, { ...base, commit: 'bbbbbbb', update: { kind: 'breaking', reason: 'x' } })).toBe('breaking')
    expect(classifyBuildChange(base, { ...base, commit: 'bbbbbbb', update: { kind: 'safe' }, jsSignature: 'js-2' })).toBe('breaking')
    expect(classifyBuildChange(
      { ...base, stateSchemaVersion: 1, coreJsSignature: 'core', modules: { 'update-notice': { signature: 'a' } } },
      { ...base, stateSchemaVersion: 1, commit: 'bbbbbbb', jsSignature: 'js-2', coreJsSignature: 'core', update: { kind: 'safe' }, modules: { 'update-notice': { signature: 'b' } } }, 1
    )).toBe('hot')
    expect(classifyBuildChange(base, { ...base, commit: 'bbbbbbb', stateSchemaVersion: 2 }, 1)).toBe('breaking')
    expect(classifyBuildChange(base, { ...base, commit: 'bbbbbbb', stateSchemaVersion: 1 }, 1)).toBe('safe')
    expect(planStylesheetSwaps(base, { ...base, css: { ...base.css, 'html:1': '/assets/sidebar-CCCCCCCC.css' } }))
      .toEqual(new Map([['/assets/sidebar-BBBBBBBB.css', '/assets/sidebar-CCCCCCCC.css']]))
  })

  it('[U05212] swaps a changed stylesheet in place and removes the old link only after the new one loaded', async() => {
    document.head.innerHTML = '<link rel="stylesheet" href="/assets/main-AAAAAAAA.css"><link rel="stylesheet" href="/assets/sidebar-BBBBBBBB.css">'
    const pending = swapStylesheets(document, new Map([['/assets/sidebar-BBBBBBBB.css', '/assets/sidebar-CCCCCCCC.css']]))
    const fresh = document.head.querySelector('link[data-live-update]')
    expect(fresh.getAttribute('href')).toBe('/assets/sidebar-CCCCCCCC.css')
    expect(document.head.querySelectorAll('link').length).toBe(3)
    fresh.dispatchEvent(new Event('load'))
    await expect(pending).resolves.toBe(1)
    expect([...document.head.querySelectorAll('link')].map(link => link.getAttribute('href')))
      .toEqual(['/assets/main-AAAAAAAA.css', '/assets/sidebar-CCCCCCCC.css'])
  })

  it('[U09304] keeps every old stylesheet when any staged replacement fails', async() => {
    document.head.innerHTML = '<link rel="stylesheet" href="/assets/old-a.css"><link rel="stylesheet" href="/assets/old-b.css">'
    const pending = swapStylesheets(document, new Map([['/assets/old-a.css', '/assets/new-a.css'], ['/assets/old-b.css', '/assets/new-b.css']]))
    const [first, second] = document.head.querySelectorAll('link[data-live-update]')
    expect(first.media).toBe('not all')
    first.dispatchEvent(new Event('load'))
    second.dispatchEvent(new Event('error'))
    await expect(pending).rejects.toThrow('Could not stage')
    expect([...document.head.querySelectorAll('link')].map(link => link.getAttribute('href'))).toEqual(['/assets/old-a.css', '/assets/old-b.css'])
  })

  it('[U05213] applies a safe update live, without a reload, and tells the player', async() => {
    document.head.innerHTML = '<link rel="stylesheet" href="/assets/sidebar-BBBBBBBB.css">'
    document.body.innerHTML = '<span id="appVersion">0.62.2 (aaaaaaa)</span>'
    const next = { ...base, version: '0.62.3', commit: 'bbbbbbb', css: { ...base.css, 'html:1': '/assets/sidebar-CCCCCCCC.css' }, releases: [...base.releases, { version: '0.62.3', features: [], improvements: ['Faster update'], bugfixes: [] }] }
    const reload = vi.fn()
    const prepareReload = vi.fn()
    const ui = fakeUi()
    const updater = createLiveUpdater({ seamlessEnabled: () => true, win: { sessionStorage: memoryStorage() }, doc: document, fetchImpl: fakeFetch([base, next]), reload, prepareReload, ui, running: { version: '0.62.2', commit: 'aaaaaaa' } })
    expect(await updater.check()).toBe('baseline')
    const result = updater.check()
    await vi.waitFor(() => expect(document.head.querySelector('link[data-live-update]')).toBeTruthy())
    document.head.querySelector('link[data-live-update]').dispatchEvent(new Event('load'))
    expect(await result).toBe('safe')
    expect(reload).not.toHaveBeenCalled()
    expect(prepareReload).not.toHaveBeenCalled()
    expect(ui.showSafe).toHaveBeenCalledWith(next, 1, 0, expect.objectContaining({ improvements: ['Faster update'] }))
    expect(document.getElementById('appVersion').textContent).toBe('0.62.3 (bbbbbbb)')
    expect(updater.getBaseline().commit).toBe('bbbbbbb')
  })

  it('[U09309] refuses hot JavaScript updates when the core signature is missing on both manifests', () => {
    const old = { ...base, stateSchemaVersion: 1, modules: { 'update-notice': { signature: 'old' } } }
    const next = { ...old, commit: 'new', jsSignature: 'new', update: { kind: 'safe' },
      modules: { 'update-notice': { signature: 'new' } } }
    expect(classifyBuildChange(old, next, 1)).toBe('breaking')
  })

  it('[U09300] rejects a changed state schema even with an otherwise compatible hot manifest', () => {
    const hotBase = { ...base, stateSchemaVersion: 1, coreJsSignature: 'core', modules: { 'update-notice': { signature: 'old' } } }
    const next = { ...hotBase, commit: 'new', jsSignature: 'new', stateSchemaVersion: 2, update: { kind: 'safe' } }
    expect(classifyBuildChange(hotBase, next, 1)).toBe('breaking')
  })

  it('[U09301] keeps the old commit and styles when a hot module fails acceptance', async() => {
    document.head.innerHTML = '<link rel="stylesheet" href="/assets/sidebar-BBBBBBBB.css">'
    document.body.innerHTML = '<span id="appVersion">aaaaaaa</span>'
    const hotBase = { ...base, stateSchemaVersion: 1, coreJsSignature: 'core', modules: { 'update-notice': { signature: 'old' } } }
    const next = { ...hotBase, commit: 'bbbbbbb', jsSignature: 'js-new', update: { kind: 'safe' }, css: { ...base.css, 'html:1': '/assets/sidebar-CCCCCCCC.css' },
      modules: { 'update-notice': { url: '/assets/next-12345678.js', signature: 'new' } } }
    const ui = { ...fakeUi(), showCompatible: vi.fn() }
    const swapScheduler = createLiveSwapScheduler({ importModule: async() => ({ hotSwappable: true, safeUpdateText: () => 'updated', hotAccept() { throw new Error('failed acceptance') } }) })
    const state = { schemaVersion: 1, gameState: {}, gamePaused: false }
    const updater = createLiveUpdater({ running: hotBase, runningSchema: 1, fetchImpl: fakeFetch([hotBase, next]), getGameState: () => state,
      seamlessEnabled: () => true, ui, swapScheduler })
    await updater.check()
    const applying = updater.check()
    expect(await updater.check()).toBe('busy')
    expect(ui.showCompatible).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(document.head.querySelector('link[data-live-update]')).toBeTruthy())
    document.head.querySelector('link[data-live-update]').dispatchEvent(new Event('load'))
    await vi.waitFor(() => expect(swapScheduler.hasPending()).toBe(true))
    expect(updater.getBaseline().commit).toBe('aaaaaaa')
    expect(ui.showSafe).not.toHaveBeenCalled()
    expect(swapScheduler.applyAtSafePoint(state).status).toBe('failed')
    expect(await applying).toBe('breaking')
    await vi.waitFor(() => expect(ui.showBreaking).toHaveBeenCalledOnce())
    expect(document.head.querySelector('link[data-live-update]')).toBeNull()
    expect(updater.getBaseline().commit).toBe('aaaaaaa')
    expect(document.getElementById('appVersion').textContent).toBe('aaaaaaa')
    expect(state.gamePaused).toBe(false)
  })

  it('[U09302] never applies a staged hot swap after a remote player joins', async() => {
    const hotBase = { ...base, stateSchemaVersion: 1, coreJsSignature: 'core', modules: { 'update-notice': { signature: 'old' } } }
    const next = { ...hotBase, commit: 'bbbbbbb', jsSignature: 'js-new', update: { kind: 'safe' },
      modules: { 'update-notice': { url: '/assets/next-12345678.js', signature: 'new' } } }
    const ui = { ...fakeUi(), showCompatible: vi.fn() }
    const swapScheduler = createLiveSwapScheduler({ importModule: async() => ({ hotSwappable: true, safeUpdateText: () => 'updated', hotAccept: vi.fn() }) })
    const state = { schemaVersion: 1, gameState: {}, gamePaused: false }
    const updater = createLiveUpdater({ running: hotBase, runningSchema: 1, fetchImpl: fakeFetch([hotBase, next]), getGameState: () => state,
      seamlessEnabled: () => true, ui, swapScheduler })
    await updater.check()
    const applying = updater.check()
    expect(await updater.check()).toBe('busy')
    expect(ui.showCompatible).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(swapScheduler.hasPending()).toBe(true))
    state.multiplayerSession = { status: 'connected' }
    expect(swapScheduler.applyAtSafePoint(state).status).toBe('deferred')
    expect(await applying).toBe('deferred')
    await vi.waitFor(() => expect(ui.showDeferred).toHaveBeenCalledOnce())
    expect(updater.getBaseline().commit).toBe('aaaaaaa')
    expect(ui.showSafe).not.toHaveBeenCalled()
  })

  it('[U05214] never reloads a breaking update on its own: it asks, then saves, activates the worker and reloads once', async() => {
    const storage = memoryStorage()
    const order = []
    const ui = fakeUi()
    const next = { ...base, commit: 'bbbbbbb', jsSignature: 'js-2' }
    const updater = createLiveUpdater({ seamlessEnabled: () => true,
      win: { sessionStorage: storage },
      doc: document,
      fetchImpl: fakeFetch([base, next]),
      getGameState: () => ({ multiplayerSession: { isRemote: false, status: 'idle' }, partyStates: [] }),
      ui,
      stageUpdate: async() => { order.push('download') },
      prepareReload: async() => { order.push('save') },
      activateServiceWorker: async() => { order.push('sw') },
      reload: () => order.push('reload'),
      running: { version: '0.62.2', commit: 'aaaaaaa' }
    })
    await updater.check()
    expect(await updater.check()).toBe('breaking')
    expect(await updater.check()).toBe('breaking')
    expect(order).toEqual([])
    expect(ui.showBreaking).toHaveBeenCalledTimes(1)
    const [, options] = ui.showBreaking.mock.calls[0]
    expect(options.multiplayer).toBe(false)
    options.onReload()
    await vi.waitFor(() => expect(order).toEqual(['download', 'sw', 'save', 'reload']))
    expect(storage.getItem(UPDATE_RELOAD_GUARD)).toBe('1')
    expect(JSON.parse(storage.getItem(LIVE_UPDATE_APPLIED_KEY)).commit).toBe('bbbbbbb')
    // The same commit never triggers a second reload.
    expect(await updater.applyBreakingUpdate(next)).toBe('stuck')
  })

  it('[U05215] holds every update while other humans are connected over the network and offers one when the first poll already sees a new deploy', async() => {
    const reload = vi.fn()
    const ui = fakeUi()
    const mp = createLiveUpdater({ seamlessEnabled: () => true,
      win: { sessionStorage: memoryStorage() },
      fetchImpl: fakeFetch([base, { ...base, commit: 'bbbbbbb', jsSignature: 'js-2' }]),
      getGameState: () => ({ multiplayerSession: { isRemote: true } }),
      ui,
      reload,
      activateServiceWorker: async() => {},
      running: { commit: 'aaaaaaa' }
    })
    await mp.check()
    expect(await mp.check()).toBe('deferred')
    expect(await mp.check()).toBe('deferred')
    expect(ui.showDeferred).toHaveBeenCalledTimes(1)
    expect(ui.showDeferred.mock.calls[0][1]).toBe('breaking')
    expect(ui.showBreaking).not.toHaveBeenCalled()
    expect(await mp.applyBreakingUpdate({ ...base, commit: 'bbbbbbb' })).toBe('deferred')
    expect(reload).not.toHaveBeenCalled()

    const earlyUi = fakeUi()
    const early = createLiveUpdater({ seamlessEnabled: () => true, win: { sessionStorage: memoryStorage() }, fetchImpl: fakeFetch([{ ...base, commit: 'ccccccc' }]), ui: earlyUi, reload, activateServiceWorker: async() => {}, running: { commit: 'aaaaaaa' } })
    expect(await early.check()).toBe('breaking')
    expect(reload).not.toHaveBeenCalled()
    expect(earlyUi.showBreaking).toHaveBeenCalledTimes(1)
  })

  it('[U07445] ignores stale manifest responses before and after establishing the baseline', async() => {
    const running = { ...base, builtAt: '2026-12-03T05:30:00Z' }
    const older = { ...running, commit: 'older', version: '0.62.1' }
    const earlier = { ...running, commit: 'earlier', builtAt: '2026-12-03T05:00:00Z' }
    const ui = fakeUi()
    const reload = vi.fn()
    const updater = createLiveUpdater({ running, ui, reload, fetchImpl: fakeFetch([older, running, earlier]) })
    expect(await updater.check()).toBe('none')
    expect(await updater.check()).toBe('baseline')
    expect(await updater.check()).toBe('none')
    expect(await updater.applyBreakingUpdate(earlier)).toBe('none')
    expect(ui.showBreaking).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('[U05216] only treats network matches with other humans as multiplayer, never a local game against AI', () => {
    expect(isMultiplayerActive({ multiplayerSession: { isRemote: false, status: 'idle' }, humanPlayer: 'player1', partyStates: [{ partyId: 'player1', aiActive: false, lastConnectedAt: null }] })).toBe(false)
    expect(isMultiplayerActive({ multiplayerSession: { isRemote: false, status: 'disconnected' }, partyStates: [] })).toBe(false)
    // A local game against AI with an open invite (nobody joined yet) stays in scope.
    expect(isMultiplayerActive({ multiplayerSession: { isRemote: false, status: 'pending', localRole: 'host' }, humanPlayer: 'player1', partyStates: [{ partyId: 'player2', aiActive: true, lastConnectedAt: null }] })).toBe(false)
    expect(isMultiplayerActive({ multiplayerSession: { status: 'connected' } })).toBe(true)
    expect(isMultiplayerActive({ multiplayerSession: { isRemote: true } })).toBe(true)
    expect(isMultiplayerActive({ multiplayerSession: {}, humanPlayer: 'player1', partyStates: [{ partyId: 'player2', aiActive: false, lastConnectedAt: 1 }] })).toBe(true)
  })

  it('[U05217] renders the notice bubble and sidebar line, announces the restore and keeps build-info out of every cache', () => {
    document.body.innerHTML = '<div id="sidebarFooterVersion"><div class="sidebar-version__row"><span id="appVersion">x</span></div></div>'
    const noticeUi = createUpdateNoticeUi(document)
    const onReload = vi.fn()
    const digest = { fromVersion: '0.62.3', toVersion: '0.63.0', features: ['Feature A'], improvements: ['Improvement B'], bugfixes: ['Bugfix C'] }
    noticeUi.showBreaking({ version: '0.63.0', commit: 'bbbbbbb' }, { multiplayer: false, onReload, digest })
    const bubble = document.getElementById('liveUpdateBubble')
    expect(bubble.dataset.kind).toBe('breaking')
    expect(bubble.textContent).toContain('needs a reload')
    expect([...bubble.querySelectorAll('h4')].map(element => element.textContent)).toEqual(['New features', 'Improvements', 'Bugfixes'])
    expect([...bubble.querySelectorAll('li')].map(element => element.textContent)).toEqual(['Feature A', 'Improvement B', 'Bugfix C'])
    expect(document.getElementById('liveUpdateStatus').textContent).toContain('needs a reload')
    bubble.querySelector('.live-update-bubble__button--primary').click()
    expect(onReload).toHaveBeenCalledTimes(1)
    noticeUi.showSafe({ version: '0.63.0', commit: 'ccccccc' }, 1, 0, digest)
    expect(bubble.dataset.kind).toBe('safe')
    expect(bubble.textContent).toContain('No reload needed')
    noticeUi.showDeferred({ version: '0.63.0', commit: 'ddddddd' }, 'breaking', digest)
    expect(bubble.querySelectorAll('.live-update-bubble__changes li')).toHaveLength(3)
    noticeUi.showApplied({ version: '0.63.0', commit: 'eeeeeee' }, digest)
    expect(bubble.querySelectorAll('.live-update-bubble__changes li')).toHaveLength(3)
    noticeUi.showBreaking({ version: '0.63.0', commit: 'bbbbbbb' }, { multiplayer: false, onReload, digest: { ...digest, features: [], improvements: [], bugfixes: ['Only fix'] } })
    expect(bubble.querySelector('.release-digest p').textContent).toBe('1 bug fix')
    expect([...bubble.querySelectorAll('h4')].map(element => element.textContent)).toEqual(['Bugfixes'])
    expect([...bubble.querySelectorAll('li')].map(element => element.textContent)).toEqual(['Only fix'])
    expect(bubble.textContent).not.toContain('None in this update.')
    noticeUi.showSafe({ version: '0.63.0', commit: 'fffffff' }, 0, 0, { features: [], improvements: [], bugfixes: [] })
    expect(bubble.querySelector('.live-update-bubble__changes')).toBeNull()

    const storage = memoryStorage()
    storage.setItem(LIVE_UPDATE_APPLIED_KEY, JSON.stringify({ version: '0.62.3', commit: 'bbbbbbb', previousVersion: '0.62.2', previousReleases: base.releases }))
    const ui = fakeUi()
    const running = { version: '0.62.3', commit: 'bbbbbbb', releases: [{ version: '0.62.3', features: ['Existing feature', 'Restored feature'], improvements: [], bugfixes: [] }] }
    expect(announceAppliedUpdate({ win: { sessionStorage: storage }, ui, running })).toBe(true)
    expect(ui.showApplied).toHaveBeenCalledWith(expect.objectContaining({ version: '0.62.3', commit: 'bbbbbbb' }), expect.objectContaining({ features: ['Restored feature'] }))
    expect(storage.getItem(LIVE_UPDATE_APPLIED_KEY)).toBe(null)
    expect(BUILD_INFO_PATH).toBe('/build-info.json')
    expect(shouldBypassServiceWorkerCache('https://x.test/build-info.json?t=1')).toBe(true)
    expect(classifyOfflinePath('build-info.json')).toBe('exclude')
  })
})

it('[U98971] rejects external stylesheet replacements before inserting links', async() => {
  document.head.innerHTML = '<link rel="stylesheet" href="/assets/base.css">'
  await expect(swapStylesheets(document, new Map([['/assets/base.css', '//example.invalid/new.css']]))).rejects.toThrow('Invalid live stylesheet')
  expect(document.head.querySelectorAll('link')).toHaveLength(1)
})

it('[U98972] allows a later compatible deploy to supersede failed preparation without stale reload consent', async() => {
  const ui = fakeUi()
  const reload = vi.fn()
  const failed = { ...base, commit: 'bbbbbbb', css: { ...base.css, 'html:0': 'https://example.invalid/a.css' } }
  const recovered = { ...base, commit: 'ccccccc' }
  const updater = createLiveUpdater({ running: base, ui, reload, fetchImpl: fakeFetch([base, failed, recovered]) })
  await updater.check()
  expect(await updater.check()).toBe('breaking')
  const stale = ui.showBreaking.mock.calls[0][1]
  expect(await updater.check()).toBe('safe')
  stale.onReload()
  expect(updater.getPending()).toBeNull()
  expect(updater.getBaseline()).toBe(recovered)
  expect(reload).not.toHaveBeenCalled()
})

it('[U98975] requires a checkpoint for changed static assets even when JavaScript matches', () => {
  const previous = { ...base, staticAssetSignature: 'old' }
  const next = { ...previous, commit: 'bbbbbbb', staticAssetSignature: 'new', update: { kind: 'safe' } }
  expect(classifyBuildChange(previous, next)).toBe('breaking')
})

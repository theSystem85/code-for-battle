import { createHash, webcrypto } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { collectLiveModules, collectStylesheets } from '../../scripts/liveUpdateBuildInfo.mjs'
import { classifyBuildChange, createLiveUpdater } from '../../src/pwa/liveUpdate.js'
import { verifyUpdateRuntime } from '../../src/pwa/updateHandoff.js'

describe('verified background updates', () => {
  it('[U99955] tracks a standalone stylesheet and strict facade with a separate implementation chunk', () => {
    const id = '/repo/src/pwa/swappable/updateNotice.js'
    const bundle = {
      style: { type: 'asset', fileName: 'assets/liveUpdate-12345678.css' },
      facade: { type: 'chunk', facadeModuleId: id, fileName: 'assets/live-12345678.js', modules: {} },
      implementation: { type: 'chunk', modules: { [id]: { code: 'export const hotSwappable = true' } } }
    }
    expect(collectStylesheets(bundle)['asset:assets/liveUpdate.css']).toBe('/assets/liveUpdate-12345678.css')
    expect(collectLiveModules(bundle, '/repo')['update-notice'].url).toBe('/assets/live-12345678.js')
  })

  it('[U99956] rejects wrong runtime bytes despite a matching revision label and keeps the original cache', async() => {
    const sha256 = createHash('sha256').update('expected').digest('hex')
    const assets = ['/index.html', '/assets/main.js'].map(url => ({ url, sha256, revision: 'same' }))
    const cache = { match: async() => new Response('wrong'), put: vi.fn() }
    await expect(verifyUpdateRuntime(cache, assets, async() => new Response('wrong'), webcrypto)).rejects.toThrow('did not match')
    expect(cache.put).not.toHaveBeenCalled()
  })

  it('[U99957] requires a known schema for a compiled CSS update', () => {
    const base = { commit: 'aa', jsSignature: 'same', stateSchemaVersion: 1, manifestVersion: 1 }
    expect(classifyBuildChange(base, { ...base, commit: 'bb', stateSchemaVersion: undefined }, 1)).toBe('breaking')
  })

  it('[U99958] preserves a user pause during a failed background download', async() => {
    const state = { gamePaused: false, gameStarted: true }
    const updater = createLiveUpdater({
      ui: {}, getGameState: () => state, seamlessEnabled: () => true,
      stageUpdate: async() => {
        state.gamePaused = true
        throw new Error('network interrupted')
      }
    })
    expect(await updater.applyBreakingUpdate({ version: '100.0.0', commit: 'bbbbbbb' })).toBe('failed')
    expect(state.gamePaused).toBe(true)
  })

  it('[U99959] rejects a changed deploy before activating or checkpointing', async() => {
    const activateServiceWorker = vi.fn()
    const prepareReload = vi.fn()
    const updater = createLiveUpdater({
      ui: {}, seamlessEnabled: () => true, stageUpdate: async() => {}, activateServiceWorker, prepareReload,
      fetchImpl: async() => ({ ok: true, json: async() => ({ manifestVersion: 1, commit: 'ccccccc' }) })
    })
    expect(await updater.applyBreakingUpdate({ manifestVersion: 1, version: '100.0.0', commit: 'bbbbbbb' })).toBe('failed')
    expect(activateServiceWorker).not.toHaveBeenCalled()
    expect(prepareReload).not.toHaveBeenCalled()
  })
})

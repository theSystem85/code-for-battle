import { describe, expect, it, vi } from 'vitest'
import { createLiveSwapScheduler } from '../../src/pwa/liveSwapScheduler.js'
import { getLiveModule } from '../../src/pwa/liveModuleRegistry.js'

const oldManifest = {
  stateSchemaVersion: 1,
  modules: { 'update-notice': { url: '/assets/old-12345678.js', signature: 'old' } }
}

describe('live module swap scheduler', () => {
  it('[U05320] stages imports and atomically accepts same-schema modules without changing the state', async() => {
    const order = []
    const candidate = {
      hotSwappable: true,
      hotAccept: state => order.push(`accept:${state}`),
      safeUpdateText: () => 'new'
    }
    const scheduler = createLiveSwapScheduler({
      importModule: async url => {
        order.push(`import:${url}`)
        return candidate
      }
    })
    const next = { stateSchemaVersion: 1, modules: { 'update-notice': { url: '/assets/new-12345678.js', signature: 'new' } } }
    await expect(scheduler.stage(oldManifest, next)).resolves.toEqual(['update-notice'])
    expect(getLiveModule('update-notice')).not.toBe(candidate)
    const state = {}
    expect(scheduler.applyAtSafePoint(state)).toEqual({ status: 'applied', count: 1 })
    expect(state).toEqual({})
    expect(getLiveModule('update-notice')).toBe(candidate)
    expect(order).toEqual(['import:/assets/new-12345678.js', 'accept:null'])
  })

  it('[U05321] rejects non-swappable modules during staging so the updater can fall back to reload', async() => {
    const scheduler = createLiveSwapScheduler({ importModule: async() => ({}) })
    const next = { stateSchemaVersion: 1, modules: { 'update-notice': { url: '/assets/bad-12345678.js', signature: 'bad' } } }
    await expect(scheduler.stage(oldManifest, next)).rejects.toThrow('not hot-swappable')
    expect(scheduler.hasPending()).toBe(false)
  })

  it('[U09303] rejects an incompatible schema before importing and reports a missed safe point', async() => {
    const importModule = vi.fn(async() => ({ hotSwappable: true, safeUpdateText: () => 'updated' }))
    const discardStyles = vi.fn()
    const scheduler = createLiveSwapScheduler({ importModule, safePointTimeoutMs: 1 })
    await expect(scheduler.stage(oldManifest, { ...oldManifest, stateSchemaVersion: 2 })).rejects.toThrow('identical state schema')
    expect(importModule).not.toHaveBeenCalled()
    const next = { ...oldManifest, modules: { 'update-notice': { url: '/assets/new-12345678.js', signature: 'new' } } }
    await scheduler.stage(oldManifest, next, { discardStyles })
    await expect(scheduler.waitForApplication()).resolves.toMatchObject({ status: 'failed', count: 0 })
    expect(discardStyles).toHaveBeenCalledOnce()
    expect(scheduler.hasPending()).toBe(false)
  })

  it('[U09305] rejects arbitrary module URLs and incompatible registered module interfaces', async() => {
    const importModule = vi.fn(async() => ({ hotSwappable: true }))
    const scheduler = createLiveSwapScheduler({ importModule })
    const next = { ...oldManifest, modules: { 'update-notice': { url: 'https://example.invalid/module.js', signature: 'new' } } }
    await expect(scheduler.stage(oldManifest, next)).rejects.toThrow('immutable local asset URL')
    expect(importModule).not.toHaveBeenCalled()
    next.modules['update-notice'].url = '/assets/new-12345678.js'
    await expect(scheduler.stage(oldManifest, next)).rejects.toThrow('Invalid update-notice module interface')
    expect(scheduler.hasPending()).toBe(false)
  })

  it('[U05322] rolls the registry back and requests the reload fallback when acceptance fails', async() => {
    const previous = getLiveModule('update-notice')
    const fallback = vi.fn()
    const error = new Error('accept failed')
    const candidate = { hotSwappable: true, safeUpdateText: () => 'updated', hotAccept: () => { throw error } }
    const scheduler = createLiveSwapScheduler({ importModule: async() => candidate, onFailure: fallback })
    const next = { commit: 'bbbbbbb', stateSchemaVersion: 1, modules: { 'update-notice': { url: '/assets/bad-12345678.js', signature: 'bad-2' } } }
    await scheduler.stage(oldManifest, next)
    const result = scheduler.applyAtSafePoint({ schemaVersion: 1, gameState: {} })
    expect(result.status).toBe('failed')
    expect(result.error).toBe(error)
    expect(getLiveModule('update-notice')).toBe(previous)
    expect(fallback).toHaveBeenCalledWith(next, error)
  })
})

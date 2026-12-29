import {
  getLiveModule,
  replaceLiveModule,
  restoreLiveModule,
  validateLiveModule
} from './liveModuleRegistry.js'

let activeScheduler = null
const NO_LIVE_SWAP = Object.freeze({ status: 'none', count: 0 })

const LOCAL_MODULE = /^\/assets\/[\w.-]+-[\w-]{8,}\.js$/

// Use the browser module map and SRI. No eval, blob URLs or second runtime.
async function preloadVerified(entry) {
  const files = entry.preload
  if (!Array.isArray(files) || !files.length || files.length > 2 || files.at(-1)?.url !== entry.url ||
      files.some(file => !LOCAL_MODULE.test(file?.url) || !/^sha256-[A-Za-z0-9+/]{43}=$/.test(file.integrity))) {
    throw new Error('Invalid live module integrity manifest')
  }
  for (const file of files) {
    const link = document.createElement('link')
    if (!link.relList.supports('modulepreload')) throw new Error('Verified module preload unavailable')
    link.rel = 'modulepreload'
    link.href = file.url
    link.integrity = file.integrity
    let timer
    try {
      await new Promise((resolve, reject) => {
        link.onload = resolve
        link.onerror = () => reject(new Error('Could not verify the live module'))
        timer = setTimeout(() => reject(new Error('Timed out verifying the live module')), 15000)
        document.head.append(link)
      })
    } finally {
      clearTimeout(timer)
      link.remove()
    }
  }
}

export function createLiveSwapScheduler({
  importModule = url => import(/* @vite-ignore */ url),
  onFailure = () => {},
  safePointTimeoutMs = 10000
} = {}) {
  let pending = null
  let application = Promise.resolve(NO_LIVE_SWAP)
  let fallback = onFailure

  async function stage(previous, next, { canApply = () => true, verifyBuild, commitStyles = () => 0, discardStyles = () => {} } = {}) {
    if (pending) throw new Error('A live update is already pending')
    if (!Number.isSafeInteger(previous?.stateSchemaVersion) || previous.stateSchemaVersion !== next?.stateSchemaVersion) {
      throw new Error('Live swaps require an identical state schema')
    }
    const before = previous?.modules || {}
    const after = next?.modules || {}
    if (Object.keys(before).some(key => !(key in after))) throw new Error('A swappable module was removed')
    const changed = Object.keys(after).filter(key => before[key]?.signature !== after[key]?.signature)
    if (!changed.length) throw new Error('Safe JavaScript update has no changed swappable modules')
    const loaded = await Promise.all(changed.map(async key => {
      validateLiveModule(key, getLiveModule(key))
      if (!LOCAL_MODULE.test(after[key].url || '')) throw new Error('Live module must use an immutable local asset URL')
      if (next.manifestVersion) await preloadVerified(after[key])
      let timer
      const candidate = await Promise.race([
        importModule(after[key].url),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Timed out downloading the live module')), 15000)
        })
      ]).finally(() => clearTimeout(timer))
      validateLiveModule(key, candidate)
      return { key, candidate }
    }))
    // Verify after the last import, before publishing any pending work.
    if (verifyBuild) await verifyBuild()
    let settle
    application = new Promise(resolve => { settle = resolve })
    const swap = { loaded, canApply, commitStyles, discardStyles, settle, info: next }
    pending = swap
    swap.timeout = setTimeout(() => {
      if (pending !== swap) return
      pending = null
      swap.discardStyles()
      const error = new Error('No safe update point reached')
      swap.settle({ status: 'failed', count: 0, error })
      fallback(swap.info, error)
    }, safePointTimeoutMs)
    return changed
  }

  // Called once between animation frames, before any simulation tick starts.
  // Compatible modules leave the running state untouched; schema changes reload.
  // It is intentionally synchronous: imports finish during stage(), so no tick
  // can observe a partially swapped registry.
  function applyAtSafePoint() {
    if (!pending) return NO_LIVE_SWAP
    const swap = pending
    pending = null
    clearTimeout(swap.timeout)
    const applied = []
    function finish(result) {
      swap.settle(result)
      return result
    }
    if (!swap.canApply()) {
      swap.discardStyles()
      return finish({ status: 'deferred', count: 0 })
    }
    try {
      for (const item of swap.loaded) {
        const previous = getLiveModule(item.key)
        const handover = previous.hotDispose?.()
        replaceLiveModule(item.key, item.candidate)
        applied.push({ key: item.key, previous, handover })
        item.candidate.hotAccept?.(handover)
      }
      const swapped = swap.commitStyles()
      return finish({ status: 'applied', count: applied.length, ...(swapped ? { swapped } : {}) })
    } catch (error) {
      for (const item of applied.reverse()) {
        try { getLiveModule(item.key).hotDispose?.() } catch { /* Continue restoring the registry. */ }
        restoreLiveModule(item.key, item.previous)
        try { item.previous.hotAccept?.(item.handover) } catch { /* Still settle and offer recovery. */ }
      }
      swap.discardStyles()
      const result = finish({ status: 'failed', count: 0, error })
      fallback(swap.info, error)
      return result
    }
  }

  return {
    stage,
    applyAtSafePoint,
    waitForApplication: () => application,
    hasPending: () => Boolean(pending),
    setFallback(handler) { fallback = handler }
  }
}

export function setActiveLiveSwapScheduler(scheduler) {
  activeScheduler = scheduler
}

export function applyLiveSwapAtSafePoint(state) {
  return activeScheduler?.applyAtSafePoint(state) || NO_LIVE_SWAP
}

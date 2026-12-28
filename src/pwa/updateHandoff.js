import { isSeamlessUpdateEnabled } from './seamlessUpdateSettings.js'
import { downloadOfflineAssets, readCachedAsset, storeOfflineAsset } from './offlineAssetDownload.js'
import { OFFLINE_ASSETS_CACHE, OFFLINE_ASSET_FILL_HEADER } from './offlineAssetPlan.js'

export const UPDATE_CACHE_PREFIX = 'cfb-update-'
export const UPDATE_QUERY = 'cfb-update'
export const UPDATE_FRAME_KEY = 'cfb-update-frame'
const UPDATE_FRAME_SCALES = [1, 0.75, 0.5, 0.35, 0.25, 0.18, 0.125, 0.08, 0.05]

// Workbox uses revision query keys for mutable paths and exact URLs for
// fingerprinted Vite chunks. Never ignore the search on a mutable boot file.
async function indexBootCache(storage, names, origin) {
  const name = names.find(value => value.startsWith('workbox-precache-') && value.endsWith(origin + '/'))
  if (!name) return null
  const cache = await storage.open(name)
  const keys = new Map()
  for (const request of await cache.keys()) {
    const url = new URL(request.url)
    if (url.origin !== origin) continue
    const revision = url.searchParams.get('__WB_REVISION__')
    if (revision) keys.set(url.pathname + '?' + revision, request)
    else if (!url.search && /^\/assets\/.+-[\w-]{8,}\.(js|css)$/.test(url.pathname)) keys.set(url.pathname, request)
  }
  return async asset => {
    const key = keys.get(asset.url + '?' + asset.revision) || keys.get(asset.url)
    return key && cache.match(key)
  }
}

// Validate bytes even for reused entries. Revision labels alone cannot detect
// a host returning HTML for a missing chunk or an interrupted earlier deploy.
export async function verifyUpdateRuntime(cache, assets, fetchImpl, cryptoApi = globalThis.crypto) {
  const runtime = assets.filter(asset => /\.(html|js|css)$/.test(asset.url))
  if (!runtime.some(asset => asset.url === '/index.html') || !runtime.some(asset => asset.url.endsWith('.js'))) {
    throw new Error('Update shell or scripts missing')
  }
  for (const asset of runtime) {
    if (!asset.sha256 || !cryptoApi?.subtle) throw new Error('Cannot verify the staged runtime')
    const valid = async response => {
      if (response?.status !== 200) return false
      const digest = await cryptoApi.subtle.digest('SHA-256', await response.arrayBuffer())
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') === asset.sha256
    }
    if (await valid(await cache.match(asset.url))) continue
    // Repair a stale revision label only with verified bytes.
    const fresh = await fetchImpl(asset.url, { cache: 'no-store', headers: { [OFFLINE_ASSET_FILL_HEADER]: '1' } })
    if (!await valid(fresh.clone())) throw new Error('Update file did not match the build: ' + asset.url)
    await storeOfflineAsset(cache, asset, fresh)
  }
}

// A separate cache prevents staging from replacing imagery used by the live game.
export async function stageGameUpdate(info, { win = window, fetchImpl = (...args) => win.fetch(...args), onProgress } = {}) {
  if (!win.navigator?.serviceWorker?.controller || !win.caches) throw new Error('Updates require an active service worker. Reload the page once and try again.')
  const controller = new AbortController()
  let timer
  const stop = () => controller.abort()
  const reset = () => {
    clearTimeout(timer)
    timer = setTimeout(stop, 45000)
  }
  reset()
  win.addEventListener?.('pagehide', stop)
  win.addEventListener?.('offline', stop)
  try {
    return await downloadSnapshot(info, {
      win,
      fetchImpl: (url, options) => fetchImpl(url, { ...options, signal: controller.signal }),
      shouldContinue: () => !controller.signal.aborted,
      onProgress: progress => {
        if (controller.signal.aborted) return
        reset()
        onProgress?.(progress)
      }
    })
  } finally {
    clearTimeout(timer)
    win.removeEventListener?.('pagehide', stop)
    win.removeEventListener?.('offline', stop)
  }
}

async function downloadSnapshot(info, { win, fetchImpl, shouldContinue, onProgress }) {
  const response = await fetchImpl('/game-update-manifest.json', { cache: 'no-store' })
  if (!response.ok) throw new Error('Could not download the update manifest')
  const manifest = await response.json()
  if (manifest.commit !== info.commit || !manifest.assets?.length) throw new Error('The deploy changed. Check for updates again.')
  const cacheName = `${UPDATE_CACHE_PREFIX}${info.commit}`
  const cache = await win.caches.open(cacheName)
  const names = await win.caches.keys()
  const matchBoot = await indexBootCache(win.caches, names, win.location?.origin)
  const reusable = names.filter(name => name !== cacheName
    && (name.startsWith(UPDATE_CACHE_PREFIX) || name === OFFLINE_ASSETS_CACHE))
  const sources = await Promise.all(reusable.map(name => win.caches.open(name)))
  const result = await downloadOfflineAssets({
    assets: manifest.assets,
    cache,
    concurrency: 4,
    shouldContinue,
    fetchImpl: async(url, asset) => {
      const boot = await matchBoot?.(asset)
      if (boot?.status === 200) return boot
      for (const source of sources) {
        const cached = await readCachedAsset(source, url)
        if (cached?.revision === asset.revision) return cached.response
      }
      return fetchImpl(url, { cache: 'no-store', headers: { [OFFLINE_ASSET_FILL_HEADER]: '1' } })
    },
    onProgress
  })
  if (!result.complete) throw new Error('Update download incomplete. Your game is still running; try again.')
  if (info.manifestVersion) await verifyUpdateRuntime(cache, manifest.assets, fetchImpl)
  const current = await fetchImpl('/build-info.json', { cache: 'no-store' })
  if (!current.ok || (await current.json()).commit !== info.commit) throw new Error('The deploy changed during download. Try again.')
  return cacheName
}

export function showUpdateFrame(frame, { doc = document } = {}) {
  doc.getElementById('gameUpdateFrame')?.remove()
  const root = doc.createElement('div')
  root.id = 'gameUpdateFrame'
  root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#182126;pointer-events:auto;'
  for (const layer of frame.layers) {
    const image = doc.createElement('img')
    image.src = layer.src
    image.alt = ''
    image.style.cssText = `position:absolute;left:${layer.x}px;top:${layer.y}px;width:${layer.width}px;height:${layer.height}px;`
    root.appendChild(image)
  }
  doc.getElementById('liveUpdateProgress')?.remove()
  const bar = doc.createElement('progress')
  bar.id = 'liveUpdateProgress'
  bar.max = 1
  bar.setAttribute('aria-label', 'Restoring updated game')
  bar.style.cssText = 'position:absolute;top:env(safe-area-inset-top,0px);left:0;width:100%;height:5px;margin:0;accent-color:#e9b44c;'
  root.appendChild(bar)
  doc.body.appendChild(root)
  return root
}

// Called once, while paused, immediately after a fresh render so GPU canvas
// buffers have not been discarded. No capture work is added to the frame loop.
function captureCanvasLayer(canvas, scale, doc) {
  if (scale === 1) return canvas.toDataURL('image/webp', 0.85)
  const snapshot = doc.createElement('canvas')
  snapshot.width = Math.max(1, Math.round(canvas.width * scale))
  snapshot.height = Math.max(1, Math.round(canvas.height * scale))
  const context = snapshot.getContext('2d')
  if (!context) throw new Error('Could not create the update snapshot')
  context.drawImage(canvas, 0, 0, snapshot.width, snapshot.height)
  return snapshot.toDataURL('image/webp', 0.8)
}

function collectUpdateFrame({ win, doc, commit, scale }) {
  const layers = []
  for (const id of ['gameCanvasGL', 'gameCanvasGPU', 'gameCanvas', 'minimap']) {
    const canvas = doc.getElementById(id)
    if (!canvas || !canvas.width || !canvas.height || win.getComputedStyle(canvas).display === 'none') continue
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    layers.push({ src: captureCanvasLayer(canvas, scale, doc), x: rect.x, y: rect.y, width: rect.width, height: rect.height })
  }
  if (!layers.length) throw new Error('Could not preserve the battlefield view')
  return { layers, commit, createdAt: Date.now() }
}

export function captureUpdateFrame({ win = window, doc = document, commit } = {}) {
  let quotaError
  for (const scale of UPDATE_FRAME_SCALES) {
    const frame = collectUpdateFrame({ win, doc, commit, scale })
    try {
      // Canvas snapshots can exceed Safari's small per-value storage limit on
      // Retina displays. Retry at bounded resolutions rather than abandoning
      // the already-saved match and falling back to the loading screen.
      win.sessionStorage.setItem(UPDATE_FRAME_KEY, JSON.stringify(frame))
      showUpdateFrame(frame, { doc })
      return frame
    } catch (error) {
      quotaError = error
      try { win.sessionStorage.removeItem(UPDATE_FRAME_KEY) } catch { /* Retry with a smaller snapshot. */ }
      if (error?.name !== 'QuotaExceededError') throw error
    }
  }
  throw quotaError || new Error('Could not persist the update snapshot')
}

export function clearUpdateFrame({ win = window, doc = document } = {}) {
  try { win.sessionStorage?.removeItem(UPDATE_FRAME_KEY) } catch { /* Recovery must also work when storage is full or blocked. */ }
  doc.getElementById('gameUpdateFrame')?.remove()
}

export async function prepareRunningGameUpdate(info) {
  const [{ gameState }, { prepareForLiveUpdateReload }] = await Promise.all([
    import('../gameState.js'), import('../saveGame.js')
  ])
  const saved = await prepareForLiveUpdateReload()
  if (gameState.gameStarted && !gameState.gameOver && !saved) throw new Error('Could not save the running game')
  if (saved && isSeamlessUpdateEnabled()) {
    const { getCurrentGame } = await import('../game/currentGameAccessor.js')
    getCurrentGame()?.gameLoop?.renderUpdateSnapshot()
    captureUpdateFrame({ commit: info?.commit })
  }
}

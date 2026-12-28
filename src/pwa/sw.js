import { matchStagedUpdate } from './stagedUpdateRequest.js'
/* global self */
import versionInfo from '../version.json' with { type: 'json' }
import { APP_VERSION } from '../version.js'
import { cleanupOutdatedCaches, PrecacheController } from 'workbox-precaching'
import { Route, Router } from 'workbox-routing'
import { CacheFirst, NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies'
import { CacheableResponsePlugin } from 'workbox-cacheable-response'
import { ExpirationPlugin } from 'workbox-expiration'
import { RangeRequestsPlugin } from 'workbox-range-requests'
import { getNavigationShellPath, resolveDocumentNavigation } from './navigationFallback.js'
import {
  NAVIGATION_NETWORK_TIMEOUT_MS,
  OFFLINE_ASSETS_CACHE,
  SPRITE_DERIVATIVE_CACHE,
  SPRITE_DERIVATIVE_CACHE_MAX_ENTRIES,
  isImmutableSpriteDerivativeUrl
} from './offlineAssetPlan.js'
import {
  isAudioAssetPath,
  isBulkAssetPath,
  isNavigationDenylisted,
  isNetlifyDrawerRequest,
  isNetworkFirstMapDataPath,
  isOfflineAssetFillRequest,
  MAP_DATA_CACHE,
  isRuntimeFontRequest,
  shouldBypassServiceWorkerCache
} from './serviceWorkerCachePolicy.js'

// Resolve a complete update snapshot per browsing client. Ordinary requests
// continue through the same Workbox routes below.
const router = new Router()
const registerRoute = (match, handler) => router.registerRoute(new Route(match, handler))
self.addEventListener('fetch', event => {
  event.respondWith((async() => {
    const request = event.request
    // Use this worker's own revision even if another deploy lands during the save.
    if (request.mode === 'navigate' && new URL(request.url).searchParams.get('cfb-shell') === versionInfo.commit) {
      return boot.matchPrecache('/index.html')
    }
    const staged = await matchStagedUpdate(request, {
      clientId: event.clientId, clients: self.clients, cacheStorage: caches, origin: self.location.origin
    })
    if (staged) return staged
    return router.handleRequest({ request, event }) || fetch(request)
  })())
})

// Injected by vite-plugin-pwa. Hashed revisions mean an update fetches only changed files.
// This list is the boot shell only. Bulk assets are downloaded after activation.
const PRECACHE_MANIFEST = self.__WB_MANIFEST

// directoryIndex and cleanURLs would serve precached index.html for "/".
// Leaving them off lets a navigation hit the network first, so a deploy
// preview can still inject the Netlify Drawer. Offline falls back below.
const boot = new PrecacheController()
boot.addToCacheList(PRECACHE_MANIFEST)
registerRoute(
  ({ url, request }) => !isOfflineAssetFillRequest(request) && Boolean(boot.getCacheKeyForURL(url.href)),
  ({ request }) => boot.matchPrecache(request)
)
cleanupOutdatedCaches()

const appShell = boot.createHandlerBoundToURL('/index.html')
const sseShell = boot.createHandlerBoundToURL('/sse.html')
const audioCachePlugins = [
  new CacheableResponsePlugin({ statuses: [200] }),
  new RangeRequestsPlugin()
]

async function broadcast(message) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
  clients.forEach(client => {
    client.postMessage(message)
  })
}

// IMP-e4bb4bd188af45a6bcf46e104bb52804 Compare exact revision keys once.
// Workbox still validates responses and owns writes, activation and eviction.
async function reportPrecacheProgress(event) {
  const cache = await caches.open(boot.strategy.cacheName)
  const present = new Set((await cache.keys()).map(request => request.url))
  const keys = boot.getURLsToCacheKeys()
  const pending = [...keys].filter(([, key]) => !present.has(key))
  const total = keys.size
  let done = total - pending.length
  let next = 0
  function report() {
    const ready = done === total
    const percent = ready ? 100 : Math.floor(100 * done / total)
    return broadcast({ type: 'OFFLINE_PRECACHE', done, total, percent, ready, boot: true })
  }
  await report()
  async function download() {
    while (next < pending.length) {
      const [url, cacheKey] = pending[next++]
      const request = new Request(url, {
        credentials: 'same-origin',
        cache: url === cacheKey ? 'default' : 'reload',
        integrity: boot.getIntegrityForCacheKey(cacheKey)
      })
      await Promise.all(boot.strategy.handleAll({ request, event, params: { cacheKey } }))
      done++
      if (done === total || done % 8 === 0) await report()
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, pending.length) }, download))
}

// A new worker waits until the page asks it to take over. Never skipWaiting on install.
self.addEventListener('install', (event) => {
  event.waitUntil(reportPrecacheProgress(event))
})

self.addEventListener('activate', boot.activate)
self.addEventListener('activate', (event) => {
  event.waitUntil((async() => {
    const names = await caches.keys()
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
    const protectedUpdates = new Set(clients.map(client => new URL(client.url).searchParams.get('cfb-update')))
    // Keep the newest staged snapshot and snapshots still used by open tabs.
    const updates = names.filter(name => name.startsWith('cfb-update-'))
    const newestUpdate = updates[updates.length - 1]
    await Promise.all(updates.filter(name => name !== newestUpdate
      && !protectedUpdates.has(name.slice('cfb-update-'.length))).map(name => caches.delete(name)))
    await Promise.all(names
      .filter(name => name.startsWith('code-for-battle-cache-')
        || (name.startsWith('cfb-offline-assets-') && name !== OFFLINE_ASSETS_CACHE)
        || (name.startsWith('cfb-sprite-derivatives-') && name !== SPRITE_DERIVATIVE_CACHE))
      .map(name => caches.delete(name)))
    await self.clients.claim()
    await broadcast({ type: 'OFFLINE_PRECACHE', percent: 100, ready: true, boot: true })
  })())
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'GET_APP_VERSION') {
    event.ports?.[0]?.postMessage({ version: APP_VERSION, commit: versionInfo.commit, builtAt: versionInfo.builtAt })
  }
  if (event.data && event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting())
  }
})

// These lazy chunks are downloaded by offline sync rather than the boot precache.
registerRoute(
  ({ url, request }) => request.method === 'GET'
    && url.origin === self.location.origin
    && !isOfflineAssetFillRequest(request)
    && /\/audioCatalogue[^/]*\.(?:js|css)$/.test(url.pathname),
  new CacheFirst({ cacheName: OFFLINE_ASSETS_CACHE, plugins: [new CacheableResponsePlugin({ statuses: [200] })] })
)

registerRoute(
  ({ url, request }) => request.method === 'GET'
    && url.origin === self.location.origin
    && request.mode !== 'navigate'
    && !isOfflineAssetFillRequest(request)
    && isImmutableSpriteDerivativeUrl(url),
  new CacheFirst({
    cacheName: SPRITE_DERIVATIVE_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: SPRITE_DERIVATIVE_CACHE_MAX_ENTRIES, purgeOnQuotaError: true }),
      { handlerDidError: async({ request }) => (await (await caches.open(OFFLINE_ASSETS_CACHE)).match(request, { ignoreSearch: true })) || undefined }
    ]
  })
)

registerRoute(
  ({ url, request }) => shouldBypassServiceWorkerCache(url, request.method) || isNetlifyDrawerRequest(url),
  new NetworkOnly()
)

// Same-origin navigations try the network for a few seconds so a deploy
// preview can still inject the Netlify Drawer, then fall back to the
// precached shell. /api/ and /.netlify/ never receive the shell.
registerRoute(
  ({ request, url }) => request.mode === 'navigate' && !isNavigationDenylisted(url),
  (context) => resolveDocumentNavigation({
    request: context.request,
    denylisted: false,
    timeoutMs: NAVIGATION_NETWORK_TIMEOUT_MS,
    fetchImpl: (request) => fetch(request),
    shell: () => getNavigationShellPath(context.request.url) === '/sse.html' ? sseShell(context) : appShell(context)
  })
)

// Sprite sheets keep their names across deploys: network first, so a new
// deploy's index.json, tags and images are used immediately. Offline, fall
// back to this cache or to the downloaded offline-assets copy.
registerRoute(
  ({ url, request }) => request.method === 'GET'
    && url.origin === self.location.origin
    && request.mode !== 'navigate'
    && !isOfflineAssetFillRequest(request)
    && isNetworkFirstMapDataPath(url),
  new NetworkFirst({
    cacheName: MAP_DATA_CACHE,
    networkTimeoutSeconds: 4,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      { handlerDidError: async({ request }) => (await caches.match(request, { ignoreSearch: true })) || undefined }
    ]
  })
)

registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new StaleWhileRevalidate({
    cacheName: 'cfb-google-fonts-css',
    plugins: [new CacheableResponsePlugin({ statuses: [200] })]
  })
)

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'cfb-google-fonts',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 })
    ]
  })
)

// Fill requests are made by the page's resumable downloader. Leaving them
// unmatched lets the browser perform the page's own network request, which
// the page then stores with a revision. Safari <audio> Range requests are
// answered from that full 200 by RangeRequestsPlugin.
registerRoute(
  ({ url, request }) => request.method === 'GET'
    && url.origin === self.location.origin
    && !isOfflineAssetFillRequest(request)
    && isAudioAssetPath(url),
  new CacheFirst({
    cacheName: OFFLINE_ASSETS_CACHE,
    plugins: audioCachePlugins
  })
)

registerRoute(
  ({ url, request }) => request.method === 'GET'
    && url.origin === self.location.origin
    && request.mode !== 'navigate'
    && !isOfflineAssetFillRequest(request)
    && !shouldBypassServiceWorkerCache(url, request.method)
    && isBulkAssetPath(url)
    && !isAudioAssetPath(url),
  new CacheFirst({
    cacheName: OFFLINE_ASSETS_CACHE,
    plugins: [new CacheableResponsePlugin({ statuses: [200] })]
  })
)

registerRoute(
  ({ url, request }) => request.method === 'GET'
    && url.origin === self.location.origin
    && request.mode !== 'navigate'
    && !isOfflineAssetFillRequest(request)
    && !shouldBypassServiceWorkerCache(url, request.method)
    && !isRuntimeFontRequest(url)
    && !isBulkAssetPath(url),
  new CacheFirst({
    cacheName: 'cfb-runtime',
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 30 })
    ]
  })
)

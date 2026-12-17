// Run after npm run build. A real previous worker holds twelve older SVGs.
import { chromium } from 'playwright'
import express from 'express'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { once } from 'node:events'

const worker = readFileSync('dist/sw.js', 'utf8')
const old = new Map()
const previous = worker.replace(/"revision":"[a-f0-9]+","url":"(cursors\/[^"]+\.svg)"/g, (match, path) => {
  if (old.size >= 12) return match
  const body = readFileSync('dist/' + path, 'utf8') + '\n<!-- previous -->'
  old.set('/' + path, body)
  return '"revision":"' + createHash('md5').update(body).digest('hex') + '","url":"' + path + '"'
})
assert.equal(old.size, 12)
const trials = Number(process.argv[2] || 3)
assert.ok(Number.isInteger(trials) && trials > 0)
const results = []
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--mute-audio'] })
try {
  for (let trial = 0; trial < trials; trial++) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    })
    assert.match(gpu, /Apple M\d|NVIDIA|Radeon|Intel.*Graphics/i)
    assert.doesNotMatch(gpu, /swiftshader|llvmpipe|software/i)
    let updating = false
    const requests = []
    const app = express()
    app.get('/seed', (_, res) => res.send('<title>Install baseline</title>'))
    app.use((req, res, next) => {
      res.set('Cache-Control', 'no-store')
      if (updating) requests.push(req.path)
      if (req.path === '/sw.js') return res.type('js').send(updating ? worker : previous)
      if (!updating && old.has(req.path)) return res.type('svg').send(old.get(req.path))
      if (updating && old.has(req.path)) return setTimeout(next, 100)
      next()
    })
    app.use(express.static('dist'))
    app.use('/checks', express.static('src/pwa'))
    const server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    try {
      const origin = 'http://127.0.0.1:' + server.address().port
      await page.goto(origin + '/seed')
      await page.evaluate(async() => {
        await navigator.serviceWorker.register('/sw.js')
        await Promise.race([navigator.serviceWorker.ready,
          new Promise((_, reject) => setTimeout(() => reject(new Error('Baseline install timed out')), 30000))])
      })
      await page.waitForFunction(() => navigator.serviceWorker.controller)
      await page.addInitScript(() => {
        localStorage.setItem('cfb-last-loaded-version', '0.120.157')
        window.__RECORD_BOOT_TIMING = true
        const observer = new MutationObserver(() => {
          const root = document.getElementById('loadingScreen')
          if (!root) return
          const t = performance.now()
          window.shownAt ??= t
          if (!window.updateMap && document.getElementById('loadingScreenDetail')?.textContent === 'Generating the map'
            && root.querySelector('.release-digest--compact')) {
            window.updateMap = document.getElementById('loadingScreenVersion').textContent
          }
          if (root.dataset.phase === 'update-check') window.checkAt ??= t
          if (window.checkAt && root.dataset.phase !== 'update-check') window.checkedAt ??= t
          if (root.classList.contains('loading-screen--hidden') && window.gameInstance) {
            window.hiddenAt = t
            observer.disconnect()
          }
        })
        observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'data-phase'] })
      })
      updating = true
      await page.goto(origin + '/?seed=41&size=64&players=2&oreFields=8', { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => window.hiddenAt && window.gameState?.gameStarted, null, { timeout: 60000 })
      const timings = await page.evaluate(() => ({
        updateMap: window.updateMap,
        mapMs: Math.round(window.__bootTiming.marks.find(mark => mark.name === 'map-end').t
          - window.__bootTiming.marks.find(mark => mark.name === 'map-start').t),
        visibleMs: Math.round(window.hiddenAt - window.shownAt),
        checkMs: Math.round(window.checkedAt - window.checkAt)
      }))
      const changed = requests.filter(url => old.has(url))
      console.log(JSON.stringify({ gpu, trial, ...timings, changed: changed.length, requests: requests.length }))
      assert.match(timings.updateMap, /^Loading update v0\.120\.157 → v/)
      assert.equal(new Set(changed).size, old.size)
      assert.equal(changed.length, old.size)
      assert.deepEqual(requests.filter(url => url.startsWith('/cursors/') && !old.has(url)), [])
      assert.ok(timings.checkMs > 0)
      assert.equal(await page.evaluate(async() => !!(await navigator.serviceWorker.getRegistration()).waiting), false)
      const fresh = await page.evaluate(async paths => {
        const responses = await Promise.all(paths.map(path => fetch(path).then(response => response.text())))
        return responses.every(text => text.includes('<svg') && !text.includes('<!-- previous -->'))
      }, [...old.keys()])
      assert.ok(fresh, 'controller returned an obsolete asset')
      assert.equal(requests.filter(url => old.has(url)).length, old.size, 'updated assets missed the cache')
      // Exercise the real bulk synchronizer separately from the visible timer.
      const delta = await page.evaluate(async() => {
        const { downloadOfflineAssets } = await import('/checks/offlineAssetDownload.js')
        const { assets } = await (await fetch('/offline-assets-manifest.json')).json()
        const cache = await caches.open('benchmark-bulk')
        const calls = []
        const sync = () => downloadOfflineAssets({ assets, cache, fetchImpl: url => {
          calls.push(url)
          return fetch(url, { headers: { 'x-cfb-offline-fill': '1' } })
        } })
        if (!(await sync()).complete) throw new Error('incomplete initial sync')
        const first = calls.length
        calls.length = 0
        await cache.put(assets[0].url, new Response('old', { headers: { 'x-cfb-asset-revision': 'obsolete' } }))
        const start = performance.now()
        const result = await sync()
        return { first, total: assets.length, complete: result.complete, changed: calls.length,
          correct: calls[0] === assets[0].url, syncMs: Math.round(performance.now() - start) }
      })
      console.log(JSON.stringify(delta))
      results.push({ ...timings, syncMs: delta.syncMs })
      assert.ok(delta.complete && delta.correct && delta.first === delta.total && delta.changed === 1)
    } finally {
      await page.context().close()
      server.close()
      server.closeAllConnections()
    }
  }
} finally {
  await browser.close()
}

for (const field of ['visibleMs', 'checkMs', 'mapMs', 'syncMs']) {
  const values = results.map(row => row[field]).sort((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  console.log(field, 'median', (values[middle] + values[values.length - 1 - middle]) / 2)
}

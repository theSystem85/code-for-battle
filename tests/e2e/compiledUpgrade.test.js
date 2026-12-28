import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import mime from 'mime-types'

const { CFB_BUILD_A, CFB_BUILD_B } = process.env
test.skip(!CFB_BUILD_A || !CFB_BUILD_B, 'Requires two compiled live-update builds')

async function withDeploy(page, mode, run) {
  let rejectSnapshot = true
  let manifestReads = 0
  let root = CFB_BUILD_A
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
    if (!file.startsWith(resolve(root) + '/') || !existsSync(file)) return res.writeHead(404).end()
    res.setHeader('content-type', mime.lookup(file) || 'application/octet-stream')
    res.setHeader('cache-control', 'no-store')
    if (path === '/build-info.json' && root === CFB_BUILD_B) {
      const build = JSON.parse(readFileSync(file))
      build.update = { kind: ['slow', 'restart', 'paused'].includes(mode) ? 'breaking' : 'safe' }
      if (mode === 'race' && ++manifestReads > 1) build.commit = 'cccccccc'
      return res.end(JSON.stringify(build))
    }
    if (mode === 'restart' && path === '/game-update-manifest.json' && rejectSnapshot) {
      rejectSnapshot = false
      const snapshot = JSON.parse(readFileSync(file))
      snapshot.assets.find(asset => asset.url === '/index.html').sha256 = '0'.repeat(64)
      return res.end(JSON.stringify(snapshot))
    }
    const send = () => createReadStream(file).on('error', () => res.destroy()).pipe(res)
    if (root === CFB_BUILD_B && path.startsWith('/assets/live-update-notice-')) setTimeout(send, 900)
    else if (mode === 'slow' && root === CFB_BUILD_B && path === '/index.html') setTimeout(send, 9000)
    else send()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
    await page.goto(`http://127.0.0.1:${server.address().port}/?seed=23&size=64&players=1&tutorial=0`)
    await page.waitForFunction(() => window.gameState?.gameStarted && navigator.serviceWorker.controller)
    await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/)
    if (mode !== 'slow') await page.locator('#settingsSeamlessUpdates').evaluate(input => {
      input.checked = true
      input.dispatchEvent(new Event('change'))
    })
    root = CFB_BUILD_B
    const commit = JSON.parse(readFileSync(resolve(root, 'build-info.json'))).commit
    await page.evaluate(() => {
      window.gameState.money = 1234567
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await run(commit)
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

test('[E99951] @slow Reload now survives a slow worker install and resumes on the requested compiled build', async({ page }) => {
  await withDeploy(page, 'slow', async commit => {
    await page.getByRole('button', { name: 'Reload now' }).click({ timeout: 30000 })
    const start = Date.now()
    const result = page.locator('.live-update-bubble').filter({ hasText: /Updated to|Update failed/ })
    await expect(result).toBeVisible({ timeout: 60000 })
    await expect(result).toContainText(commit)
    await page.waitForFunction(() => window.gameState?.gameStarted && !window.gameState.gamePaused)
    expect(await page.evaluate(() => window.gameState.money)).toBeGreaterThanOrEqual(1234567)
    console.log('Click to restored game (ms)', Date.now() - start)
  })
})

test('[E99952] @slow compiled notice and CSS swap together with continuous play', async({ page }) => {
  await withDeploy(page, 'live', async commit => {
    const load = page.locator('#liveUpdateBubble').getByRole('button', { name: 'Load', exact: true })
    await expect(load).toBeVisible({ timeout: 30000 })
    const before = await page.evaluate(() => {
      window.originalGame = window.gameState
      window.interruptions = 0
      new window.MutationObserver(() => {
        if (document.querySelector('#gameUpdateFrame, #loadingScreen:not(.loading-screen--hidden)') || window.gameState.gamePaused) window.interruptions++
      }).observe(document.body, { childList: true, subtree: true, attributes: true })
      window.liveStart = Date.now()
      return window.gameState.gameTime
    })
    await load.click()
    await expect(page.locator('#liveUpdateProgress')).toBeVisible()
    await page.waitForFunction(time => window.gameState.gameTime > time, before)
    await expect(page.locator('#liveUpdateBubble')).toContainText('activated live')
    await expect(page.locator('#appVersion')).toContainText(commit)
    console.log('Live staging through notice (ms)', await page.evaluate(() => Date.now() - window.liveStart))
    expect(await page.evaluate(() => window.interruptions)).toBe(0)
    expect(await page.evaluate(() => ({
      sameGame: window.gameState === window.originalGame, paused: window.gameState.gamePaused,
      css: window.getComputedStyle(document.documentElement).getPropertyValue('--upgrade-probe').trim()
    }))).toEqual({ sameGame: true, paused: false, css: 'ready' })
  })
})

test('[E99953] @slow deploy changes during imports leave old styles and game running', async({ page }) => {
  await withDeploy(page, 'race', async commit => {
    await page.locator('#liveUpdateBubble').getByRole('button', { name: 'Load', exact: true }).click({ timeout: 30000 })
    await expect(page.locator('#liveUpdateBubble')).toContainText('deploy changed')
    await expect(page.locator('#appVersion')).not.toContainText(commit)
    await expect(page.locator('link[data-live-update]')).toHaveCount(0)
    expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(false)
  })
})

test('[E99954] @slow invalid staged shell stays playable and retry restores the compiled game', async({ page }) => {
  await withDeploy(page, 'restart', async commit => {
    await page.getByRole('button', { name: 'Reload now' }).click({ timeout: 30000 })
    await expect(page.locator('#liveUpdateBubble')).toContainText('did not match the build', { timeout: 45000 })
    expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(false)
    await page.evaluate(() => {
      window.gameState.money = 2345678
      const poll = setInterval(() => {
        if (!window.gameState.gamePaused) return
        sessionStorage.setItem('test-paused', String(Date.now()))
        clearInterval(poll)
      }, 10)
    })
    await page.addInitScript(() => {
      const poll = setInterval(() => {
        if (!window.gameState?.gameStarted || window.gameState.gamePaused || document.getElementById('gameUpdateFrame')) return
        window.restoredAt = Date.now()
        clearInterval(poll)
      }, 10)
    })
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.locator('#liveUpdateBubble')).toContainText('Updated to', { timeout: 45000 })
    await expect(page).toHaveURL(new RegExp('cfb-update=' + commit))
    await page.waitForFunction(() => window.restoredAt && window.gameState?.gameStarted && !window.gameState.gamePaused && !document.getElementById('gameUpdateFrame'))
    const restored = await page.evaluate(() => ({
      money: window.gameState.money,
      downtime: window.restoredAt - Number(sessionStorage.getItem('test-paused'))
    }))
    expect(restored.money).toBeGreaterThanOrEqual(2345678)
    expect(restored.downtime).toBeLessThan(45000)
    console.log('Pause to restored gameplay (ms)', restored.downtime)
  })
})

test('[E99955] @slow a paused game remains paused after the verified snapshot handoff', async({ page }) => {
  await withDeploy(page, 'paused', async commit => {
    await page.evaluate(() => { window.gameState.gamePaused = true })
    await page.getByRole('button', { name: 'Reload now' }).click({ timeout: 30000 })
    await expect(page.locator('#liveUpdateBubble')).toContainText('Updated to', { timeout: 60000 })
    await expect(page.locator('#liveUpdateBubble')).toContainText(commit)
    expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(true)
    expect(await page.evaluate(() => window.gameState.money)).toBeGreaterThanOrEqual(1234567)
  })
})

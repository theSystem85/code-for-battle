import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import mime from 'mime-types'

const { CFB_BUILD_A, CFB_BUILD_B } = process.env
test.skip(!CFB_BUILD_A || !CFB_BUILD_B, 'Requires two compiled live-update builds')

test('[E99951] @slow Reload now survives a slow worker install and resumes on the requested compiled build', async({ page }) => {
  let root = CFB_BUILD_A
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
    if (!file.startsWith(resolve(root) + '/') || !existsSync(file)) return res.writeHead(404).end()
    res.setHeader('content-type', mime.lookup(file) || 'application/octet-stream')
    res.setHeader('cache-control', 'no-store')
    if (path === '/build-info.json' && root === CFB_BUILD_B) {
      return res.end(JSON.stringify({ ...JSON.parse(readFileSync(file)), update: { kind: 'breaking' } }))
    }
    const send = () => createReadStream(file).on('error', () => res.destroy()).pipe(res)
    if (root === CFB_BUILD_B && path === '/index.html') setTimeout(send, 9000)
    else send()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
    await page.goto(`http://127.0.0.1:${server.address().port}/?seed=23&size=64&players=1&tutorial=0`)
    await page.waitForFunction(() => window.gameState?.gameStarted && navigator.serviceWorker.controller)
    await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/)
    root = CFB_BUILD_B
    const commit = JSON.parse(readFileSync(resolve(root, 'build-info.json'))).commit
    await page.evaluate(() => {
      window.gameState.money = 1234567
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.getByRole('button', { name: 'Reload now' }).click({ timeout: 30000 })
    const start = Date.now()
    const result = page.locator('.live-update-bubble').filter({ hasText: /Updated to|Update failed/ })
    await expect(result).toBeVisible({ timeout: 60000 })
    await expect(result).toContainText(commit)
    await page.waitForFunction(() => window.gameState?.gameStarted && !window.gameState.gamePaused)
    expect(await page.evaluate(() => window.gameState.money)).toBeGreaterThanOrEqual(1234567)
    console.log('Click to restored game (ms)', Date.now() - start)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

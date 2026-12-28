import { test, expect } from '@playwright/test'

// Run with npm run test:e2e:native against the actual packaged entry point.
test('[E99821] startup uses browser offline controls or a bundled game with background pause', async({ page }) => {
  const bundled = process.env.CFB_NATIVE_PREVIEW === '1'
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return ['localhost', '127.0.0.1'].includes(url.hostname) ? route.continue() : route.abort()
  })
  const errors = []
  const requests = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => requests.push(new URL(request.url()).pathname))
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=23&size=64&players=1&tutorial=0')
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/)
  await expect.poll(() => page.evaluate(() => Boolean(window.gameState?.gameStarted))).toBe(true)
  await expect(page.locator('#gameCanvas')).toBeVisible()
  if (!bundled) {
    await expect(page.locator('#offlineModeButton')).toBeVisible()
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/site.webmanifest')
    expect(errors).toEqual([])
    return
  }
  await expect(page.locator('#offlineModeButton')).toBeHidden()
  await expect(page.locator('#multiplayerSettings')).toBeHidden()
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then(list => list.length))).toBe(0)
  expect(requests).not.toContain('/build-info.json')
  expect(requests).not.toContain('/sw.js')
  const paused = await page.evaluate(() => {
    if (window.gameState.gamePaused) document.getElementById('pauseBtn').click()
    const playing = !window.gameState.gamePaused
    window.dispatchEvent(new Event('pagehide'))
    window.dispatchEvent(new Event('pageshow'))
    return playing && window.gameState.gamePaused
  })
  expect(paused).toBe(true)
  expect(errors).toEqual([])
})

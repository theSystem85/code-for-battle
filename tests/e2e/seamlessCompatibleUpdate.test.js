import { expect, test } from '@playwright/test'

test('[E09302] Automatically stages compatible changed modules while playable and reports only the safe-point commit', async({ page }) => {
  const base = {
    version: '0.1.0', commit: 'aaaaaaaa', stateSchemaVersion: 1,
    jsSignature: 'old-js', coreJsSignature: 'same-core',
    css: { 'html:0': '/assets/probe-old.css' },
    modules: { 'update-notice': { url: '/assets/update-notice-aaaaaaaa.js', signature: 'old' } }
  }
  const next = {
    ...base, version: '0.1.1', commit: 'bbbbbbbb', jsSignature: 'new-js',
    update: { kind: 'safe' }, css: { 'html:0': '/assets/probe-new.css' },
    modules: { 'update-notice': { url: '/assets/update-notice-bbbbbbbb.js', signature: 'new' } }
  }
  let offered = base
  let releaseModule
  let moduleRequested = false
  const moduleGate = new Promise(resolve => { releaseModule = resolve })
  await page.route('**/synthetic-live-update.html', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><link rel="stylesheet" href="/assets/probe-old.css"><div id="probe">probe</div><span id="appVersion">0.1.0 (aaaaaaaa)</span>'
  }))
  await page.route('**/build-info.json?*', route => route.fulfill({ json: offered }))
  await page.route('**/assets/probe-old.css', route => route.fulfill({ contentType: 'text/css', body: '#probe { font-size: 10px; }' }))
  await page.route('**/assets/probe-new.css', route => route.fulfill({ contentType: 'text/css', body: '#probe { font-size: 12px; }' }))
  await page.route('**/assets/update-notice-bbbbbbbb.js*', async route => {
    moduleRequested = true
    await moduleGate
    await route.fulfill({ contentType: 'text/javascript', body: 'export const hotSwappable = true; export const safeUpdateText = () => "Updated at safe point";' })
  })
  await page.goto('/synthetic-live-update.html')
  await page.evaluate(async old => {
    const { createLiveUpdater } = await import('/src/pwa/liveUpdate.js')
    window.fixtureState = { gameStarted: true, gamePaused: false, credits: 42 }
    window.fixtureReloads = 0
    window.fixtureTicks = 0
    setInterval(() => { if (!window.fixtureState.gamePaused) window.fixtureTicks++ }, 10)
    window.fixtureUpdater = createLiveUpdater({
      running: old, runningSchema: 1, getGameState: () => window.fixtureState,
      seamlessEnabled: () => true,
      reload: () => { window.fixtureReloads++ }
    })
    await window.fixtureUpdater.check()
  }, base)
  offered = next
  await page.evaluate(() => { window.application = window.fixtureUpdater.check() })
  const ticks = await page.evaluate(() => window.fixtureTicks)
  await expect(page.getByRole('button', { name: 'Load', exact: true })).toHaveCount(0)
  await expect.poll(() => moduleRequested).toBe(true)
  await expect.poll(() => page.evaluate(() => window.fixtureTicks)).toBeGreaterThan(ticks)
  await expect(page.locator('#probe')).toHaveCSS('font-size', '10px')
  await expect(page.locator('#appVersion')).toContainText('aaaaaaaa')
  releaseModule()
  await expect.poll(() => page.evaluate(() => window.fixtureUpdater.swapScheduler.hasPending())).toBe(true)
  await expect(page.locator('#appVersion')).toContainText('aaaaaaaa')
  const result = await page.evaluate(() => window.fixtureUpdater.swapScheduler.applyAtSafePoint(window.fixtureState))
  expect(await page.evaluate(() => window.application)).toBe('hot')
  expect(result).toEqual({ status: 'applied', count: 1, swapped: 1 })
  await expect(page.locator('#appVersion')).toContainText('bbbbbbbb')
  await expect(page.locator('#probe')).toHaveCSS('font-size', '12px')
  await expect(page.locator('#liveUpdateBubble')).toContainText('Updated at safe point')
  expect(await page.evaluate(() => ({ credits: window.fixtureState.credits, paused: window.fixtureState.gamePaused, reloads: window.fixtureReloads }))).toEqual({ credits: 42, paused: false, reloads: 0 })
})

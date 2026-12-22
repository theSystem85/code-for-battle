import { expect, test } from '@playwright/test'

async function offerDelayedUpdate(page, { fail = false } = {}) {
  await page.goto('/?seed=41&size=64&players=2&oreFields=8')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop)
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/)
  await page.evaluate(async fail => {
    const [{ createLiveUpdater }, { APP_VERSION }] = await Promise.all([
      import('/src/pwa/liveUpdate.js'), import('/src/version.js')
    ])
    const [major, minor, patch] = APP_VERSION.split('.').map(Number)
    const info = { commit: 'aaaaaaaa', version: `${major}.${minor}.${patch + 1}` }
    const gate = new Promise(resolve => { window.__finishDelayedSave = resolve })
    window.__saveStarted = false
    window.__reloadRequested = false
    window.__savedGameWasPaused = false
    window.__paintAtWorkerStart = null
    const updater = createLiveUpdater({
      seamlessEnabled: () => false,
      fetchImpl: async() => ({ ok: true, json: async() => info }),
      getGameState: () => window.gameState,
      activateServiceWorker: async() => {
        const overlay = document.getElementById('loadingScreen')
        window.__paintAtWorkerStart = {
          opacity: window.getComputedStyle(overlay).opacity,
          topmost: Boolean(document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)?.closest('#loadingScreen'))
        }
      },
      prepareReload: async() => {
        window.__saveStarted = true
        window.__savedGameWasPaused = window.gameState.gamePaused
        await gate
        if (fail) throw new Error('Simulated checkpoint failure')
      },
      reload: () => { window.__reloadRequested = true }
    })
    await updater.check()
  }, fail)
}

test('[E00340] Reload now paints the normal loading screen before starting a delayed checkpoint and keeps it until reload', async({ page }) => {
  await offerDelayedUpdate(page)
  await page.getByRole('button', { name: 'Reload now', exact: true }).click()
  await expect(page.locator('#loadingScreen')).toHaveAttribute('data-phase', 'update-reload')
  await expect(page.locator('#loadingScreen')).toHaveAttribute('aria-hidden', 'false')
  await page.waitForFunction(() => window.__saveStarted)
  expect(await page.evaluate(() => window.__paintAtWorkerStart)).toEqual({ opacity: '1', topmost: true })
  expect(await page.evaluate(() => window.__savedGameWasPaused)).toBe(true)
  expect(await page.evaluate(() => window.__reloadRequested)).toBe(false)
  await page.evaluate(() => window.__finishDelayedSave())
  await page.waitForFunction(() => window.__reloadRequested)
  await expect(page.locator('#loadingScreen')).toHaveAttribute('aria-hidden', 'false')
})

test('[E00341] Sidebar Load paints feedback before saving and restores gameplay after a checkpoint failure', async({ page }) => {
  await offerDelayedUpdate(page, { fail: true })
  await page.locator('#liveUpdateStatus').getByRole('button', { name: 'Load', exact: true }).click()
  await page.waitForFunction(() => window.__saveStarted)
  expect(await page.evaluate(() => window.__paintAtWorkerStart)).toEqual({ opacity: '1', topmost: true })
  await expect(page.locator('#loadingScreen')).toHaveAttribute('aria-hidden', 'false')
  await page.evaluate(() => window.__finishDelayedSave())
  await expect(page.getByText('Update failed: Simulated checkpoint failure', { exact: true })).toBeVisible()
  await expect(page.locator('#loadingScreen')).toHaveAttribute('aria-hidden', 'true')
  expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(false)
  expect(await page.evaluate(() => window.__reloadRequested)).toBe(false)
})

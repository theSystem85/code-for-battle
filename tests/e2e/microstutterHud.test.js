import { test, expect } from '@playwright/test'

test('[E08951] P-key HUD counts long active frame intervals but not paused frames', async({ page }) => {
  await page.goto('/?tutorial=0&seed=11&size=100&players=2')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop?.allAssetsLoaded &&
    document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'), null, { timeout: 45000 })
  await page.evaluate(() => {
    window.gameState.gamePaused = false
    window.gameInstance.gameLoop.resumeFromPause()
  })
  await page.waitForFunction(() => window.gameInstance.gameLoop.bootFrameEnded === true)
  const overlay = page.locator('#fpsDisplay')
  if (!await overlay.isVisible()) await page.keyboard.press('p')
  await expect(overlay).toBeVisible()
  const row = page.locator('#frameMicrostutters')
  await expect(row).toHaveText(/^Microstutters \(10s\): \d+$/)

  // Deliberately create a long callback to exercise the real frame feed, not
  // to make a hardware performance claim. Reset only the test's counter.
  await page.evaluate(async() => {
    window.gameInstance.gameLoop.fpsDisplay.resetMicrostutters()
    await new Promise(resolve => requestAnimationFrame(() => {
      const end = performance.now() + 80
      while (performance.now() < end) { /* deliberate test stall */ }
      requestAnimationFrame(resolve)
    }))
  })
  await expect.poll(async() => Number((await row.textContent()).split(': ')[1]), { timeout: 4000 }).toBeGreaterThan(0)

  await page.evaluate(async() => {
    window.gameState.gamePaused = true
    window.gameInstance.gameLoop.fpsDisplay.resetMicrostutters()
    await new Promise(resolve => requestAnimationFrame(() => {
      const end = performance.now() + 80
      while (performance.now() < end) { /* deliberate test stall */ }
      requestAnimationFrame(resolve)
    }))
  })
  await expect(row).toHaveText('Microstutters (10s): 0', { timeout: 4000 })
  await page.keyboard.press('p')
  await expect(overlay).toBeHidden()
})

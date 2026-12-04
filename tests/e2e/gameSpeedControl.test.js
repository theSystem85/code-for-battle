import { test, expect } from '@playwright/test'

async function loadReadyGame(page) {
  await page.addInitScript(() => {
    localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('tutorial-progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })

  await page.goto('/?seed=11')
  await page.waitForSelector('#gameCanvas', { state: 'visible' })
  // gameStarted flips before the sidebar listeners attach. Wait until the
  // loading overlay is gone so the speed slider is wired.
  await page.locator('#loadingScreen').waitFor({ state: 'hidden', timeout: 90000 })
  await page.waitForFunction(() => window.gameState?.gameStarted === true && window.gameInstance?.gameLoop)
  await page.evaluate(() => {
    window.gameState.gamePaused = false
  })
}

test.describe('Game speed control', () => {
  test('[E00048] updates simulation rate from the sidebar input without freezing render cadence', { tag: ['@slow'] }, async({ page }) => {
    await loadReadyGame(page)

    const speedInput = page.locator('#speedMultiplier')
    await expect(speedInput).toBeVisible()

    const baseline = await page.evaluate(async() => {
      const startGameTime = window.gameState.gameTime
      const startFrames = window.gameState.frameCount
      await new Promise(resolve => setTimeout(resolve, 1200))
      return {
        gameTimeDelta: window.gameState.gameTime - startGameTime,
        frameDelta: window.gameState.frameCount - startFrames
      }
    })

    await speedInput.evaluate(input => {
      input.value = '2'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })

    const boosted = await page.evaluate(async() => {
      const startGameTime = window.gameState.gameTime
      const startFrames = window.gameState.frameCount
      await new Promise(resolve => setTimeout(resolve, 1200))
      return {
        speedMultiplier: window.gameState.speedMultiplier,
        gameTimeDelta: window.gameState.gameTime - startGameTime,
        frameDelta: window.gameState.frameCount - startFrames
      }
    })

    expect(boosted.speedMultiplier).toBe(2)
    expect(boosted.gameTimeDelta).toBeGreaterThan(baseline.gameTimeDelta * 1.6)
    expect(boosted.frameDelta).toBeGreaterThan(0)
    expect(Math.abs(boosted.frameDelta - baseline.frameDelta)).toBeLessThan(Math.max(20, baseline.frameDelta * 0.35))
  })
})

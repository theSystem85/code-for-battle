import { test, expect } from '@playwright/test'

async function loadReadyGame(page) {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })

  await page.goto('/?seed=11')
  await page.waitForSelector('#gameCanvas', { state: 'visible' })
  // gameStarted flips before the sidebar listeners attach. Wait until the
  // loading overlay is gone so the speed slider is wired.
  await page.locator('#loadingScreen').waitFor({ state: 'hidden', timeout: 90000 })
  await page.waitForFunction(() => window.gameState?.gameStarted === true && window.gameInstance?.gameLoop)
  await expect(page.getByRole('region', { name: 'Choose your input method' })).toBeHidden()
  await page.evaluate(() => {
    window.gameState.gamePaused = false
  })
}

// The simulation deliberately clips slow foreground frames to 100 ms. Measure
// against the time actually offered to the game, not a window of timer callbacks.
async function sampleGame(page) {
  return page.evaluate(async() => {
    const { gameState, gameInstance: { gameLoop } } = window
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
    await nextFrame()
    const startGameTime = gameState.gameTime
    const startFrames = gameState.frameCount
    const start = performance.now()
    const end = start + 1200
    let previousFrameTime = gameLoop.lastFrameTime
    let simulationInputMs = 0

    while (performance.now() < end) {
      await nextFrame()
      const currentFrameTime = gameLoop.lastFrameTime
      simulationInputMs += Math.min(Math.max(0, currentFrameTime - previousFrameTime), 100)
      previousFrameTime = currentFrameTime
    }

    return {
      speedMultiplier: gameState.speedMultiplier,
      gameTimeDelta: gameState.gameTime - startGameTime,
      frameDelta: gameState.frameCount - startFrames,
      simulationInputMs,
      elapsedMs: performance.now() - start
    }
  })
}

test.describe('Game speed control', () => {
  test('[E00048] updates simulation rate from the sidebar input without freezing render cadence', { tag: ['@slow'] }, async({ page }) => {
    await loadReadyGame(page)

    const speedInput = page.locator('#speedMultiplier')
    await expect(speedInput).toBeVisible()

    const baseline = await sampleGame(page)

    await speedInput.evaluate(input => {
      input.value = '2'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })

    const boosted = await sampleGame(page)

    expect(baseline.speedMultiplier).toBe(1)
    expect(boosted.speedMultiplier).toBe(2)
    expect(baseline.simulationInputMs).toBeGreaterThan(0)
    expect(boosted.simulationInputMs).toBeGreaterThan(0)
    expect(baseline.gameTimeDelta).toBeGreaterThan(0)
    expect(boosted.gameTimeDelta / boosted.simulationInputMs).toBeGreaterThan(
      baseline.gameTimeDelta / baseline.simulationInputMs * 1.6
    )

    const baselineFps = baseline.frameDelta / baseline.elapsedMs * 1000
    const boostedFps = boosted.frameDelta / boosted.elapsedMs * 1000
    expect(baselineFps).toBeGreaterThan(0)
    expect(boostedFps).toBeGreaterThan(0)
    expect(Math.abs(boostedFps - baselineFps)).toBeLessThan(Math.max(20 / 1.2, baselineFps * 0.35))
  })
})

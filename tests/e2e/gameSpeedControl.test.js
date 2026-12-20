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

// Use identical frame input for the speed assertion. Under host contention,
// the production loop caps catch-up at five ticks; wall-clock FPS sampling
// must not mistake that safety limit for a broken speed control.
async function sampleSimulation(page) {
  return page.evaluate(() => {
    const { gameState, gameInstance: { gameLoop } } = window
    const schedule = gameLoop.scheduleNextFrame
    gameLoop.cancelScheduledFrame()
    gameLoop.scheduleNextFrame = () => {}
    try {
      const start = performance.now()
      const before = gameState.gameTime
      gameLoop.lastFrameTime = start
      gameState.simulationAccumulator = 0
      for (let frame = 1; frame <= 60; frame++) {
        gameLoop.animate(start + frame * 8)
      }
      return gameState.gameTime - before
    } finally {
      gameLoop.lastFrameTime = performance.now()
      gameLoop.scheduleNextFrame = schedule
      gameLoop.scheduleNextFrame()
    }
  })
}

async function sampleRenderCadence(page) {
  return page.evaluate(async() => {
    const startFrames = window.gameState.frameCount
    const start = performance.now()
    const end = start + 1200
    while (performance.now() < end) await new Promise(resolve => requestAnimationFrame(resolve))
    return (window.gameState.frameCount - startFrames) / (performance.now() - start) * 1000
  })
}

test.describe('Game speed control', () => {
  test('[E00048] updates simulation rate from the sidebar input without freezing render cadence', { tag: ['@slow'] }, async({ page }) => {
    await loadReadyGame(page)

    const speedInput = page.locator('#speedMultiplier')
    await expect(speedInput).toBeVisible()

    expect(await page.evaluate(() => window.gameState.speedMultiplier)).toBe(1)
    const baseline = await sampleSimulation(page)
    const baselineFps = await sampleRenderCadence(page)

    await speedInput.evaluate(input => {
      input.value = '2'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(await page.evaluate(() => window.gameState.speedMultiplier)).toBe(2)
    const boosted = await sampleSimulation(page)
    // 480 ms of input evaluates the real fixed-step update in each run, with
    // tolerance only for the fixed-step phase at each sample boundary.
    const fixedStepSeconds = await page.evaluate(() => (window.gameState.simulationStepMs || 1000 / 60) / 1000)
    expect(Math.abs(baseline - 0.48)).toBeLessThanOrEqual(fixedStepSeconds + 1e-8)
    expect(Math.abs(boosted - 0.96)).toBeLessThanOrEqual(fixedStepSeconds + 1e-8)
    expect(boosted).toBeGreaterThan(baseline * 1.6)

    const boostedFps = await sampleRenderCadence(page)
    expect(baselineFps).toBeGreaterThan(0)
    expect(boostedFps).toBeGreaterThan(0)
    expect(Math.abs(boostedFps - baselineFps)).toBeLessThan(Math.max(20 / 1.2, baselineFps * 0.35))
  })
})

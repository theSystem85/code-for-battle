import { expect, test } from '@playwright/test'

async function verifyLaunch(browser, testInfo, width) {
  test.setTimeout(120000)
  const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: width === 390, hasTouch: width === 390, storageState: 'tests/e2e/headlessMutedStorageState.json' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.addInitScript(() => {
      const originalDrawImage = window.CanvasRenderingContext2D.prototype.drawImage
      window.civilianLaunchDraws = 0
      window.CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
        if (image instanceof window.HTMLCanvasElement && args.length === 2 &&
          [57, 114, 171, 228].includes(image.width) && image.height === image.width * 92 / 57) {
          window.civilianLaunchDraws++
        }
        return originalDrawImage.call(this, image, ...args)
      }
      localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    })
    await page.goto('/?civilianLaunchTest&seed=212&size=64&players=2')
    await page.waitForFunction(() => window.gameState?.gameStarted)
    await page.locator('#loadingScreen').waitFor({ state: 'hidden', timeout: 60000 })
    await page.evaluate(async() => {
      document.getElementById('benchmarkModalCloseBtn')?.click()
      await (await import('/src/saveGame.js')).loadGame('builtin:Full_Base_Test')
    })
    await page.waitForFunction(() => window.gameState?.buildings?.some(b => b.type === 'rocketLaunchBase' && b.owner === window.gameState.humanPlayer))
    await page.evaluate(() => {
      const canvas = document.querySelector('#gameCanvas')
      window.gameState.scrollOffset.x = 2000 - canvas.clientWidth / 2
      window.gameState.scrollOffset.y = 0
      window.setInterval(() => document.querySelector('.skip-video-btn')?.click(), 300)
    })
    // Let the built-in scenario settle and its map camera reach the selected base.
    await page.waitForTimeout(2200)
    const panel = page.getByText('Civilian launch · owner visual test', { exact: true }).locator('..')
    await expect(panel).toBeVisible()
    for (const [title, elapsed] of [['Launch', 4000], ['Booster', 6500], ['Ship', 7500], ['Stop', 400]]) {
      const before = await page.evaluate(() => window.civilianLaunchDraws)
      const loaded = title === 'Launch' ? page.waitForResponse(r => r.url().endsWith('/civilian_launch.webp') && r.ok()) : Promise.resolve()
      await panel.getByRole('button', { name: title, exact: true }).click({ timeout: 5000 })
      await loaded
      if (title !== 'Stop') {
        await expect.poll(() => page.evaluate(() => window.civilianLaunchDraws), { timeout: 10000 }).toBeGreaterThan(before)
      }
      const start = await page.evaluate(() => window.gameState.simulationTime)
      await page.waitForFunction(t => window.gameState.simulationTime >= t, start + elapsed)
      await expect(panel.getByText('Civilian launch · owner visual test', { exact: true })).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath(`${title}.png`) })
    }
    const initial = await page.evaluate(() => window.civilianLaunchDraws)
    await panel.getByRole('button', { name: 'Replay', exact: true }).click({ timeout: 5000 })
    await expect.poll(() => page.evaluate(() => window.civilianLaunchDraws), { timeout: 10000 }).toBeGreaterThan(initial)
    await page.evaluate(() => { window.gameState.scrollOffset.x += 120 })
    await panel.getByRole('button', { name: 'Stop', exact: true }).click({ timeout: 5000 })
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
}

test('[E10040] previews the civilian launch on the existing owned map base at desktop width', async({ browser }, testInfo) => {
  await verifyLaunch(browser, testInfo, 1280)
})

test('[E10041] previews the civilian launch on the existing owned map base at phone width', async({ browser }, testInfo) => {
  await verifyLaunch(browser, testInfo, 390)
})

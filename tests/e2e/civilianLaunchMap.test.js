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
      let collecting = null
      window.civilianLaunchDraws = 0
      window.civilianLaunchFrame = null
      window.CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
        if (image instanceof window.HTMLCanvasElement && args.length === 2) {
          if ([57, 114, 171, 228].includes(image.width) && image.height === image.width * 92 / 57) {
            collecting = { ctx: this, ratio: image.width / 57, layers: [], time: window.gameState?.simulationTime, scrollY: window.gameState?.scrollOffset?.y }
          }
          if (collecting?.ctx === this) {
            const matrix = this.getTransform()
            const ratio = collecting.ratio
            const width = image.width / ratio, height = image.height / ratio
            collecting.layers.push({
              width, height, alpha: this.globalAlpha, rotation: Math.atan2(matrix.b, matrix.a),
              anchorX: matrix.e / ratio, anchorY: matrix.f / ratio
            })
            if (width === 31 && height === 15) {
              window.civilianLaunchFrame = { layers: collecting.layers, time: collecting.time, scrollY: collecting.scrollY }
              window.civilianLaunchDraws++
              collecting = null
            }
          }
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
      window.gameState.scrollOffset.y = 80
      window.setInterval(() => document.querySelector('.skip-video-btn')?.click(), 300)
    })
    // Let the built-in scenario settle and its map camera reach the selected base.
    await page.waitForTimeout(2200)
    const panel = page.getByText('Civilian launch · owner visual test', { exact: true }).locator('..')
    await expect(panel).toBeVisible()
    const frame = () => page.evaluate(() => window.civilianLaunchFrame)
    const smoke = f => f.layers.filter(layer => layer.width / layer.height > 1.5 && layer.width / layer.height < 1.75)
    const lower = f => f.layers.find(layer => layer.width / layer.height > 0.30 && layer.width / layer.height < 0.41)
    const upper = f => f.layers.find(layer => layer.width < 28 && layer.width / layer.height > 0.54 && layer.width / layer.height < 0.65 && layer.height > 25)
    const startExcerpt = async title => {
      const before = await page.evaluate(() => window.civilianLaunchDraws)
      const loaded = title === 'Launch' ? page.waitForResponse(r => r.url().endsWith('/civilian_launch.webp') && r.ok()) : Promise.resolve()
      await panel.getByRole('button', { name: title, exact: true }).click({ timeout: 5000 })
      await loaded
      await expect.poll(() => page.evaluate(() => window.civilianLaunchDraws), { timeout: 10000 }).toBeGreaterThan(before)
      return page.evaluate(() => window.gameState.simulationTime)
    }
    const waitElapsed = async(start, elapsed) => {
      await page.waitForFunction(t => window.civilianLaunchFrame?.time >= t, start + elapsed)
      return frame()
    }
    const toggleSmoke = async enabled => {
      await page.evaluate(value => {
        const checkbox = document.querySelector('#settingsSmokeToggle')
        checkbox.checked = value
        checkbox.dispatchEvent(new Event('change', { bubbles: true }))
      }, enabled)
      await page.waitForFunction(async value => (await import('/src/config.js')).SMOKE_RENDERING_ENABLED === value, enabled)
    }

    await toggleSmoke(true)
    const launchStart = await startExcerpt('Launch')
    const dock = await waitElapsed(launchStart, 800)
    expect(lower(dock).height).toBeCloseTo(40, 0)
    const smoky = await waitElapsed(launchStart, 2700)
    expect(smoke(smoky).length).toBeGreaterThanOrEqual(5)
    expect(smoke(await waitElapsed(launchStart, 3050))).not.toEqual(smoke(smoky))
    await page.screenshot({ path: testInfo.outputPath('Launch-smoke.png') })
    await toggleSmoke(false)
    await expect.poll(async() => smoke(await frame()).length).toBe(0)
    expect(lower(await frame())).toBeDefined()
    await page.screenshot({ path: testInfo.outputPath('Launch-smoke-off.png') })
    await toggleSmoke(true)
    const high = await waitElapsed(launchStart, 5400)
    expect(lower(high).height).toBeGreaterThan(54)
    expect(lower(high).rotation).toBeGreaterThan(0.10)
    await page.screenshot({ path: testInfo.outputPath('Launch-ascent.png') })

    // Pan toward the north during flight. The original upper world-space
    // boundary stays fixed (80), not the new camera's top (0).
    await page.evaluate(() => { window.gameState.scrollOffset.y = 0 })
    const panned = await waitElapsed(launchStart, 6200)
    expect(panned.scrollY).toBe(0)
    const tailWorldY = lower(panned).anchorY + panned.scrollY
    expect(tailWorldY).toBeGreaterThan(40)
    expect(tailWorldY).toBeLessThan(110)
    await page.screenshot({ path: testInfo.outputPath('Launch-fixed-edge.png') })
    await waitElapsed(launchStart, 7500)
    expect(lower(await frame())).toBeUndefined()
    await page.screenshot({ path: testInfo.outputPath('Launch-ended.png') })

    // Separate actual map excerpts show a large, inclined incoming sprite
    // from the top, then the original docked artwork at the same pad.
    const boosterStart = await startExcerpt('Booster')
    const booster = await waitElapsed(boosterStart, 1600)
    expect(lower(booster).height).toBeGreaterThan(53)
    expect(lower(booster).rotation).toBeGreaterThan(0.10)
    expect(lower(booster).anchorY + booster.scrollY).toBeLessThan(70)
    await page.screenshot({ path: testInfo.outputPath('Booster-return.png') })
    const caughtBooster = await waitElapsed(boosterStart, 6300)
    expect(lower(caughtBooster).height).toBeCloseTo(40, 0)
    await page.screenshot({ path: testInfo.outputPath('Booster-catch.png') })
    const shipStart = await startExcerpt('Ship')
    const ship = await waitElapsed(shipStart, 2600)
    expect(upper(ship).height).toBeGreaterThan(35)
    expect(upper(ship).rotation).toBeLessThan(-0.10)
    expect(upper(ship).anchorY + ship.scrollY).toBeLessThan(70)
    await page.screenshot({ path: testInfo.outputPath('Ship-return.png') })
    const caughtShip = await waitElapsed(shipStart, 7200)
    expect(upper(caughtShip).height).toBeCloseTo(27, 0)
    await page.screenshot({ path: testInfo.outputPath('Ship-catch.png') })
    await panel.getByRole('button', { name: 'Stop', exact: true }).click({ timeout: 5000 })
    await page.waitForTimeout(300)
    await page.screenshot({ path: testInfo.outputPath('Stop.png') })
    const initial = await page.evaluate(() => window.civilianLaunchDraws)
    await page.waitForTimeout(350)
    expect(await page.evaluate(() => window.civilianLaunchDraws)).toBe(initial)
    await startExcerpt('Replay')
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

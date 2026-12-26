import { expect, test } from '@playwright/test'

async function verifyLaunch(browser, testInfo, width, geometryOnly = false) {
  test.setTimeout(120000)
  const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: width === 390, hasTouch: width === 390, storageState: 'tests/e2e/headlessMutedStorageState.json' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.addInitScript(() => {
      const originalDrawImage = window.CanvasRenderingContext2D.prototype.drawImage
      let collecting = null
      const roles = new WeakMap()
      window.civilianLaunchDraws = 0
      window.civilianLaunchFrame = null
      window.CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
        if (image instanceof window.HTMLImageElement && image.src.endsWith('/civilian_launch.webp') && args.length === 8) {
          const rolesBySourceX = { 0: args[1] === 530 ? 'front' : 'pad', 340: 'lower', 494: 'upper', 812: 'plume', 430: 'rear', 714: 'smoke' }
          roles.set(this.canvas, rolesBySourceX[args[0]])
        }
        if (collecting?.ctx === this && !roles.has(image)) collecting.otherDraws++
        if (image instanceof window.HTMLCanvasElement && args.length === 2 && roles.has(image)) {
          if (roles.get(image) === 'pad') {
            collecting = { ctx: this, ratio: image.width / 57, layers: [], otherDraws: 0, time: window.gameState?.simulationTime, scrollY: window.gameState?.scrollOffset?.y }
          }
          if (collecting?.ctx === this) {
            const matrix = this.getTransform()
            const ratio = collecting.ratio
            const matrixScale = window.gameState.canvasPixelRatio || window.devicePixelRatio
            const width = image.width / ratio, height = image.height / ratio
            collecting.layers.push({
              width, height, role: roles.get(image), interveningDraws: collecting.otherDraws, alpha: this.globalAlpha, rotation: Math.atan2(matrix.b, matrix.a),
              anchorX: matrix.e / matrixScale, anchorY: matrix.f / matrixScale
            })
            if (roles.get(image) === 'front') {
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
    const lower = f => f.layers.find(layer => layer.role === 'lower')
    const upper = f => f.layers.find(layer => layer.role === 'upper')
    const plume = f => f.layers.find(layer => layer.role === 'plume')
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
    // Excerpt timings follow the doubled visual flight: the 10 s climb ends
    // at 12 s, the Booster excerpt spans the 12 s descent and the Ship
    // excerpt spans the 12 s ship descent plus its approach hover.
    const launchStart = await startExcerpt('Launch')
    const dock = await waitElapsed(launchStart, 800)
    expect(lower(dock).height).toBeCloseTo(40, 0)
    expect(upper(dock).height).toBeCloseTo(40.5, 0)
    if (geometryOnly) {
      expect(upper(dock).width).toBeCloseTo(16, 0)
      await page.screenshot({ path: testInfo.outputPath('Extended-Starship.png') })
      await panel.getByRole('button', { name: 'Stop', exact: true }).click()
      expect(errors).toEqual([])
      return
    }
    const smoky = await waitElapsed(launchStart, 2700)
    expect(smoke(smoky).length).toBeGreaterThanOrEqual(5)
    expect(smoke(await waitElapsed(launchStart, 3050))).not.toEqual(smoke(smoky))
    await page.screenshot({ path: testInfo.outputPath('Launch-smoke.png') })
    await toggleSmoke(false)
    await expect.poll(async() => smoke(await frame()).length).toBe(0)
    expect(lower(await frame())).toBeDefined()
    await page.screenshot({ path: testInfo.outputPath('Launch-smoke-off.png') })
    await toggleSmoke(true)
    const high = await waitElapsed(launchStart, 10800)
    expect(lower(high).height).toBeGreaterThan(54)
    // The map's ordinary asset draws occur after the grounded tower and
    // before the moving stage. Its own front arm is the last launch layer.
    expect(lower(high).interveningDraws).toBeGreaterThan(0)
    expect(high.layers.at(-1).role).toBe('front')
    expect(high.layers.find(layer => layer.role === 'rear').interveningDraws).toBe(0)
    expect(lower(high).rotation).toBeGreaterThan(0.10)
    // The brighter, longer plume stays part of the climb art.
    expect(plume(high).height).toBeGreaterThan(30)
    await page.screenshot({ path: testInfo.outputPath('Launch-ascent.png') })

    // Pan toward the north during flight. The original upper world-space
    // boundary stays fixed (80), not the new camera's top (0).
    await page.evaluate(() => { window.gameState.scrollOffset.y = 0 })
    const panned = await waitElapsed(launchStart, 11600)
    expect(panned.scrollY).toBe(0)
    const tailWorldY = lower(panned).anchorY + panned.scrollY
    expect(tailWorldY).toBeGreaterThan(40)
    expect(tailWorldY).toBeLessThan(110)
    await page.screenshot({ path: testInfo.outputPath('Launch-fixed-edge.png') })
    await waitElapsed(launchStart, 13200)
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
    const caughtBooster = await waitElapsed(boosterStart, 11800)
    expect(lower(caughtBooster).height).toBeCloseTo(40, 0)
    expect(caughtBooster.layers.at(-1).role).toBe('front')
    await page.screenshot({ path: testInfo.outputPath('Booster-catch.png') })
    const shipStart = await startExcerpt('Ship')
    const ship = await waitElapsed(shipStart, 2600)
    expect(upper(ship).height).toBeGreaterThan(53)
    expect(upper(ship).interveningDraws).toBeGreaterThan(0)
    expect(ship.layers.at(-1).role).toBe('front')
    expect(upper(ship).rotation).toBeLessThan(-0.10)
    expect(upper(ship).anchorY + ship.scrollY).toBeLessThan(70)
    await page.screenshot({ path: testInfo.outputPath('Ship-return.png') })
    const caughtShip = await waitElapsed(shipStart, 12600)
    expect(upper(caughtShip).height).toBeCloseTo(40.5, 0)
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

test('[E15227] renders the full-length upper-stage silhouette on the map in desktop and phone layouts', async({ browser }, testInfo) => {
  await verifyLaunch(browser, testInfo, 1280, true)
  await verifyLaunch(browser, testInfo, 390, true)
})

import { test, expect } from '@playwright/test'

test('[E09621] guest manually parks and resumes its own quadcopter in an isolated game @slow', async({ browser, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless', 'Requires isolated local signaling')
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ serviceWorkers: 'block' })))
  try {
    for (const context of contexts) {
      await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
      await context.addInitScript(() => {
        localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
        localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
        localStorage.setItem('cfb-story-intro-v1', 'seen')
      })
    }
    const [host, guest] = await Promise.all(contexts.map(context => context.newPage()))
    await host.goto(baseURL + '/?seed=4&size=64&players=2', { waitUntil: 'domcontentloaded' })
    await host.waitForFunction(() => window.gameState?.gameStarted === true && document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'))
    if (!await host.evaluate(() => window.gameState.gamePaused)) await host.locator('#pauseBtn').click()
    const id = await host.evaluate(async() => {
      const { createUnit } = await import('/src/units.js')
      const s = window.gameState
      const grid = s.mapGrid
      // Ordinary terrain-only fixture for the guest's own civilian unit.
      for (let y = 16; y < 48; y++) for (let x = 16; x < 48; x++) {
        const tile = grid[y][x]
        if (tile.type !== 'land' || tile.building || tile.seedCrystal || tile.bridge || tile.isBridge || tile.impassable) continue
        const unit = createUnit({ id: 'player2', owner: 'player2' }, 'scoutQuadcopter', x, y, { id: 'guest-parking-fixture' })
        unit.moveTarget = null
        s.units.push(unit)
        return unit.id
      }
      throw new Error('No ordinary fixture terrain')
    })
    await host.locator('#multiplayerToggle').scrollIntoViewIfNeeded()
    if (await host.locator('#multiplayerToggle').getAttribute('aria-expanded') !== 'true') await host.locator('#multiplayerToggle').click()
    await host.getByTestId('multiplayer-invite-player2').click()
    const modal = host.locator('.multiplayer-qr-modal.visible')
    const invite = await modal.locator('.multiplayer-qr-modal__link-input').first().inputValue()
    await modal.locator('.multiplayer-qr-modal__close').click()
    await guest.goto(invite, { waitUntil: 'domcontentloaded' })
    await guest.locator('#remoteAliasInput').fill('Fixture Guest')
    await guest.locator('#remoteInviteSubmit').click()
    await guest.waitForFunction(unitId => window.gameState?.multiplayerSession?.status === 'connected' && window.gameState.humanPlayer === 'player2' &&
      document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden') && window.gameState.units.some(u => u.id === unitId), id)
    await host.locator('#pauseBtn').click()
    await guest.waitForFunction(() => window.gameState.gamePaused === false)
    // The single-player E2E exercises actual pointer/menu input. Here call
    // its same ordinary client dispatch entry point to isolate peer relay
    // from guest viewport, camera and selection refresh timing.
    const choose = action => guest.evaluate(async({ action, id }) => {
      const { dispatchMapAction } = await import('/src/ui/mapActions/mapActionDispatch.js')
      const s = window.gameState
      const unit = s.units.find(u => u.id === id)
      return unit && dispatchMapAction({ action, entityIds: [id], x: unit.x, y: unit.y }, {
        units: s.units, buildings: s.buildings, commands: window.unitCommandsHandler,
        mapGrid: s.mapGrid, occupancyMap: s.occupancyMap
      })
    }, { action, id })
    const read = page => page.evaluate(unitId => {
      const unit = window.gameState.units.find(u => u.id === unitId)
      return unit && { flight: unit.flightState, waiting: unit.quadcopterManualWait }
    }, id)
    expect(await choose('quadPark')).toBe(true)
    for (const page of [host, guest]) await expect.poll(() => read(page)).toMatchObject({ flight: 'grounded', waiting: true })
    expect(await choose('quadResume')).toBe(true)
    for (const page of [host, guest]) await expect.poll(() => read(page)).toMatchObject({ flight: 'airborne', waiting: false })
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})

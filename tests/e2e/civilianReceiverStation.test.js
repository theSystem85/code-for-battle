import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

const SAVE_LABEL = 'Civilian Receiver E2E'

async function verifyReceiver(browser, width, testInfo) {
  const mobile = width === 390
  const context = await browser.newContext({
    viewport: { width, height: 844 }, deviceScaleFactor: 2,
    isMobile: mobile, hasTouch: mobile, storageState: 'tests/e2e/headlessMutedStorageState.json'
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.addInitScript(() => {
      localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    })
    await page.goto('/?seed=31')
    await page.waitForFunction(() => window.gameInstance?.eventHandlers && window.gameInstance?.gameLoop)
    await waitForLoadingScreenHidden(page)
    const skip = page.getByRole('button', { name: 'Skip tutorial', exact: true })
    if (await skip.isVisible()) await skip.click()
    // Ordinary scenario includes the required research and economic structures.
    // Grant only research stars as fixture setup; all subsequent construction
    // and purchases use the real controls and queue.
    await page.evaluate(async() => {
      document.getElementById('benchmarkModalCloseBtn')?.click()
      await (await import('/src/saveGame.js')).loadGame('builtin:Full_Base_Test')
    })
    await page.waitForFunction(() => window.gameState.buildings.some(b =>
      b.type === 'technologyResearchCenter' && b.owner === window.gameState.humanPlayer))
    await page.evaluate(async() => {
      window.setInterval(() => document.querySelector('.skip-video-btn')?.click(), 300)
      const state = window.gameState
      // The locked all-buildings scenario includes one receiver for visual QA.
      // Remove only that prebuilt fixture before testing real construction.
      const existing = state.buildings.find(b => b.type === 'civilianReceiverStation' && b.owner === state.humanPlayer)
      if (existing) {
        const { clearBuildingFromMapGrid } = await import('/src/buildings.js')
        clearBuildingFromMapGrid(existing, state.mapGrid, state.occupancyMap)
        state.buildings.splice(state.buildings.indexOf(existing), 1)
      }
      state.perks.owners[state.humanPlayer] = { earned: 12, spent: 0, owned: [], log: [] }
      window.gameInstance.productionController.syncTechTreeWithBuildings()
      window.gameInstance.productionController.activateTab('buildings')
      ;(await import('/src/ui/perks/perkTree.js')).openPerkTree('research')
    })
    await expect(page.getByRole('heading', { name: 'Research Perks' })).toBeVisible()
    const unlock = async id => {
      // The four-payload graph is wider than a phone screen. Focus the actual
      // requested node with the public tree UI before the real hold gesture.
      await page.evaluate(async perkId => (await import('/src/ui/perks/perkTree.js')).openPerkTree('research', perkId), id)
      const node = page.locator(`[data-perk-id="${id}"]`)
      const badge = node.locator('.perk-node__badge')
      if (mobile) {
        const session = await context.newCDPSession(page)
        const box = await badge.boundingBox()
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] })
        await expect(node).toHaveClass(/is-owned/, { timeout: 8000 })
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await session.detach()
      } else {
        await badge.hover()
        await page.mouse.down()
        await expect(node).toHaveClass(/is-owned/, { timeout: 8000 })
        await page.mouse.up()
      }
    }
    await unlock('tc.foundation')
    await unlock('tc.orbit')
    await unlock('tc.orbit.solar')
    await page.getByRole('button', { name: 'Close perk tree' }).click()
    const receiver = page.locator('[data-building-type="civilianReceiverStation"]')
    const solar = page.locator('[data-building-type="civilianSolarArray"]')
    await expect(receiver).toBeVisible()
    await expect(receiver).not.toHaveClass(/disabled/)
    await expect(receiver.locator('.building-power')).toHaveText('Orbital: 0/0 MW · offline')
    await receiver.scrollIntoViewIfNeeded()
    await expect.poll(() => receiver.locator('img').evaluate(img =>
      img.complete && img.naturalWidth > 0 && img.src.includes('civilian_receiver_station_sidebar.webp'))).toBe(true)
    await page.evaluate(() => {
      const slider = document.getElementById('speedMultiplier')
      if (slider) { slider.value = '5'; slider.dispatchEvent(new Event('input',{ bubbles:true })); slider.dispatchEvent(new Event('change',{ bubbles:true })) }
    })
    const capacity = () => page.evaluate(async() =>
      (await import('/src/game/civilianReceiver.js')).getCivilianReceiverCapacity(window.gameState))
    const grid = () => page.evaluate(() => {
      const state = window.gameState
      let groundProduction = 0, groundConsumption = 0
      for (const factory of state.factories || []) {
        if (factory.owner === state.humanPlayer && factory.health > 0 && !factory.powerDisconnected) groundProduction += 50
      }
      for (const building of state.buildings || []) {
        if (building.owner !== state.humanPlayer || building.health <= 0 || building.isBeingSold ||
            (building.powerDisconnected && building.constructionFinished !== false)) continue
        const power = Number.isFinite(building.power) ? building.power : 0
        if (power > 0) groundProduction += power
        else if (power < 0) groundConsumption -= power
      }
      return { orbitalProduction: state.playerTotalPowerProduction - groundProduction,
        orbitalBalance: state.playerPowerSupply - (groundProduction - groundConsumption),
        consumptionDelta: state.playerPowerConsumption - groundConsumption,
        balance: state.playerPowerSupply, ownerBalance: state.powerSupplyByOwner[state.humanPlayer] }
    })
    const expectGrid = async expected => {
      await expect.poll(grid).toMatchObject({ orbitalProduction: expected, orbitalBalance: expected, consumptionDelta: 0 })
      const value = await grid()
      expect(value.ownerBalance).toBe(value.balance)
      await expect(page.locator(mobile ? '#mobileEnergyValue' : '#energyText')).toHaveText(`${value.balance} MW`)
    }
    await solar.scrollIntoViewIfNeeded()
    await solar.click()
    await expect.poll(capacity, { timeout: 60000 }).toMatchObject({ installed: 100, available: 0, online: false })
    await expectGrid(0)
    await expect(receiver.locator('.building-power')).toHaveText('Orbital: 0/100 MW · offline')
    await receiver.scrollIntoViewIfNeeded()
    await receiver.click()
    await expect(receiver).toHaveClass(/ready-for-placement/, { timeout: 60000 })
    await page.evaluate(async() => {
      const { productionQueue } = await import('/src/productionQueue.js')
      if (!window.gameState.buildingPlacementMode) productionQueue.startReadyBuildingPlacement(false)
    })
    await expect.poll(() => page.evaluate(() => window.gameState.currentBuildingType)).toBe('civilianReceiverStation')
    const location = await page.evaluate(async() => {
      const state = window.gameState
      const { canPlaceBuilding } = await import('/src/buildings.js')
      const yard = state.buildings.find(b => b.owner === state.humanPlayer)
      const rect = document.getElementById('gameCanvas').getBoundingClientRect()
      const playableWidth = Math.min(rect.width, window.innerWidth)
      let best = null
      for (let y = 2; y < state.mapGrid.length - 4; y++) {
        for (let x = 2; x < state.mapGrid[y].length - 4; x++) {
          const distance = Math.hypot(x - yard.x, y - yard.y)
          if (best && distance >= best.distance) continue
          if (!canPlaceBuilding('civilianReceiverStation', x, y, state.mapGrid, state.units, state.buildings, state.factories, state.humanPlayer)) continue
          best = { x, y, distance }
        }
      }
      if (!best) return null
      const centerX = best.x * 32 + 48, centerY = best.y * 32 + 48
      state.scrollOffset.x = Math.max(0, Math.min(state.mapGrid[0].length * 32 - playableWidth, centerX - playableWidth / 2))
      state.scrollOffset.y = Math.max(0, Math.min(state.mapGrid.length * 32 - rect.height, centerY - rect.height / 2))
      window.gameInstance.gameLoop.requestRender()
      return { x: best.x, y: best.y, clientX: rect.left + best.x * 32 + 16 - state.scrollOffset.x, clientY: rect.top + best.y * 32 + 16 - state.scrollOffset.y }
    })
    expect(location).not.toBeNull()
    // Ordinary map input path, including real portrait touch.
    const mapClick = () => mobile ? page.touchscreen.tap(location.clientX, location.clientY) : page.mouse.click(location.clientX, location.clientY)
    await mapClick()
    await expect.poll(() => page.evaluate(() => window.gameState.buildings.some(b =>
      b.type === 'civilianReceiverStation' && b.owner === window.gameState.humanPlayer && b.constructionFinished)), { timeout: 30000 }).toBe(true)
    await expect.poll(capacity).toMatchObject({ installed: 100, available: 100, online: true })
    await expectGrid(100)
    // Existing return gate stays active; a completed first satellite continues
    // contributing while the second cannot yet begin. Fast-forward QA clock
    // to the actual persisted deadline, never mutate the ledger count.
    await expect(solar).toHaveClass(/disabled/)
    await page.evaluate(() => {
      const state = window.gameState
      state.simulationTime = Math.max(state.simulationTime, state.civilianOrbitalHoldings.returnReadyAt)
    })
    await expect(solar).not.toHaveClass(/disabled/)
    await solar.scrollIntoViewIfNeeded()
    await solar.click()
    await expect.poll(capacity, { timeout: 60000 }).toMatchObject({ installed: 200, available: 200, online: true })
    await expectGrid(200)
    await expect(receiver.locator('.building-power')).toHaveText('Orbital: 200/200 MW · online')
    await expect(receiver.locator('.civilian-receiver-capacity')).toHaveText('200/200 MW')
    await expect(receiver).toBeHidden()
    await page.screenshot({ path: testInfo.outputPath('receiver-online.png') })

    const power = page.locator('#powerDisconnectBtn')
    await power.click()
    await mapClick()
    await expect.poll(capacity).toMatchObject({ installed: 200, available: 0, online: false })
    await expect(receiver.locator('.building-power')).toHaveText('Orbital: 0/200 MW · offline')
    await expect(receiver.locator('.civilian-receiver-capacity')).toHaveText('0/200 MW')
    await expect(receiver.locator('.civilian-receiver-capacity')).toHaveAttribute('data-online', 'false')
    await expectGrid(0)
    await page.screenshot({ path: testInfo.outputPath('receiver-offline.png') })
    await mapClick()
    await expect.poll(capacity).toMatchObject({ installed: 200, available: 200, online: true })
    await expectGrid(200)
    await power.click()

    await page.evaluate(async label => { await (await import('/src/saveGame.js')).saveGame(label) }, SAVE_LABEL)
    await page.reload()
    await page.waitForFunction(() => window.gameState?.gameStarted, null, { timeout: 60000 })
    await waitForLoadingScreenHidden(page)
    await page.evaluate(async label => {
      window.setInterval(() => document.querySelector('.skip-video-btn')?.click(), 300)
      await (await import('/src/saveGame.js')).loadGame('rts_save_' + label)
    }, SAVE_LABEL)
    await waitForLoadingScreenHidden(page)
    await expect(page.locator('#loadingScreen')).toBeHidden()
    await expect.poll(capacity, { timeout: 30000 }).toMatchObject({ installed: 200, available: 200, online: true })
    await expectGrid(200)
    await page.evaluate(() => window.gameInstance.productionController.syncTechTreeWithBuildings())
    await expect(receiver.locator('.building-power')).toHaveText('Orbital: 200/200 MW · online')
    // A built one-per-player structure is hidden from the build menu;
    // its underlying capacity status remains accurate across save/reload.
    const chip = receiver.locator('.civilian-receiver-capacity')
    await expect(receiver).toBeHidden()
    await expect(chip).toHaveText('200/200 MW')
    await expect(chip).toHaveAttribute('aria-label', 'Orbital: 200/200 MW · online')
    await page.screenshot({ path: testInfo.outputPath('receiver-details.png') })

    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
}

test('[E13940] ordinary receiver uses installed civilian solar capacity on desktop and restores after save', async({ browser }, testInfo) => {
  test.setTimeout(240000)
  await verifyReceiver(browser, 1280, testInfo)
})

test('[E13941] ordinary receiver can be built and toggled with portrait touch and restores after save', async({ browser }, testInfo) => {
  test.setTimeout(240000)
  await verifyReceiver(browser, 390, testInfo)
})

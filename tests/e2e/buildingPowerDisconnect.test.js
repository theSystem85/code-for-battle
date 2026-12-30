import { devices, expect, test } from '@playwright/test'

async function startSkirmish(page, options = {}) {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.goto('/?seed=41&size=64&players=2&oreFields=8')
  await page.waitForFunction(
    () => window.gameState?.gameStarted && window.gameInstance?.gameLoop,
    null,
    { timeout: options.timeout ?? 90_000 }
  )
}

async function injectGasFixture(page) {
  await page.evaluate(() => {
    const state = window.gameState
    const TILE = 32
    const station = {
      id: 'gas-e2e',
      type: 'gasStation',
      owner: state.humanPlayer,
      health: 200,
      maxHealth: 200,
      width: 2,
      height: 2,
      x: 12,
      y: 12,
      constructionFinished: true,
      power: -50,
      serviceRadius: 3,
      isBuilding: true
    }
    state.buildings.push(station)
    const unit = {
      id: 'jeep-e2e',
      type: 'tank',
      owner: state.humanPlayer,
      health: 100,
      maxHealth: 100,
      maxGas: 100,
      gas: 12,
      x: station.x * TILE + 20,
      y: station.y * TILE + 20,
      tileX: station.x,
      tileY: station.y,
      speed: 0
    }
    state.units.push(unit)
    window.__powerE2e = { stationId: station.id, unitId: unit.id }
  })
}

test('[E09998] desktop power toggle sits beside repair/sell and disconnects ordinary services', async({ page }) => {
  test.setTimeout(120_000)
  await startSkirmish(page)
  await injectGasFixture(page)

  await expect(page.locator('#repairBtn')).toBeVisible()
  await expect(page.locator('#sellBtn')).toBeVisible()
  await expect(page.locator('#powerDisconnectBtn')).toBeVisible()
  await expect(page.locator('#sidebarStatusRow #policiesBtn')).toBeVisible()
  await expect(page.locator('#sidebarStatusRow > #offlineUpdatePrompt + .perk-star-control + #offlineModeButton + #policiesBtn')).toHaveCount(1)

  const repair = await page.locator('#repairBtn').boundingBox()
  const sell = await page.locator('#sellBtn').boundingBox()
  const power = await page.locator('#powerDisconnectBtn').boundingBox()
  expect(repair && sell && power).toBeTruthy()
  expect(sell.x).toBeGreaterThan(repair.x)
  expect(power.x).toBeGreaterThan(sell.x)

  await page.locator('#powerDisconnectBtn').click()
  await page.evaluate(() => {
    const station = window.gameState.buildings.find(b => b.id === window.__powerE2e.stationId)
    station.powerDisconnected = true
    station.powered = false
    station.isPowered = false
  })
  await page.waitForTimeout(200)
  const gasBefore = await page.evaluate(() => window.gameState.units.find(u => u.id === window.__powerE2e.unitId).gas)
  await page.waitForTimeout(1200)
  const gasOffline = await page.evaluate(() => window.gameState.units.find(u => u.id === window.__powerE2e.unitId).gas)
  expect(gasOffline).toBe(gasBefore)

  await page.evaluate(() => {
    const station = window.gameState.buildings.find(b => b.id === window.__powerE2e.stationId)
    station.powerDisconnected = false
    station.powered = true
    station.isPowered = true
  })
  await page.waitForTimeout(1200)
  const gasRestored = await page.evaluate(() => window.gameState.units.find(u => u.id === window.__powerE2e.unitId).gas)
  expect(gasRestored).toBeGreaterThan(gasOffline)
})

test('[E09997] portrait condensed keeps repair/sell swipe row and shows power instead of menu', async({ browser }) => {
  test.setTimeout(180_000)
  const mobile = await browser.newContext({ ...devices['iPhone 13'], storageState: undefined })
  try {
    const page = await mobile.newPage()
    await startSkirmish(page, { timeout: 120_000 })
    await expect(page.locator('body')).toHaveClass(/mobile-portrait/)
    await expect(page.locator('body')).toHaveClass(/sidebar-condensed/)

    await expect(page.locator('#actions #repairBtn')).toBeVisible()
    await expect(page.locator('#actions #sellBtn')).toBeVisible()
    await expect(page.locator('#actions #powerDisconnectBtn')).toBeVisible()
    await expect(page.locator('#actions #mobileSidebarMenuBtn')).toHaveCount(1)
    await expect(page.locator('#actions #mobileSidebarMenuBtn')).toBeHidden()
    // Swipe-to-expand remains covered by [E00108] / [E09999] in sidebarUpdatePrompt.test.js.
  } finally {
    await mobile.close()
  }
})

async function injectPowerClickFixture(page, options = {}) {
  return page.evaluate(async({ type = 'hospital', power = -50, id = 'power-click-fixture' }) => {
    const state = window.gameState
    const { updatePowerSupply } = await import('/src/buildings.js')
    const { updateEnergyBar } = await import('/src/ui/energyBar.js')
    const canvas = document.getElementById('gameCanvas')
    const rect = canvas.getBoundingClientRect()
    const { x: sx, y: sy } = state.scrollOffset
    const tileX = Math.floor((sx + rect.width * 0.5) / 32)
    const tileY = Math.floor((sy + rect.height * 0.5) / 32)
    const candidates = [[tileX, tileY], [tileX - 3, tileY], [tileX + 3, tileY], [tileX, tileY - 3], [tileX, tileY + 3]]
    const [x, y] = candidates.find(([x, y]) => state.mapGrid[y]?.[x] &&
      !state.buildings.some(b => x >= b.x - 1 && x < b.x + b.width && y >= b.y - 1 && y < b.y + b.height))
    state.buildings.push({ id, type, owner: state.humanPlayer, health: 100, maxHealth: 100, constructionFinished: true, x, y, width: 1, height: 1, power, isBuilding: true })
    updatePowerSupply(state.buildings, state)
    updateEnergyBar(state)
    // Remove the periodic HUD refresh from this test so it cannot hide a stale click.
    window.gameInstance.gameLoop.lastEnergyUpdate = performance.now() + 1_000_000
    return { x: rect.left + (x + 0.5) * 32 - sx, y: rect.top + (y + 0.5) * 32 - sy, balance: state.playerPowerSupply }
  }, options)
}

test('[E13116] clicking a civilian building immediately updates the grid balance and shows a lightning cursor', async({ page }) => {
  test.setTimeout(120_000)
  await startSkirmish(page)
  const skip = page.getByRole('button', { name: 'Skip tutorial' })
  if (await skip.isVisible()) await skip.click()
  const fixture = await injectPowerClickFixture(page)
  const power = page.locator('#powerDisconnectBtn')
  const canvas = page.locator('#gameCanvas')
  await power.click()
  await page.mouse.move(fixture.x, fixture.y)
  await expect(canvas).toHaveClass(/power-disconnect-mode/)
  expect(await canvas.evaluate(element => window.getComputedStyle(element).cursor)).toContain('power_disconnect.svg')
  await page.mouse.click(fixture.x, fixture.y)
  await expect(page.locator('#energyText')).toHaveText(`${fixture.balance + 50} MW`)
  expect(await page.evaluate(() => window.gameState.buildings.find(b => b.id === 'power-click-fixture').powerDisconnected)).toBe(true)
  await page.mouse.click(fixture.x, fixture.y)
  await expect(page.locator('#energyText')).toHaveText(`${fixture.balance} MW`)
  expect(await page.evaluate(() => window.gameState.buildings.find(b => b.id === 'power-click-fixture').powerDisconnected)).toBe(false)
})

test('[E13117] a portrait-mode tap disconnects and reconnects once and immediately refreshes the mobile energy HUD', async({ browser }) => {
  test.setTimeout(180_000)
  const mobile = await browser.newContext({ ...devices['iPhone 13'], storageState: undefined })
  try {
    const page = await mobile.newPage()
    await startSkirmish(page)
    const skip = page.getByRole('button', { name: 'Skip tutorial' })
    if (await skip.isVisible()) await skip.click()
    const fixture = await injectPowerClickFixture(page)
    await page.locator('#powerDisconnectBtn').tap()
    await page.touchscreen.tap(fixture.x, fixture.y)
    await expect(page.locator('#mobileEnergyValue')).toHaveText(`${fixture.balance + 50} MW`)
    expect(await page.evaluate(() => window.gameState.buildings.find(b => b.id === 'power-click-fixture').powerDisconnected)).toBe(true)
    await page.touchscreen.tap(fixture.x, fixture.y)
    await expect(page.locator('#mobileEnergyValue')).toHaveText(`${fixture.balance} MW`)
    expect(await page.evaluate(() => window.gameState.buildings.find(b => b.id === 'power-click-fixture').powerDisconnected)).toBe(false)
  } finally {
    await mobile.close()
  }
})

async function placeStatusFixture(page) {
  return page.evaluate(async() => {
    const state = window.gameState
    const { createBuilding, placeBuilding, updatePowerSupply } = await import('/src/buildings.js')
    const { getGameRenderer } = await import('/src/rendering.js')
    const { updateEnergyBar } = await import('/src/ui/energyBar.js')
    const canvas = document.getElementById('gameCanvas')
    const rect = canvas.getBoundingClientRect()
    const yard = state.buildings.find(b => b.owner === state.humanPlayer)
    const targetX = yard?.x ?? 16, targetY = yard?.y ?? 16
    let best = null
    for (let y = 2; y < state.mapGrid.length - 4; y++) {
      for (let x = 2; x < state.mapGrid[y].length - 4; x++) {
        const distance = Math.hypot(x - targetX, y - targetY)
        if (best && distance >= best.distance) continue
        if (!state.mapGrid.slice(y, y + 3).every(row => row.slice(x, x + 3).every(tile =>
          tile.type === 'land' && !tile.building && !tile.ore))) continue
        best = { x, y, distance }
      }
    }
    const building = createBuilding('hospital', best.x, best.y)
    building.id = 'status-plate-fixture'
    building.owner = state.humanPlayer
    building.constructionFinished = true
    building.health = Math.round(building.maxHealth * 0.6)
    placeBuilding(building, state.mapGrid)
    state.buildings.push(building)
    updatePowerSupply(state.buildings, state)
    updateEnergyBar(state)
    const x = (building.x + building.width / 2) * 32
    const y = (building.y + building.height / 2) * 32
    state.scrollOffset.x = Math.max(0, Math.min(state.mapGrid[0].length * 32 - rect.width, x - rect.width / 2))
    state.scrollOffset.y = Math.max(0, Math.min(state.mapGrid.length * 32 - rect.height, y - rect.height / 2))
    const renderer = getGameRenderer().buildingRenderer
    const paint = renderer.drawStatusBadge.bind(renderer)
    window.__statusPlateDraws = { repair: 0, power: 0, pairedRepair: 0, pairedPower: 0 }
    renderer.drawStatusBadge = (ctx, image, sx, sy, width, height, paired, side, opacity) => {
      paint(ctx, image, sx, sy, width, height, paired, side, opacity)
      if (!image?.complete || !image.naturalWidth) return
      const draw = image === renderer.repairBadgeImage ? 'repair' : 'power'
      window.__statusPlateDraws[draw]++
      if (paired) window.__statusPlateDraws[draw === 'repair' ? 'pairedRepair' : 'pairedPower']++
    }
    return { x: rect.left + x - state.scrollOffset.x, y: rect.top + y - state.scrollOffset.y }
  })
}

test('[E13118] owner-approved repair and power plates render together on the real map on desktop and portrait touch', async({ browser }, testInfo) => {
  test.setTimeout(180_000)
  for (const [name, options] of [['desktop', { viewport: { width: 1280, height: 720 } }], ['portrait', devices['iPhone 13']]]) {
    const context = await browser.newContext({ ...options, storageState: undefined })
    try {
      const page = await context.newPage()
      await startSkirmish(page)
      const skip = page.getByRole('button', { name: 'Skip tutorial' })
      if (await skip.isVisible()) await skip.click()
      const fixture = await placeStatusFixture(page)
      const tap = async() => {
        if (name === 'portrait') await page.touchscreen.tap(fixture.x, fixture.y)
        else await page.mouse.click(fixture.x, fixture.y)
      }
      const power = page.locator('#powerDisconnectBtn')
      const repair = page.locator('#repairBtn')
      await power.click()
      await tap()
      await page.waitForFunction(() => window.__statusPlateDraws.power > 0)
      await page.screenshot({ path: testInfo.outputPath(name + '-power-off.png') })
      await repair.click()
      await expect(power).toHaveAttribute('aria-pressed', 'false')
      await tap()
      await page.waitForFunction(() => window.__statusPlateDraws.pairedRepair > 0 && window.__statusPlateDraws.pairedPower > 0)
      await page.screenshot({ path: testInfo.outputPath(name + '-both-statuses.png') })
      await power.click()
      await tap()
      await page.waitForFunction(() => !window.gameState.buildings.find(b => b.id === 'status-plate-fixture').powerDisconnected &&
        window.gameState.buildingsUnderRepair.some(r => r.building.id === 'status-plate-fixture'))
      const before = await page.evaluate(() => window.__statusPlateDraws.repair)
      await page.waitForFunction(before => window.__statusPlateDraws.repair > before, before)
      await page.screenshot({ path: testInfo.outputPath(name + '-repair.png') })
    } finally {
      await context.close()
    }
  }
})

async function verifyExpandedOrdinaryPowerToggle(page, portrait) {
  await startSkirmish(page)
  const skip = page.getByRole('button', { name: 'Skip tutorial' })
  if (await skip.isVisible()) await skip.click()
  // Synthetic zero-MW research location tests eligibility independent of
  // consumption; actual abstract orbital owned counts are not map entities.
  const fixture = await injectPowerClickFixture(page, { type: 'technologyResearchCenter', power: 0 })
  const wall = await injectPowerClickFixture(page, { type: 'concreteWall', power: 0, id: 'excluded-power-wall' })
  const power = page.locator('#powerDisconnectBtn')
  const canvas = page.locator('#gameCanvas')
  const balance = portrait ? page.locator('#mobileEnergyValue') : page.locator('#energyText')
  const click = async target => portrait ? page.touchscreen.tap(target.x, target.y) : page.mouse.click(target.x, target.y)
  const getStatus = () => page.evaluate(async() => {
    const { hasOperationalBuilding } = await import('/src/production/researchCenterRequirements.js')
    const state = window.gameState
    const building = state.buildings.find(b => b.id === 'power-click-fixture')
    // Exclude other research-center records from this explicit fixture probe.
    return { disconnected: building.powerDisconnected === true, powered: building.powered !== false,
      operational: hasOperationalBuilding([building], building.type, state.humanPlayer),
      wallDisconnected: state.buildings.find(b => b.id === 'excluded-power-wall').powerDisconnected === true }
  })
  if (portrait) await power.tap()
  else await power.click()
  if (!portrait) {
    await page.mouse.move(fixture.x, fixture.y)
    await expect(canvas).toHaveClass(/power-disconnect-mode/)
  }
  await click(fixture)
  expect(await getStatus()).toEqual({ disconnected: true, powered: false, operational: false, wallDisconnected: false })
  await expect(balance).toHaveText(`${fixture.balance} MW`)
  if (!portrait) {
    await page.mouse.move(wall.x, wall.y)
    await expect(canvas).toHaveClass(/power-disconnect-blocked-mode/)
  }
  await click(wall)
  expect((await getStatus()).wallDisconnected).toBe(false)
  await click(fixture)
  expect(await getStatus()).toEqual({ disconnected: false, powered: true, operational: true, wallDisconnected: false })
  await expect(balance).toHaveText(`${fixture.balance} MW`)
}

test('[E13160] desktop accepts a zero-consumption ordinary facility and blocks concrete walls', async({ page }) => {
  test.setTimeout(120_000)
  await verifyExpandedOrdinaryPowerToggle(page, false)
})

test('[E13161] portrait accepts a zero-consumption ordinary facility and restores its prerequisite', async({ browser }) => {
  test.setTimeout(180_000)
  const mobile = await browser.newContext({ ...devices['iPhone 13'], storageState: undefined })
  try {
    await verifyExpandedOrdinaryPowerToggle(await mobile.newPage(), true)
  } finally { await mobile.close() }
})

test('[E98425] a manually disconnected ordinary gate suspends its automatic movement until restored', async({ page }) => {
  await startSkirmish(page)
  const skip = page.getByRole('button', { name: 'Skip tutorial' })
  if (await skip.isVisible()) await skip.click()
  const fixture = await injectPowerClickFixture(page, { type: 'wallGateHorizontal', power: 0 })
  await page.locator('#powerDisconnectBtn').click()
  await page.mouse.click(fixture.x, fixture.y)
  const advance = () => page.evaluate(async() => {
    const { advanceWallGate } = await import('/src/game/wallGate.js')
    const gs = window.gameState
    const gate = gs.buildings.find(b => b.id === 'power-click-fixture')
    gate.gateLowered = 0
    gate.gateLastUpdate = 1000
    const traffic = [{ owner: gate.owner, type: 'harvester', health: 100, x: gate.x * 32, y: (gate.y - 2) * 32, moveTarget: { x: gate.x, y: gate.y + 2 } }]
    advanceWallGate(gate, traffic, 1150, gs)
    return { disconnected: gate.powerDisconnected, lowered: gate.gateLowered }
  })
  expect(await advance()).toEqual({ disconnected: true, lowered: 0 })
  await page.mouse.click(fixture.x, fixture.y)
  expect(await advance()).toEqual({ disconnected: false, lowered: 0.5 })
})

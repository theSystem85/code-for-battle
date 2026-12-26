import { devices, expect, test } from '@playwright/test'

async function startSkirmish(page, options = {}) {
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

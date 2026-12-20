import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00331] charges $200 for each quadcopter and saves a Recon diverted back to shore @slow', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  await page.evaluate(async() => {
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const state = window.gameState
    const factory = createBuilding('droneFactory', 18, 19)
    factory.id = 'quad-battery-factory'
    factory.owner = state.humanPlayer
    factory.constructionFinished = true
    factory.rallyPoint = { x: 22, y: 20 }
    for (let y = 16; y <= 40; y++) for (let x = 23; x <= 42; x++) state.mapGrid[y][x].type = 'water'
    state.money = 100000
    state.buildings.push(factory)
    placeBuilding(factory, state.mapGrid, state.occupancyMap)
    window.gameInstance.productionController.syncTechTreeWithBuildings()
    window.gameInstance.productionController.activateTab('units')
    state.gamePaused = false
  })
  const types = ['scoutQuadcopter', 'supplyQuadcopter', 'strikeQuadcopter']
  for (const [index, type] of types.entries()) {
    await page.locator(`[data-unit-type="${type}"]`).click()
    await expect.poll(() => page.evaluate(type => {
      const state = window.gameState
      return { found: state.units.some(unit => unit.type === type && unit.tileX === 22 && !unit.moveTarget),
        money: state.money }
    }, type), { timeout: 16000 }).toEqual({ found: true, money: 100000 - (index + 1) * 200 })
  }

  const points = await page.evaluate(() => {
    const state = window.gameState
    const scout = state.units.find(unit => unit.type === 'scoutQuadcopter')
    // Keep the other two quadcopters separated for the map hit test.
    for (const unit of state.units) if (unit !== scout) { unit.x += 64; unit.tileX += 2 }
    scout.quadcopterBattery = 68
    state.scrollOffset.x = 16 * 32
    state.scrollOffset.y = 16 * 32
    return { select: { x: scout.x + 16 - state.scrollOffset.x, y: scout.y + 16 - scout.altitude * 0.4 - state.scrollOffset.y },
      destination: { x: 29 * 32 + 16 - state.scrollOffset.x, y: 20 * 32 + 16 - state.scrollOffset.y } }
  })
  const canvas = page.locator('#gameCanvas')
  await canvas.click({ position: points.select })
  await canvas.click({ position: points.destination })
  const receipt = () => page.evaluate(() => {
    const unit = window.gameState.units.find(u => u.type === 'scoutQuadcopter')
    return { x: unit.x, y: unit.y, tileX: unit.tileX, tileType: window.gameState.mapGrid[unit.tileY][unit.tileX].type, battery: unit.quadcopterBattery, flight: unit.flightState,
      visionBlocked: unit.flightState === 'grounded' && unit.altitude === 0, health: unit.health, maxHealth: unit.maxHealth }
  })
  await expect.poll(receipt).toMatchObject({ tileX: 22, tileType: 'land', flight: 'grounded', visionBlocked: true })
  const stranded = await receipt()
  expect(stranded.health).toBe(stranded.maxHealth)
  expect(stranded.battery).toBeLessThan(3)

  await page.evaluate(async() => {
    const { getSaveGames, loadGame, saveGame } = await import('/src/saveGame.js')
    saveGame('Stranded Recon')
    await loadGame(getSaveGames().find(entry => entry.label === 'Stranded Recon').key)
  })
  await expect.poll(receipt).toMatchObject(stranded)
})

test('[E00332] recharges by the owned Drone Factory and Vehicle Workshop via the map menu @slow', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  const points = await page.evaluate(async() => {
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { createUnit } = await import('/src/units.js')
    const state = window.gameState
    const owner = state.humanPlayer
    const positions = []
    for (const [type, x] of [['droneFactory', 22], ['vehicleWorkshop', 31]]) {
      const building = createBuilding(type, x, 20)
      Object.assign(building, { id: `battery-${type}`, owner, constructionFinished: true })
      state.buildings.push(building)
      placeBuilding(building, state.mapGrid, state.occupancyMap)
      const drone = createUnit({ id: owner, owner }, 'scoutQuadcopter', x - 3, 21, { id: `drone-${type}` })
      drone.quadcopterBattery = 500
      state.units.push(drone)
      positions.push({ id: drone.id, drone: { x: drone.x + 16 - state.scrollOffset.x, y: drone.y + 16 - 14 - state.scrollOffset.y },
        site: { x: (x + 1) * 32 + 16 - state.scrollOffset.x, y: 21 * 32 + 16 - state.scrollOffset.y }, dockX: x - 1 })
    }
    window.remoteControlApi.setLongPressDuration(500)
    state.gamePaused = false
    return positions
  })
  const canvas = page.locator('#gameCanvas')
  const box = await canvas.boundingBox()
  for (const point of points) {
    await canvas.click({ position: point.drone })
    await page.mouse.move(box.x + point.site.x, box.y + point.site.y)
    await page.mouse.down()
    const menu = page.locator('[data-map-action-menu="true"]')
    const recharge = menu.getByRole('button', { name: 'Recharge battery' })
    await expect(recharge).toBeVisible()
    const action = await recharge.boundingBox()
    await page.mouse.move(action.x + action.width / 2, action.y + action.height / 2)
    await page.mouse.up()
    const status = () => page.evaluate(id => {
      const unit = window.gameState.units.find(u => u.id === id)
      return { x: unit.tileX, battery: unit.quadcopterBattery, flight: unit.flightState, charging: unit.quadcopterCharging }
    }, point.id)
    await expect.poll(status).toMatchObject({ x: point.dockX, flight: 'grounded', charging: true })
    await expect.poll(status, { timeout: 10000 }).toMatchObject({ x: point.dockX, flight: 'airborne', battery: 3200, charging: false })
  }
})

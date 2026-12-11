import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

async function position(page, worldX, worldY) {
  const canvas = await page.locator('#gameCanvas').boundingBox()
  const scroll = await page.evaluate(() => window.gameState.scrollOffset)
  return { x: canvas.x + worldX - scroll.x, y: canvas.y + worldY - scroll.y }
}

async function clickUnit(page, id) {
  const unit = await page.evaluate(id => {
    const { x, y } = window.gameState.units.find(unit => unit.id === id)
    return { x: x + 16, y: y + 16 }
  }, id)
  const point = await position(page, unit.x, unit.y)
  await page.mouse.click(point.x, point.y)
}

// TEST-af5ba9d625394af8a74e2820ba438cf0
test('[E00274] produces the Galaxy, boards by left click and airdrops through the context menu', { tag: ['@slow'] }, async({ page }) => {
  test.setTimeout(180000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await prepareRegressionScenario(page, 21)
  const galaxyId = await page.evaluate(async() => {
    const { buildOccupancyMap } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { productionQueue } = await import('/src/productionQueue.js')
    const state = window.gameState
    const owner = state.humanPlayer
    const units = state.units
    state.money = 10000
    state.gamePaused = false
    function place(type, x, y) {
      const building = createBuilding(type, x, y)
      building.owner = owner
      building.constructionFinished = true
      state.buildings.push(building)
      placeBuilding(building, state.mapGrid)
      return building
    }
    place('airstrip', 18, 18)
    const hangar = place('planeFactory', 25, 25)
    for (let x = 26; x <= 28; x++) place('street', x, 29)
    for (let y = 24; y < 29; y++) place('street', 28, y)
    state.occupancyMap = buildOccupancyMap(units, state.mapGrid)
    const button = document.querySelector('[data-unit-type="c5Galaxy"]') || document.createElement('button')
    productionQueue.addItem('c5Galaxy', button, false, null, null, { factoryId: hangar.id })
    const lane = productionQueue.getUnitLane('c5Galaxy')
    const job = lane.currentUnit
    if (!job) throw new Error(`The Plane Factory did not accept Galaxy production: ${JSON.stringify({
      paused: lane.pausedUnit, items: lane.unitItems.length,
      notification: document.querySelector('.notification')?.textContent
    })}`)
    productionQueue.updateProgress(job.startTime + job.duration + 1)
    const galaxy = units.find(unit => unit.type === 'c5Galaxy')
    if (!galaxy) throw new Error(`Galaxy production did not spawn the aircraft: ${JSON.stringify({ paused: state.gamePaused, money: state.money, job: lane.currentUnit, notification: document.querySelector('.notification')?.textContent })}`)
    return galaxy.id
  })

  await expect.poll(() => page.evaluate(id => {
    const state = window.gameState
    const galaxy = state.units.find(unit => unit.id === id)
    const strip = state.buildings.find(building => building.id === galaxy.landedHelipadId)
    return !galaxy.aircraftDelivery && strip?.f22OccupiedSlotUnitIds.slice(0, 3).every(owner => owner === id)
  }, galaxyId), { timeout: 45000 }).toBe(true)
  await page.evaluate(async id => {
    const { createUnit, buildOccupancyMap } = await import('/src/units.js')
    const state = window.gameState
    const galaxy = state.units.find(unit => unit.id === id)
    const tank = createUnit({ id: state.humanPlayer }, 'tank_v1', galaxy.tileX, galaxy.tileY + 3, { id: 'galaxy-cargo' })
    state.units.push(tank)
    state.occupancyMap = buildOccupancyMap(state.units, state.mapGrid)
  }, galaxyId)

  await clickUnit(page, 'galaxy-cargo')
  await clickUnit(page, galaxyId)
  await expect.poll(() => page.evaluate(id => window.gameState.units.find(unit => unit.id === id).cargoWeight, galaxyId), {
    timeout: 30000
  }).toBe(42)
  await clickUnit(page, galaxyId)
  const target = { x: 29 * 32 + 16, y: 25 * 32 + 16 }
  expect(await page.evaluate(point => window.remoteControlApi.openMapActionMenu(point), target)).toBe(true)
  const action = page.getByRole('button', { name: 'Airdrop here', exact: true })
  await expect(action).toBeVisible()
  await page.waitForTimeout(450)
  const menuButton = await action.boundingBox()
  await page.mouse.click(menuButton.x + menuButton.width / 2, menuButton.y + menuButton.height / 2)
  await expect.poll(() => page.evaluate(async() => {
    const cargo = window.gameState.units.find(unit => unit.id === 'galaxy-cargo')
    if (!cargo?.c5Drop) {
      const galaxy = window.gameState.units.find(unit => unit.type === 'c5Galaxy')
      return { flightState: galaxy?.flightState, mission: galaxy?.c5Mission, cargoTile: [cargo?.tileX, cargo?.tileY] }
    }
    const [{ createGameStateSnapshot }, { getPreparedSprite }] = await Promise.all([
      import('/src/network/stateSync.js'),
      import('/src/rendering/prepared/preparedSpritePipeline.js')
    ])
    const savedCargo = createGameStateSnapshot({ fullAutomation: true }).units.find(unit => unit.id === cargo.id)
    return savedCargo?.c5Drop && { x: savedCargo.c5Drop.tile.x, y: savedCargo.c5Drop.tile.y, airborne: savedCargo.altitude > 0, canopyWidth: getPreparedSprite('effect:c5:parachute')?.logicalWidth }
  }), {
    timeout: 60000, intervals: [50, 100]
  }).toEqual({ x: 29, y: 25, airborne: true, canopyWidth: 18 })
  // Descent takes 270 simulation ticks. Allow 120 further ticks for landing,
  // regardless of how quickly this browser can advance the simulation.
  const landingDeadline = await page.evaluate(() => {
    const cargo = window.gameState.units.find(unit => unit.id === 'galaxy-cargo')
    return cargo?.c5Drop?.landTick + 120
  })
  expect(Number.isFinite(landingDeadline)).toBe(true)
  await page.waitForFunction(deadline => {
    const state = window.gameState
    const cargo = state.units.find(unit => unit.id === 'galaxy-cargo')
    return !cargo || !cargo.c5Drop || state.frameCount >= deadline
  }, landingDeadline, { timeout: 90000 })
  const landing = await page.evaluate(() => {
    const state = window.gameState
    const cargo = state.units.find(unit => unit.id === 'galaxy-cargo')
    return {
      frame: state.frameCount, drop: cargo?.c5Drop ?? null, embarkedOnId: cargo?.embarkedOnId ?? null,
      tile: cargo ? [cargo.tileX, cargo.tileY] : null
    }
  })
  expect(landing, `Cargo did not complete its descent by tick ${landingDeadline}`).toMatchObject({
    drop: null, embarkedOnId: null, tile: [29, 25]
  })
  await page.waitForTimeout(600)
  await page.keyboard.press('Escape')
  await clickUnit(page, 'galaxy-cargo')
  await expect.poll(() => page.evaluate(() => window.selectedUnitsRef[0]?.id)).toBe('galaxy-cargo')
})

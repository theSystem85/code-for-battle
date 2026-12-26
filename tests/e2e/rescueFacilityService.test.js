import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

async function install(page, type, mobile) {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 900, height: 640 })
  await prepareRegressionScenario(page, 821, 64, 90000)
  const data = await page.evaluate(async({ type, mobile }) => {
    const { createUnit } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { getRescueFacilityCenter, isLocalRescueFacilityScope } = await import('/src/game/rescueFacilityUtils.js')
    const st = window.gameState
    const human = window.__regression.human
    st.shadowOfWarEnabled = false
    st.scrollOffset = { x: (mobile ? 25 : 23) * 32, y: 25 * 32 }
    st.money = 10000
    const facility = Object.assign(createBuilding(type, 30, 30), { owner: human, constructionFinished: true, powered: true, isPowered: true, lowPower: false })
    st.buildings.push(facility)
    placeBuilding(facility, st.mapGrid, st.occupancyMap, { recordTransition: false })
    const rescue = createUnit({ owner: human, id: human }, 'rescueHelicopter', 27, 28, { id: 'ordinary-rescue-service-fixture' })
    rescue.health = rescue.maxHealth * 0.6
    if (type === 'hospital') rescue.rescueSupport.allotment = 0
    st.units.push(rescue)
    rescue.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, rescue)
    window.__rescueFacilityFixture = { rescue, facility, firstHealth: rescue.health, firstMoney: st.money }
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    const bounds = document.getElementById('gameCanvas').getBoundingClientRect()
    return { local: isLocalRescueFacilityScope(st), target: { x: bounds.left + facility.x * 32 + 12 - st.scrollOffset.x, y: bounds.top + facility.y * 32 + 12 - st.scrollOffset.y }, id: facility.id, center: getRescueFacilityCenter(facility) }
  }, { type, mobile })
  expect(data.local).toBe(true)
  if (mobile) await page.touchscreen.tap(data.target.x, data.target.y)
  else await page.mouse.click(data.target.x, data.target.y)
  await expect.poll(() => page.evaluate(() => window.__rescueFacilityFixture.rescue.rescueSupport.facilityId)).toBe(data.id)
  return data
}

async function finishFacility(page, type) {
  return page.evaluate(async type => {
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { updateWorkshopLogic } = await import('/src/game/workshopLogic.js')
    const { movableOccupancyCount } = await import('/src/game/occupancyTags.js')
    const { getUnitCost } = await import('/src/utils.js')
    const { rescue, facility, firstHealth, firstMoney } = window.__rescueFacilityFixture
    const st = window.gameState
    let prematureRepair = false, frames = 0
    while (rescue.rescueSupport.facilityPhase !== 'parked' && frames++ < 800) {
      st.simulationTime = (st.simulationTime || 0) + 50
      updateUnitMovement(st.units, st.mapGrid, st.occupancyMap, st, st.simulationTime, st.factories, [], 50)
      updateWorkshopLogic(st.units, st.buildings, st.mapGrid, 50)
      if (rescue.flightState !== 'grounded' && (rescue.health !== firstHealth || st.money !== firstMoney)) prematureRepair = true
    }
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    return { frames, phase: rescue.rescueSupport.facilityPhase, grounded: rescue.flightState === 'grounded', center: { x: rescue.x + 16, y: rescue.y + 16 },
      health: rescue.health, firstHealth, max: rescue.maxHealth, paid: firstMoney - st.money, expectedCost: type === 'hospital' ? 0 : Math.ceil(getUnitCost(rescue.type) * 0.3 * (rescue.maxHealth - firstHealth) / rescue.maxHealth),
      allotment: rescue.rescueSupport.allotment, cell: movableOccupancyCount(st.occupancyMap[rescue.tileY][rescue.tileX]), prematureRepair, building: facility.type }
  }, type)
}

async function verifyFacility(page, info, type, mobile) {
  const data = await install(page, type, mobile)
  const result = await finishFacility(page, type)
  expect(result.phase, JSON.stringify(result)).toBe('parked')
  expect(result.grounded).toBe(true)
  expect(result.center.x).toBeCloseTo(data.center.x)
  expect(result.center.y).toBeCloseTo(data.center.y)
  expect(result.cell).toBe(1)
  expect(result.prematureRepair).toBe(false)
  expect(result.paid).toBeCloseTo(result.expectedCost)
  expect(result.allotment).toBe(1)
  expect(result.health).toBe(type === 'hospital' ? result.firstHealth : result.max)
  await page.screenshot({ path: info.outputPath(`${type}-service-parked.png`) })
}

test('[E15210] direct ordinary rescue click lands on the painted helipad and repairs at the existing cost', async({ page }, info) => {
  await verifyFacility(page, info, 'helipad', false)
})
test('[E15211] direct ordinary rescue click lands on the measured workshop lift and repairs at the existing cost', async({ page }, info) => {
  await verifyFacility(page, info, 'vehicleWorkshop', false)
})
test('[E15212] direct ordinary rescue click replenishes crew supply at the actual Hospital roof without repairing', async({ page }, info) => {
  await verifyFacility(page, info, 'hospital', false)
})
test.describe('portrait ordinary rescue service', () => {
  test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  test('[E15213] phone tap orders an ordinary rescue to an owned painted helipad for repair', async({ page }, info) => {
    await verifyFacility(page, info, 'helipad', true)
  })
  test('[E15214] phone tap orders an ordinary rescue to an owned workshop lift for repair', async({ page }, info) => {
    await verifyFacility(page, info, 'vehicleWorkshop', true)
  })
  test('[E15215] phone tap orders an ordinary rescue onto the Hospital roof pad for crew refill', async({ page }, info) => {
    await verifyFacility(page, info, 'hospital', true)
  })
})

async function runSaveCancel(page, type) {
  const data = await install(page, type, false)
  const before = await page.evaluate(async() => {
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { saveGame } = await import('/src/saveGame.js')
    const st = window.gameState
    const { rescue } = window.__rescueFacilityFixture
    for (let i = 0; i < 500 && rescue.rescueSupport.facilityPhase !== 'repair'; i++) {
      st.simulationTime = (st.simulationTime || 0) + 50
      updateUnitMovement(st.units, st.mapGrid, st.occupancyMap, st, st.simulationTime, st.factories, [], 50)
    }
    st.simulationTime += 500
    updateUnitMovement(st.units, st.mapGrid, st.occupancyMap, st, st.simulationTime, st.factories, [], 500)
    const result = { phase: rescue.rescueSupport.facilityPhase, id: rescue.id, facility: rescue.rescueSupport.facilityId, paid: rescue.workshopRepairPaid, health: rescue.health, x: rescue.x, y: rescue.y }
    saveGame('Rescue repair active checkpoint')
    return result
  })
  expect(before.phase).toBe('repair')
  expect(before.paid).toBeGreaterThan(0)
  await page.evaluate(async() => {
    const { getSaveGames, loadGame, waitForSavedGamePreparation } = await import('/src/saveGame.js')
    await loadGame(getSaveGames().find(row => row.label === 'Rescue repair active checkpoint').key)
    await waitForSavedGamePreparation()
    window.gameState.gamePaused = true
  })
  await waitForLoadingScreenHidden(page)
  const after = await page.evaluate(id => {
    const st = window.gameState
    st.gamePaused = true
    st.scrollOffset = { x: 23 * 32, y: 25 * 32 }
    const rescue = st.units.find(u => u.id === id)
    rescue.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, rescue)
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    const box = document.getElementById('gameCanvas').getBoundingClientRect()
    const tile = [{ x: 31, y: 35 }, { x: 29, y: 35 }, { x: 33, y: 34 }, { x: 26, y: 32 }].find(({ x, y }) => {
      const cell = st.mapGrid[y][x]
      return !cell.building && !cell.impassable && !cell.seedCrystal && !['water', 'rock'].includes(cell.type) && !st.occupancyMap[y][x]
    })
    const dest = { x: box.left + tile.x * 32 + 16 - st.scrollOffset.x, y: box.top + tile.y * 32 + 16 - st.scrollOffset.y }
    const original = window.unitCommandsHandler.handleMovementCommand.bind(window.unitCommandsHandler)
    window.__rescueMoveCalls = []
    window.unitCommandsHandler.handleMovementCommand = (selected, x, y, ...args) => { window.__rescueMoveCalls.push({ ids: selected.map(u => u.id), x, y }); return original(selected, x, y, ...args) }
    return { phase: rescue.rescueSupport.facilityPhase, id: rescue.id, facility: rescue.rescueSupport.facilityId, paid: rescue.workshopRepairPaid, health: rescue.health, x: rescue.x, y: rescue.y,
      destination: dest }
  }, before.id)
  const { destination, ...roundTrip } = after
  expect(roundTrip).toEqual(before)
  await page.mouse.click(destination.x, destination.y)
  const clickState = await page.evaluate(id => ({ calls: window.__rescueMoveCalls, facility: window.gameState.units.find(u => u.id === id).rescueSupport.facilityId, selected: window.selectedUnitsRef.map(u => u.id) }), before.id)
  expect(clickState.facility, JSON.stringify(clickState)).toBeNull()
  const final = await page.evaluate(async({ id, center }) => {
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { updateWorkshopLogic } = await import('/src/game/workshopLogic.js')
    const { movableOccupancyCount } = await import('/src/game/occupancyTags.js')
    const st = window.gameState
    const rescue = st.units.find(u => u.id === id)
    for (let i = 0; i < 180; i++) {
      st.simulationTime = (st.simulationTime || 0) + 50
      updateUnitMovement(st.units, st.mapGrid, st.occupancyMap, st, st.simulationTime, st.factories, [], 50)
      updateWorkshopLogic(st.units, st.buildings, st.mapGrid, 50)
    }
    return { facility: rescue.rescueSupport.facilityId, health: rescue.health, repair: rescue.repairingAtWorkshop === true, distance: Math.hypot(rescue.x + 16 - center.x, rescue.y + 16 - center.y), padOccupancy: movableOccupancyCount(st.occupancyMap[Math.floor(center.y / 32)][Math.floor(center.x / 32)]) }
  }, { id: before.id, center: data.center })
  expect(final.facility).toBeNull()
  expect(final.health).toBeCloseTo(before.health)
  expect(final.repair).toBe(false)
  expect(final.distance).toBeGreaterThan(32)
  expect(final.padOccupancy).toBe(0)
}

test('[E15216] direct workshop rescue repair survives an active save and a normal move click cancels without further repair', async({ page }) => {
  await runSaveCancel(page, 'vehicleWorkshop')
})
test('[E15217] direct helipad rescue repair survives an active save and vacates its pad on a normal move click', async({ page }) => {
  await runSaveCancel(page, 'helipad')
})

test('[E15218] explicit Hospital crew refill resumes from a real partial service checkpoint on its roof', async({ page }) => {
  const data = await install(page, 'hospital', false)
  const before = await page.evaluate(async() => {
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { saveGame } = await import('/src/saveGame.js')
    const st = window.gameState
    const { rescue } = window.__rescueFacilityFixture
    for (let i = 0; i < 500 && rescue.rescueSupport.serviceMs < 350; i++) {
      st.simulationTime = (st.simulationTime || 0) + 50
      updateUnitMovement(st.units, st.mapGrid, st.occupancyMap, st, st.simulationTime, st.factories, [], 50)
    }
    const saved = { id: rescue.id, facility: rescue.rescueSupport.facilityId, progress: rescue.rescueSupport.serviceMs, allotment: rescue.rescueSupport.allotment, x: rescue.x, y: rescue.y }
    saveGame('Rescue Hospital refill checkpoint')
    return saved
  })
  expect(before.progress).toBeGreaterThan(0)
  expect(before.allotment).toBe(0)
  await page.evaluate(async() => {
    const { getSaveGames, loadGame, waitForSavedGamePreparation } = await import('/src/saveGame.js')
    await loadGame(getSaveGames().find(row => row.label === 'Rescue Hospital refill checkpoint').key)
    await waitForSavedGamePreparation()
    window.gameState.gamePaused = true
  })
  await waitForLoadingScreenHidden(page)
  const after = await page.evaluate(async({ id, center }) => {
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { movableOccupancyCount } = await import('/src/game/occupancyTags.js')
    const st = window.gameState, rescue = st.units.find(u => u.id === id)
    const loaded = { id: rescue.id, facility: rescue.rescueSupport.facilityId, progress: rescue.rescueSupport.serviceMs, allotment: rescue.rescueSupport.allotment, x: rescue.x, y: rescue.y }
    for (let i = 0; i < 50 && !rescue.rescueSupport.allotment; i++) {
      st.simulationTime = (st.simulationTime || 0) + 50
      updateUnitMovement(st.units, st.mapGrid, st.occupancyMap, st, st.simulationTime, st.factories, [], 50)
    }
    return { loaded, allotment: rescue.rescueSupport.allotment, phase: rescue.rescueSupport.facilityPhase, distance: Math.hypot(rescue.x + 16 - center.x, rescue.y + 16 - center.y), occupancy: movableOccupancyCount(st.occupancyMap[rescue.tileY][rescue.tileX]) }
  }, { id: before.id, center: data.center })
  expect(after.loaded).toEqual(before)
  expect(after).toMatchObject({ allotment: 1, phase: 'parked', occupancy: 1 })
  expect(after.distance).toBeLessThan(0.1)
})

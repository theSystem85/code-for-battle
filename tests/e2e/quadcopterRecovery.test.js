import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00334] collects a grounded quadcopter and unloads it at the Drone Factory through normal map clicks', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  const ids = await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const state = window.gameState
    const owner = window.__regression.human
    const tank = createUnit({ id: owner, owner }, 'recoveryTank', 20, 22, { id: 'recovery-test-tank' })
    state.units.push(tank)
    updateUnitOccupancy(tank, -1, -1, state.occupancyMap)
    const drone = createUnit({ id: owner, owner }, 'scoutQuadcopter', 23, 22, { id: 'recovery-test-drone' })
    Object.assign(drone, { flightState: 'grounded', altitude: 0, quadcopterBattery: 0, quadcopterLandingMs: 0 })
    state.units.push(drone)
    const site = createBuilding('droneFactory', 27, 21)
    Object.assign(site, { id: 'recovery-test-factory', owner, constructionFinished: true })
    state.buildings.push(site)
    placeBuilding(site, state.mapGrid, state.occupancyMap)
    state.gamePaused = false
    return { tank: tank.id, drone: drone.id }
  })
  await page.evaluate(async() => (await import('/src/replaySystem.js')).startReplayRecording())
  const canvas = page.locator('#gameCanvas')
  const clickTile = async(x, y) => {
    const position = await page.evaluate(({ x, y }) => {
      const { scrollOffset } = window.gameState
      return { x: x * 32 + 16 - scrollOffset.x, y: y * 32 + 16 - scrollOffset.y }
    }, { x, y })
    await canvas.click({ position })
  }
  const read = () => page.evaluate(ids => {
    const tank = window.gameState.units.find(u => u.id === ids.tank)
    const drone = window.gameState.units.find(u => u.id === ids.drone)
    return { selected: tank?.selected, cargo: tank?.quadRecoveryCargo, carriedBy: drone?.embarkedOnId, flightState: drone?.flightState,
      x: drone?.tileX, y: drone?.tileY, factoryWidth: window.gameState.buildings.find(b => b.id === 'recovery-test-factory')?.width,
      factoryHeight: window.gameState.buildings.find(b => b.id === 'recovery-test-factory')?.height }
  }, ids)
  await clickTile(20, 22)
  await expect.poll(async() => (await read()).selected).toBe(true)
  await clickTile(23, 22)
  await expect.poll(read).toMatchObject({ cargo: [ids.drone], carriedBy: ids.tank })
  await page.evaluate(async() => (await import('/src/saveGame.js')).saveGame('Recovery cargo checkpoint'))
  await clickTile(27, 21)
  await expect.poll(read, { timeout: 15000 }).toMatchObject({ cargo: [], carriedBy: null })
  const { x, y, factoryWidth, factoryHeight } = await read()
  const dx = Math.max(27 - x, x - (27 + factoryWidth - 1), 0)
  const dy = Math.max(21 - y, y - (21 + factoryHeight - 1), 0)
  expect(dx + dy).toBe(1)
  await expect.poll(read).toMatchObject({ flightState: 'airborne' })
  await page.evaluate(async() => {
    const { listReplays, loadReplay, stopReplayRecording } = await import('/src/replaySystem.js')
    stopReplayRecording()
    await loadReplay(listReplays()[0].key)
  })
  await expect.poll(read, { timeout: 20000 }).toMatchObject({ cargo: [], carriedBy: null, flightState: 'airborne' })
  await page.evaluate(async() => {
    const { loadGame, getSaveGames } = await import('/src/saveGame.js')
    const key = getSaveGames().find(entry => entry.label === 'Recovery cargo checkpoint').key
    await loadGame(key)
  })
  await expect.poll(read).toMatchObject({ cargo: [ids.drone], carriedBy: ids.tank, flightState: 'grounded' })
})

test('[E00335] AGF drag-box collects up to five landed drones with a mixed selection', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  const ids = await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const state = window.gameState
    const owner = window.__regression.human
    const tank = createUnit({ id: owner, owner }, 'recoveryTank', 20, 22, { id: 'group-recovery-tank' })
    const escort = createUnit({ id: owner, owner }, 'lightTank', 20, 25, { id: 'group-recovery-escort' })
    state.units.push(tank, escort)
    updateUnitOccupancy(tank, -1, -1, state.occupancyMap)
    updateUnitOccupancy(escort, -1, -1, state.occupancyMap)
    tank.selected = escort.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, tank, escort)
    const drones = Array.from({ length: 6 }, (_value, i) => {
      const drone = createUnit({ id: owner, owner }, 'scoutQuadcopter', 23 + i, 22, { id: 'group-drone-' + i })
      Object.assign(drone, { flightState: 'grounded', altitude: 0, quadcopterBattery: i === 0 ? 50 : 0, quadcopterLandingMs: 0 })
      state.units.push(drone)
      return drone.id
    })
    state.gamePaused = false
    return { tank: tank.id, drones }
  })
  await page.evaluate(async() => (await import('/src/replaySystem.js')).startReplayRecording())
  const canvas = page.locator('#gameCanvas')
  const mapPoint = (x, y) => page.evaluate(({ x, y }) => {
    const { scrollOffset } = window.gameState
    return { x: x * 32 + 16 - scrollOffset.x, y: y * 32 + 16 - scrollOffset.y }
  }, { x, y })
  const box = await canvas.boundingBox()
  const a = await mapPoint(22, 21), b = await mapPoint(29, 23)
  await page.mouse.move(box.x + a.x, box.y + a.y)
  await page.mouse.down()
  await page.mouse.move(box.x + b.x, box.y + b.y, { steps: 12 })
  expect(await page.evaluate(() => window.gameState.attackGroupMode)).toBe(true)
  await page.mouse.up()
  const read = () => page.evaluate(ids => {
    const tank = window.gameState.units.find(u => u.id === ids.tank)
    const drones = ids.drones.map(id => window.gameState.units.find(unit => unit.id === id))
    return { cargo: tank?.quadRecoveryCargo, order: tank?.quadRecoveryOrder, x: tank?.tileX,
      uncollected: drones.filter(unit => !unit?.embarkedOnId).map(unit => unit.id),
      charged: drones[0]?.quadcopterBattery }
  }, ids)
  const expected = { cargo: ids.drones.slice(0, 5), order: null, uncollected: [ids.drones[5]], charged: 50 }
  await expect.poll(read, { timeout: 30000 }).toMatchObject(expected)
  expect((await read()).x).toBeGreaterThan(20)
  await page.evaluate(async() => {
    const { listReplays, loadReplay, stopReplayRecording } = await import('/src/replaySystem.js')
    stopReplayRecording()
    await loadReplay(listReplays()[0].key)
  })
  await expect.poll(read, { timeout: 30000 }).toMatchObject(expected)
})

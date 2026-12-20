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

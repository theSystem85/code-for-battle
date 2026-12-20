import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00328] resumes saved quadcopter delivery and reproduces production and delivery on replay @slow', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  await page.evaluate(async() => {
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { createUnit } = await import('/src/units.js')
    const state = window.gameState
    const owner = window.__regression.human
    const factory = createBuilding('droneFactory', 18, 19)
    factory.id = 'quad-persistence-factory'
    factory.owner = owner
    factory.constructionFinished = true
    factory.rallyPoint = { x: 23, y: 20 }
    state.money = 100000
    state.buildings.push(factory)
    placeBuilding(factory, state.mapGrid, state.occupancyMap)
    const recipient = createUnit({ id: owner, owner }, 'tank_v1', 27, 21, { id: 'quad-persistence-ally' })
    recipient.gas = 100
    window.gameInstance.units.push(recipient)
    window.gameInstance.productionController.syncTechTreeWithBuildings()
    window.gameInstance.productionController.activateTab('units')
    state.gamePaused = false
  })
  await page.evaluate(async() => (await import('/src/replaySystem.js')).startReplayRecording())
  await page.locator('[data-unit-type="supplyQuadcopter"]').click()
  await expect.poll(() => page.evaluate(() => {
    const unit = window.gameState.units.find(u => u.type === 'supplyQuadcopter')
    return unit?.tileX === 23 && !unit.moveTarget
  }), { timeout: 20000 }).toBe(true)

  await page.evaluate(async() => {
    const { applyMapAction } = await import('/src/ui/mapActions/mapActionCommands.js')
    const { saveGame } = await import('/src/saveGame.js')
    const state = window.gameState
    const unit = state.units.find(u => u.type === 'supplyQuadcopter')
    if (!applyMapAction({ action: 'scoutFuelUnit', entityIds: [unit.id], targetId: 'quad-persistence-ally' },
      state.humanPlayer, { units: state.units, buildings: state.buildings, commands: window.unitCommandsHandler, mapGrid: state.mapGrid })) {
      throw new Error('Supply order not accepted')
    }
    saveGame('Quadcopter checkpoint')
  })
  const readResult = () => page.evaluate(() => {
    const state = window.gameState
    const unit = state.units.find(u => u.type === 'supplyQuadcopter')
    const ally = state.units.find(u => u.id === 'quad-persistence-ally')
    return { supplies: unit?.supplyFuel, activeOrder: unit?.scoutSupplyOrder ?? null, fuel: Math.round(ally?.gas) }
  })
  const expected = { supplies: 0, activeOrder: null, fuel: 800 }
  await expect.poll(readResult).toEqual(expected)
  await page.evaluate(async() => {
    const { listReplays, loadReplay, stopReplayRecording } = await import('/src/replaySystem.js')
    stopReplayRecording()
    await loadReplay(listReplays()[0].key)
  })
  await expect.poll(readResult, { timeout: 20000 }).toEqual(expected)
  await page.evaluate(async() => {
    const { getSaveGames, loadGame } = await import('/src/saveGame.js')
    const key = getSaveGames().find(entry => entry.label === 'Quadcopter checkpoint').key
    await loadGame(key)
    window.gameState.gamePaused = false
  })
  await expect.poll(readResult, { timeout: 15000 }).toEqual(expected)
})

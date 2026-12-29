import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99884] empty harvesters restored from a save request real sequential fuel service before obeying move orders', async({ page }) => {
  await prepareRegressionScenario(page, 821, 64, 90000)
  const result = await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const { updateHarvesterLogic } = await import('/src/game/harvesterLogic.js')
    const { updateTankerTruckLogic } = await import('/src/game/tankerTruckLogic.js')
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { updateGlobalPathfinding } = await import('/src/game/pathfinding.js')
    const { rebuildSpatialQuadtree } = await import('/src/game/spatialQuadtree.js')
    const { saveGame, loadGame, getSaveGames, waitForSavedGamePreparation } = await import('/src/saveGame.js')
    const gs = window.gameState
    const owner = window.__regression.human
    const add = (type, x, y) => {
      const unit = createUnit({ owner, id: owner }, type, x, y)
      gs.units.push(unit)
      updateUnitOccupancy(unit, -1, -1, gs.occupancyMap)
      return unit
    }
    const units = [add('harvester', 23, 23), add('harvester', 25, 23)]
    const ids = units.map(unit => unit.id)
    for (const unit of units) {
      unit.gas = 0
      unit.outOfGasPlayed = true
      unit.needsEmergencyFuel = true
      unit.emergencyFuelRequestTime = 100
    }
    saveGame('Empty harvester recovery fixture')
    const save = getSaveGames().find(row => row.label === 'Empty harvester recovery fixture')
    if (!save || !loadGame(save.key)) throw new Error('Synthetic save failed')
    await waitForSavedGamePreparation()
    gs.gamePaused = true
    const loaded = ids.map(id => gs.units.find(unit => unit.id === id))
    if (loaded.some(unit => !unit)) throw new Error('Synthetic units not restored')
    updateHarvesterLogic(loaded, gs.mapGrid, gs.occupancyMap, gs, gs.factories, 1000)
    const requested = loaded.every(unit => unit.needsEmergencyFuel && unit.emergencyFuelRequestTime > 0)
    const before = loaded.map(unit => ({ x: unit.x, y: unit.y }))
    const destinations = [{ x: 23, y: 29 }, { x: 25, y: 29 }]
    loaded.forEach((unit, i) => window.unitCommandsHandler.handleMovementCommand([unit],
      (destinations[i].x + 0.5) * 32, (destinations[i].y + 0.5) * 32, gs.mapGrid))
    for (let i = 0; i < 10; i++) {
      updateUnitMovement(loaded, gs.mapGrid, gs.occupancyMap, gs, 1000 + i * 50, gs.factories, [], 50)
      updateHarvesterLogic(loaded, gs.mapGrid, gs.occupancyMap, gs, gs.factories, 1000 + i * 50)
    }
    const stayedEmpty = loaded.every((unit, i) => unit.gas === 0 && unit.x === before[i].x && unit.y === before[i].y)
    const tanker = add('tankerTruck', 24, 23)
    const initialSupply = tanker.supplyGas
    const serviceUnits = [tanker, ...loaded]
    for (let i = 0; i < 300; i++) {
      updateTankerTruckLogic(serviceUnits, gs, 100)
      if (loaded.every(unit => unit.gas > 0 && !unit.needsEmergencyFuel)) break
    }
    const received = loaded.map(unit => unit.gas)
    const supplied = initialSupply - tanker.supplyGas
    loaded.forEach((unit, i) => window.unitCommandsHandler.handleMovementCommand([unit],
      (destinations[i].x + 0.5) * 32, (destinations[i].y + 0.5) * 32, gs.mapGrid))
    let arrived = false
    for (let i = 0; i < 1200; i++) {
      gs.simulationTime += 50
      rebuildSpatialQuadtree(gs.units)
      updateGlobalPathfinding(loaded, gs.mapGrid, gs.occupancyMap, gs)
      updateUnitMovement(loaded, gs.mapGrid, gs.occupancyMap, gs, gs.simulationTime, gs.factories, [], 50)
      updateHarvesterLogic(loaded, gs.mapGrid, gs.occupancyMap, gs, gs.factories, gs.simulationTime)
      arrived = loaded.every((unit, j) => unit.tileX === destinations[j].x && unit.tileY === destinations[j].y)
      if (arrived) break
    }
    return { requested, stayedEmpty, received, supplied, arrived }
  })
  expect(result.requested).toBe(true)
  expect(result.stayedEmpty).toBe(true)
  expect(result.received.every(gas => gas > 0)).toBe(true)
  expect(result.supplied).toBeCloseTo(result.received.reduce((sum, gas) => sum + gas, 0), 5)
  expect(result.arrived).toBe(true)
})

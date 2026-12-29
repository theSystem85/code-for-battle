import { test, expect } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E98410] a three-tile gate allows ordinary friendly service traffic and raises again', async({ page }) => {
  test.setTimeout(180000)
  await page.setViewportSize({ width: 900, height: 600 })
  await prepareRegressionScenario(page, 821, 64, 90000)
  const result = await page.evaluate(async() => {
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { createUnit, updateUnitOccupancy, findPathForOwner } = await import('/src/units.js')
    const { advanceWallGate } = await import('/src/game/wallGate.js')
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { updateGlobalPathfinding } = await import('/src/game/pathfinding.js')
    const { rebuildSpatialQuadtree } = await import('/src/game/spatialQuadtree.js')
    const gs = window.gameState
    const owner = window.__regression.human
    const add = (type, x, y) => {
      const b = createBuilding(type, x, y)
      b.owner = owner
      b.constructionFinished = true
      gs.buildings.push(b)
      placeBuilding(b, gs.mapGrid, gs.occupancyMap, { recordTransition: false })
      return b
    }
    const gate = add('wallGateHorizontal', 25, 27)
    for (let x = 16; x <= 40; x++) if (x < 25 || x > 27) add('concreteWall', x, 27)
    const unit = createUnit({ owner, id: owner }, 'tankerTruck', 26, 22)
    gs.units.push(unit)
    updateUnitOccupancy(unit, -1, -1, gs.occupancyMap)
    const destination = { x: 26, y: 33 }
    const route = findPathForOwner({ x: 26, y: 22 }, destination, gs.mapGrid, gs.occupancyMap, owner)
    window.unitCommandsHandler.handleMovementCommand([unit], (destination.x + 0.5) * 32, (destination.y + 0.5) * 32, gs.mapGrid)
    let opened = false
    let crossed = false
    let passedGate = false
    for (let i = 0; i < 800; i++) {
      gs.simulationTime += 50
      advanceWallGate(gate, gs.units, gs.simulationTime, gs)
      rebuildSpatialQuadtree(gs.units)
      updateGlobalPathfinding(gs.units, gs.mapGrid, gs.occupancyMap, gs)
      updateUnitMovement(gs.units, gs.mapGrid, gs.occupancyMap, gs, gs.simulationTime, gs.factories, [], 50)
      opened ||= gate.gateLowered === 1
      passedGate ||= unit.tileY === 27 && unit.tileX >= 25 && unit.tileX <= 27 && gate.gateLowered === 1
      crossed ||= unit.tileY > 27
      if (crossed && opened && gate.gateLowered === 0) break
    }
    gs.shadowOfWarEnabled = false
    gs.scrollOffset.x = 16 * 32
    gs.scrollOffset.y = 20 * 32
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    return { route, opened, crossed, passedGate, closed: gate.gateLowered === 0, tile: [unit.tileX, unit.tileY], buttons: Boolean(document.querySelector('[data-building-type=wallGateHorizontal]') && document.querySelector('[data-building-type=wallGateVertical]')) }
  })
  expect(result.buttons).toBe(true)
  expect(result.opened).toBe(true)
  expect(result.crossed).toBe(true)
  expect(result.passedGate).toBe(true)
  expect(result.closed).toBe(true)
  await page.locator('#gameCanvas').screenshot({ path: test.info().outputPath('wall-gate-closed.png') })
})

test('[E98411] a partially lowered wall gate preserves its game state in a local save', async({ page }) => {
  test.setTimeout(180000)
  await prepareRegressionScenario(page, 821, 64, 90000)
  const result = await page.evaluate(async() => {
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { saveGame, loadGame, getSaveGames, waitForSavedGamePreparation } = await import('/src/saveGame.js')
    const gs = window.gameState
    const gate = createBuilding('wallGateVertical', 26, 27)
    gate.owner = window.__regression.human
    gate.constructionFinished = true
    gate.gateLowered = 0.3
    gate.gateLastUpdate = gs.simulationTime
    gs.buildings.push(gate)
    placeBuilding(gate, gs.mapGrid, gs.occupancyMap, { recordTransition: false })
    gs.availableBuildingTypes.delete('wallGateHorizontal')
    gs.availableBuildingTypes.delete('wallGateVertical')
    gs.availableBuildingTypes.add('concreteWall')
    saveGame('Gate restoration fixture')
    const save = getSaveGames().find(row => row.label === 'Gate restoration fixture')
    if (!save || !loadGame(save.key)) throw new Error('Synthetic save failed')
    await waitForSavedGamePreparation()
    gs.gamePaused = true
    const restored = gs.buildings.find(b => b.id === gate.id)
    return { available: gs.availableBuildingTypes.has('wallGateHorizontal') && gs.availableBuildingTypes.has('wallGateVertical'), type: restored?.type, lowered: restored?.gateLowered, footprint: [27, 28, 29].every(y => gs.mapGrid[y][26].building === restored) }
  })
  expect(result.available).toBe(true)
  expect(result.type).toBe('wallGateVertical')
  expect(result.lowered).toBeCloseTo(0.3)
  expect(result.footprint).toBe(true)
})

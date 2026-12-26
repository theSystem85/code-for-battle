import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E13400] real ordinary service displacement transfers each tile occupancy mark exactly once', async({ page }, info) => {
  test.setTimeout(120_000)
  await prepareRegressionScenario(page, '418&size=64&players=2')
  const result = await page.evaluate(async() => {
    const { updateUnitPosition } = await import('/src/game/movementCore.js')
    const { fixedOccupancyCount, movableOccupancyCount } = await import('/src/game/occupancyTags.js')
    const { initSpatialQuadtree, rebuildSpatialQuadtree } = await import('/src/game/spatialQuadtree.js')
    const { MovementCollisionIndex } = await import('/src/game/movementCollisionIndex.js')
    const { registerDecorationLayout } = await import('/src/game/decorationLayoutRegistry.js')
    const state = window.gameState
    const tile = unit => ({ x: Math.floor((unit.x + 16) / 32), y: Math.floor((unit.y + 16) / 32) })
    // Restrict the fixture to a neutral, ordinary civilian service lane in
    // the real game. No AI, hostile entities, orders or targeting.
    registerDecorationLayout(state.mapGrid, null)
    for (let y = 18; y < 32; y++) for (let x = 18; x < 36; x++) delete state.mapGrid[y][x].tags
    const idle = window.__regression.unit('tankerTruck', window.__regression.human, 26, 24)
    idle.x = 26 * 32 + 13
    const driver = window.__regression.unit('fireEngine', window.__regression.human, 20, 24)
    const units = [driver, idle]
    driver.path = Array.from({ length: 10 }, (_, i) => ({ x: 21 + i, y: 24 }))
    driver.moveTarget = { x: 30, y: 24 }
    state.gamePaused = true
    state.simulationTime = 10000
    const index = new MovementCollisionIndex()
    const width = state.mapGrid[0].length
    initSpatialQuadtree(width * 32, state.mapGrid.length * 32)
    index.rebuild(units, width)
    const start = tile(idle), driverStart = driver.x
    const fixedBefore = []
    for (let y = 18; y < 32; y++) for (let x = 18; x < 36; x++) fixedBefore.push(fixedOccupancyCount(state.occupancyMap[y][x]))
    let firstViolation = null, maxDisplacement = 0
    for (let frame = 0; frame < 1200; frame++) {
      state.simulationTime += 1000 / 60
      rebuildSpatialQuadtree(units)
      for (const unit of units) {
        updateUnitPosition(unit, state.mapGrid, state.occupancyMap, state.simulationTime, units, state, [], index)
        index.update(unit)
      }
      index.rebuild(units, width)
      const positions = units.map(tile)
      maxDisplacement = Math.max(maxDisplacement, Math.abs(tile(idle).x - start.x))
      if (firstViolation) continue
      for (let y = 18; y < 32; y++) for (let x = 18; x < 36; x++) {
        const expected = positions.filter(position => position.x === x && position.y === y).length
        const actual = movableOccupancyCount(state.occupancyMap[y][x])
        if (actual !== expected && !firstViolation) firstViolation = { frame, x, y, expected, actual }
      }
    }
    const fixedAfter = []
    for (let y = 18; y < 32; y++) for (let x = 18; x < 36; x++) fixedAfter.push(fixedOccupancyCount(state.occupancyMap[y][x]))
    state.scrollOffset.x = 19 * 32
    state.scrollOffset.y = 20 * 32
    return { firstViolation, maxDisplacement, driverProgress: driver.x - driverStart,
      fixedUnchanged: fixedBefore.every((value, i) => value === fixedAfter[i]) }
  })
  expect(result.driverProgress).toBeGreaterThan(32)
  expect(result.maxDisplacement).toBeGreaterThanOrEqual(2)
  expect(result.firstViolation, JSON.stringify(result.firstViolation)).toBeNull()
  expect(result.fixedUnchanged).toBe(true)
  await page.locator('#gameCanvas').screenshot({ path: info.outputPath('ordinary-service-displacement.png') })
})

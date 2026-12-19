import { test, expect } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00322] offscreen construction finishes on the same simulation tick at 1x and maximum speed', async({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 })
  await prepareRegressionScenario(page, 212, 64)
  const results = await page.evaluate(async() => {
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { BUILDING_CONSTRUCTION_DURATION_MS } = await import('/src/game/buildingConstruction.js')
    const gs = window.gameState
    const slider = document.getElementById('speedMultiplier')
    const results = []
    for (const [speed, x] of [[1, 36], [Number(slider.max), 39]]) {
      slider.value = String(speed)
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      if (gs.speedMultiplier !== speed) throw Error('Game did not apply speed control')
      gs.scrollOffset.x = 0
      gs.scrollOffset.y = 0
      const building = createBuilding('powerPlant', x, 38)
      building.owner = gs.humanPlayer
      gs.buildings.push(building)
      placeBuilding(building, gs.mapGrid, gs.occupancyMap)
      // Capture immediately after the production update, not after rAF may
      // have grouped several more simulation steps at maximum speed.
      results.push(await new Promise(resolve => {
        let accumulator = gs.simulationAccumulator
        let tick = 0
        let previousTime = gs.simulationTime
        let early = null
        Object.defineProperty(gs, 'simulationAccumulator', {
          configurable: true, enumerable: true, get: () => accumulator,
          set(value) {
            accumulator = value
            if (gs.simulationTime === previousTime) return
            previousTime = gs.simulationTime
            const elapsed = gs.simulationTime - building.simulationConstructionStartedAt
            tick++
            if (elapsed < BUILDING_CONSTRUCTION_DURATION_MS && building.constructionFinished) early = tick
            if (!building.constructionFinished && elapsed < BUILDING_CONSTRUCTION_DURATION_MS + 100) return
            gs.gamePaused = true
            Object.defineProperty(gs, 'simulationAccumulator', { configurable: true, enumerable: true, writable: true, value: 0 })
            resolve({ speed, tick, elapsed, early, finished: building.constructionFinished })
          }
        })
        gs.gamePaused = false
      }))
    }
    return results
  })
  for (const result of results) {
    expect(result.early).toBeNull()
    expect(result.finished).toBe(true)
    expect(result.elapsed).toBeGreaterThanOrEqual(5000)
    expect(result.elapsed).toBeLessThan(5017)
  }
  expect(Math.abs(results[0].tick - results[1].tick)).toBeLessThanOrEqual(1)
})

import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99800] selected service vehicles park on separate nearby tiles after an ordinary map click', async({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await prepareRegressionScenario(page, 821, 64, 90000)
  const click = await page.evaluate(async() => {
    const { createUnit, buildOccupancyMap } = await import('/src/units.js')
    const gs = window.gameState
    gs.shadowOfWarEnabled = false
    const types = ['harvester', 'ambulance', 'fireEngine']
    const fleet = Array.from({ length: 6 }, (_, index) =>
      createUnit({ id: gs.humanPlayer, owner: gs.humanPlayer },
        types[index % types.length], 19 + index % 3 * 2, 20 + Math.floor(index / 3) * 2))
    gs.units.push(...fleet)
    gs.occupancyMap = buildOccupancyMap(gs.units, gs.mapGrid)
    fleet.forEach(unit => { unit.selected = true; window.selectedUnitsRef.push(unit) })
    window.__parkingFleet = fleet
    const box = document.getElementById('gameCanvas').getBoundingClientRect()
    window.gameInstance.gameLoop.requestRender()
    return { x: box.left + 27 * 32 + 16 - gs.scrollOffset.x, y: box.top + 26 * 32 + 16 - gs.scrollOffset.y }
  })
  await page.mouse.click(click.x, click.y)
  const orders = await page.evaluate(() => window.__parkingFleet.map(unit => unit.moveTarget))
  expect(orders.every(Boolean), JSON.stringify(orders)).toBe(true)
  expect(new Set(orders.map(tile => JSON.stringify(tile))).size).toBe(orders.length)
  const result = await page.evaluate(async() => {
    const gs = window.gameState
    const fleet = window.__parkingFleet
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { rebuildSpatialQuadtree } = await import('/src/game/spatialQuadtree.js')
    const destinations = fleet.map(unit => ({ ...unit.moveTarget }))
    let minimum = Infinity
    let frames = 0
    const started = performance.now()
    const sample = () => {
      for (let i = 0; i < fleet.length; i++) {
        for (let j = i + 1; j < fleet.length; j++) {
          minimum = Math.min(minimum, Math.hypot(fleet[i].x - fleet[j].x, fleet[i].y - fleet[j].y))
        }
      }
    }
    while (frames++ < 1200) {
      rebuildSpatialQuadtree(gs.units)
      updateUnitMovement(gs.units, gs.mapGrid, gs.occupancyMap, gs, started + frames * 25, gs.factories, [], 25)
      sample()
      if (fleet.every(unit => !unit.moveTarget && !unit.path?.length)) break
    }
    window.gameInstance.gameLoop.requestRender()
    return { minimum, frames, positions: fleet.map(unit => ({ x: unit.tileX, y: unit.tileY })), destinations,
      remaining: fleet.filter(unit => unit.moveTarget || unit.path?.length).length }
  })
  expect(result.remaining, JSON.stringify(result)).toBe(0)
  expect(new Set(result.positions.map(tile => JSON.stringify(tile))).size).toBe(6)
  expect(result.minimum, JSON.stringify(result)).toBeGreaterThanOrEqual(23.95)
})

import { test, expect } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

// Neutral synthetic service traffic only; no unit action beyond ordinary movement.
test('[E09276] two friendly fire engines in a normal saved scenario pass on an open lane without route replacement', async({ page }) => {
  await loadSharedScenario(page, 'E09276', 'qa-friendly-traffic-a')
  const result = await page.evaluate(async() => {
    const state = window.gameState
    state.gamePaused = true
    const { updateUnitPosition } = await import('/src/game/movementCore.js')
    const { renderProfiler } = await import('/src/performance/renderProfiler.js')
    const { resetPerformanceStatistics } = await import('/src/performanceUtils.js')
    renderProfiler.setEnabled(true, { persist: false })
    resetPerformanceStatistics()
    const { initSpatialQuadtree, rebuildSpatialQuadtree } = await import('/src/game/spatialQuadtree.js')
    const { MovementCollisionIndex } = await import('/src/game/movementCollisionIndex.js')
    const { factories } = await import('/src/main.js')
    const pair = ['qa-friendly-traffic-a', 'qa-friendly-traffic-b'].map(id => state.units.find(unit => unit.id === id))
    const index = new MovementCollisionIndex()
    const paths = pair.map(unit => unit.path.map(tile => ({ ...tile })))
    const requests = () => window.performanceStatistics?.findPath?.callCount || 0
    const before = requests()
    let minGap = Infinity
    let preContactSide = 0
    const initialY = pair.map(unit => unit.y)
    let hadContact = false
    let pathsReplaced = false
    initSpatialQuadtree(state.mapGrid[0].length * 32, state.mapGrid.length * 32)
    for (let tick = 0; tick < 240; tick++) {
      state.simulationTime += 1000 / 60
      rebuildSpatialQuadtree(pair)
      index.rebuild(pair, state.mapGrid[0].length)
      for (const unit of pair) {
        updateUnitPosition(unit, state.mapGrid, state.occupancyMap, state.simulationTime, pair, state, factories, index)
        index.update(unit)
      }
      const gap = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y)
      minGap = Math.min(minGap, gap)
      if (gap < 24) hadContact = true
      if (!hadContact) preContactSide = Math.max(preContactSide, Math.min(pair[0].y - initialY[0], initialY[1] - pair[1].y))
      for (let i = 0; i < pair.length; i++) {
        const path = pair[i].path
        if (path.length > paths[i].length || JSON.stringify(path) !== JSON.stringify(paths[i].slice(paths[i].length - path.length))) pathsReplaced = true
      }
      if (pair[0].x > pair[1].x + 24) break
    }
    window.gameInstance.gameLoop.requestRender()
    return { passed: pair[0].x > pair[1].x, gap: minGap, preContactSide, pathsReplaced, pathRequests: requests() - before }
  })
  expect(result.passed).toBe(true)
  expect(result.preContactSide).toBeGreaterThan(2)
  // Existing minimum-separation fallback uses a 95% margin; the local
  // pre-steer is not required to eliminate every contact in this full path pass.
  expect(result.gap).toBeGreaterThanOrEqual(24 * 0.95)
  expect(result.pathsReplaced).toBe(false)
  expect(result.pathRequests).toBe(0)
})

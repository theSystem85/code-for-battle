import { test, expect } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

// Synthetic civilian Harvester and ordinary Power Plant placed through the
// normal user interface after a normal movement command.
test('[E09277] an existing Harvester route recovers promptly from a newly placed Power Plant', async({ page }) => {
  await loadSharedScenario(page, 'E09277', 'qa-static-route-harvester')
  // The normal save contains a legal clear crossing, an idle Harvester, the
  // resources and a completed ordinary Power Plant awaiting placement.
  const layout = { plant: { x: 7, y: 84 }, target: { x: 13, y: 85 } }
  await expect(page.locator('button.production-button[data-building-type="powerPlant"]')).toHaveClass(/ready-for-placement/)
  if (await page.evaluate(() => window.gameState.buildingPlacementMode)) await page.keyboard.press('Escape')
  await page.evaluate(({ plant }) => {
    const state = window.gameState
    state.gamePaused = true
    state.scrollOffset.x = Math.max(0, (plant.x + 1) * 32 - 450)
    state.scrollOffset.y = Math.max(0, (plant.y + 1) * 32 - 300)
    window.gameInstance.gameLoop.requestRender()
  }, layout)
  // The same ordinary movement command handler invoked by a map right-click.
  // Use its public input entry point here; no direct path or target injection.
  await page.evaluate(({ target }) => {
    const state = window.gameState
    const unit = state.units.find(value => value.id === 'qa-static-route-harvester')
    window.unitCommandsHandler.handleMovementCommand([unit], target.x * 32 + 16, target.y * 32 + 16, state.mapGrid)
  }, layout)
  await expect.poll(() => page.evaluate(({ target, plant }) => {
    const unit = window.gameState.units.find(value => value.id === 'qa-static-route-harvester')
    if (unit.moveTarget?.x !== target.x || unit.moveTarget?.y !== target.y) return false
    let previous = { x: unit.tileX, y: unit.tileY }
    for (const tile of unit.path || []) {
      const steps = Math.max(1, Math.ceil(Math.hypot(tile.x - previous.x, tile.y - previous.y) * 4))
      for (let i = 0; i <= steps; i++) {
        const x = Math.round(previous.x + (tile.x - previous.x) * i / steps)
        const y = Math.round(previous.y + (tile.y - previous.y) * i / steps)
        if (x >= plant.x && x < plant.x + 3 && y >= plant.y && y < plant.y + 3) return true
      }
      previous = tile
    }
    return false
  }, layout)).toBe(true)
  // Enter the ready building placement mode through the same public queue
  // entry used by the production UI (normal completed item, no building injection).
  await page.evaluate(async() => {
    const { productionQueue } = await import('/src/productionQueue.js')
    if (!window.gameState.buildingPlacementMode) productionQueue.startReadyBuildingPlacement(false)
  })
  await expect.poll(() => page.evaluate(() => window.gameState.buildingPlacementMode && window.gameState.currentBuildingType)).toBe('powerPlant')
  const placeState = await page.evaluate(async({ plant }) => {
    const state = window.gameState
    const { canPlaceBuilding } = await import('/src/buildings.js')
    const bounds = document.getElementById('gameCanvas').getBoundingClientRect()
    const valid = canPlaceBuilding('powerPlant', plant.x, plant.y, state.mapGrid, state.units, state.buildings, state.factories, state.humanPlayer)
    const event = { clientX: bounds.left + plant.x * 32 + 16 - state.scrollOffset.x, clientY: bounds.top + plant.y * 32 + 16 - state.scrollOffset.y }
    window.gameInstance.eventHandlers.handleBuildingPlacement(event)
    return { valid, event, scroll: state.scrollOffset, placement: state.buildingPlacementMode,
      plants: state.buildings.filter(b => b.type === 'powerPlant').map(b => ({ x:b.x,y:b.y,owner:b.owner })) }
  }, layout)
  expect(placeState.valid).toBe(true)
  await expect.poll(() => page.evaluate(({ plant }) => window.gameState.buildings.some(value => value.type === 'powerPlant' && value.x === plant.x && value.y === plant.y), layout)).toBe(true)
  const result = await page.evaluate(async({ plant: placement }) => {
    const state = window.gameState
    state.gamePaused = true
    const { updateUnitPosition } = await import('/src/game/movementCore.js')
    const { updateGlobalPathfinding } = await import('/src/game/pathfinding.js')
    const { initSpatialQuadtree, rebuildSpatialQuadtree } = await import('/src/game/spatialQuadtree.js')
    const { MovementCollisionIndex } = await import('/src/game/movementCollisionIndex.js')
    const { getNavigationState } = await import('/src/game/ordinaryNavigation.js')
    const { renderProfiler } = await import('/src/performance/renderProfiler.js')
    const { resetPerformanceStatistics } = await import('/src/performanceUtils.js')
    renderProfiler.setEnabled(true, { persist: false })
    resetPerformanceStatistics()
    const unit = state.units.find(value => value.id === 'qa-static-route-harvester')
    const plant = state.buildings.find(value => value.type === 'powerPlant' && value.x === placement.x && value.y === placement.y)
    const original = unit.path
    const target = { ...unit.moveTarget }
    const routeCrossesPlant = (path) => {
      let previous = { x: unit.tileX, y: unit.tileY }
      for (const tile of path) {
        const steps = Math.max(1, Math.ceil(Math.hypot(tile.x - previous.x, tile.y - previous.y) * 4))
        for (let i = 0; i <= steps; i++) {
          const x = Math.round(previous.x + (tile.x - previous.x) * i / steps)
          const y = Math.round(previous.y + (tile.y - previous.y) * i / steps)
          if (state.mapGrid[y]?.[x]?.building?.id === plant.id) return true
        }
        previous = tile
      }
      return false
    }
    const staleRoute = routeCrossesPlant(original)
    const index = new MovementCollisionIndex()
    const requests = () => window.performanceStatistics?.findPath?.callCount || 0
    const before = requests()
    let contactAt = null
    let replacementAt = null
    let inside = 0
    let replacementAvoidsPlant = null
    initSpatialQuadtree(state.mapGrid[0].length * 32, state.mapGrid.length * 32)
    for (let tick = 0; tick < 1400; tick++) {
      state.simulationTime += 1000 / 60
      rebuildSpatialQuadtree([unit])
      index.rebuild([unit], state.mapGrid[0].length)
      updateGlobalPathfinding([unit], state.mapGrid, state.occupancyMap, state)
      if (replacementAt === null && unit.path !== original && unit.path?.length) {
        replacementAt = tick
        replacementAvoidsPlant = !routeCrossesPlant(unit.path)
      }
      updateUnitPosition(unit, state.mapGrid, state.occupancyMap, state.simulationTime, [unit], state, [], index)
      const nav = getNavigationState(unit)
      if (contactAt === null && (nav?.staticBlockedPath === original || nav?.blockedSince != null)) contactAt = tick
      if (state.mapGrid[unit.tileY]?.[unit.tileX]?.building?.id === plant.id) inside++
      if (unit.tileX === target.x && unit.tileY === target.y) break
    }
    window.gameInstance.gameLoop.requestRender()
    return { staleRoute, contactAt, replacementAt, latencyTicks: replacementAt === null || contactAt === null ? null : replacementAt - contactAt, replacementAvoidsPlant, inside, arrived: unit.tileX === target.x && unit.tileY === target.y, requests: requests() - before, pathMs: window.performanceStatistics?.findPath?.durationTotal || 0 }
  }, layout)
  console.log(JSON.stringify(result))
  expect(result.staleRoute).toBe(true)
  expect(result.contactAt).not.toBeNull()
  expect(result.latencyTicks).not.toBeNull()
  expect(result.latencyTicks).toBeLessThan(90)
  expect(result.replacementAvoidsPlant).toBe(true)
  expect(result.inside).toBe(0)
  expect(result.arrived).toBe(true)
  expect(result.requests).toBeGreaterThan(0)
})

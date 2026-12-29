import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E99993] single-instance construction stays placeable and legacy orders cannot block the next building', async({ page }) => {
  await page.goto('/?seed=11&size=64&players=1&tutorial=0')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.productionController)
  await waitForLoadingScreenHidden(page)
  await page.evaluate(async() => {
    const { productionQueue } = await import('/src/productionQueue.js')
    const { setProductionPlacementSetting } = await import('/src/ui/productionPlacementSettings.js')
    const state = window.gameState
    const controller = window.gameInstance.productionController
    window.gameInstance.gameLoop.stop()
    state.gamePaused = false
    state.money = 100000
    state.buildings.push({ type: 'radarStation', owner: state.humanPlayer, health: 200, constructionFinished: true },
      { type: 'powerPlant', owner: state.humanPlayer, health: 200, constructionFinished: true },
      { type: 'oreRefinery', owner: state.humanPlayer, health: 200, constructionFinished: true },
      { type: 'vehicleFactory', owner: state.humanPlayer, health: 200, constructionFinished: true })
    controller.forceUnlockBuildingType('commandCenter')
    controller.forceUnlockBuildingType('powerPlant')
    controller.activateTab('buildings')
    setProductionPlacementSetting('autoActivate', false)
    setProductionPlacementSetting('autoAdvance', false)
    window.__uniqueQueueTest = productionQueue
    controller.updateBuildingButtonStates()
  })
  const card = page.locator('[data-building-type="commandCenter"]')
  const power = page.locator('[data-building-type="powerPlant"]')
  await expect(card).toBeVisible()
  await expect(card).not.toHaveClass(/disabled/)
  await card.scrollIntoViewIfNeeded()
  const box = await card.boundingBox()
  const upper = { x: box.width / 2, y: box.height * 0.2 }
  await card.click({ position: upper })
  await card.click({ position: upper })
  await card.click({ position: upper })
  await expect(card.locator('.batch-counter')).toHaveText('1')
  await page.evaluate(() => {
    const q = window.__uniqueQueueTest
    q.updateProgress(q.currentBuilding.startTime + q.currentBuilding.duration + 1)
    window.gameInstance.productionController.updateBuildingButtonStates()
  })
  await expect(card).toHaveClass(/ready-for-placement/)
  await expect(card).not.toHaveClass(/disabled/)
  await card.dblclick({ position: upper })
  await expect.poll(() => page.evaluate(() => window.gameState.currentBuildingType)).toBe('commandCenter')
  expect(await page.evaluate(() => ({
    queued: window.__uniqueQueueTest.buildingItems.length,
    ready: window.__uniqueQueueTest.completedBuildings.length
  }))).toEqual({ queued: 0, ready: 1 })

  // Place the real ready structure via the map click handler.
  const point = await page.evaluate(async() => {
    const { canPlaceBuilding } = await import('/src/buildings.js')
    const state = window.gameState
    const game = window.gameInstance
    const canvas = document.getElementById('gameCanvas').getBoundingClientRect()
    for (let y = 1; y < state.mapGrid.length - 3; y++) {
      for (let x = 1; x < state.mapGrid[y].length - 3; x++) {
        if (!canPlaceBuilding('commandCenter', x, y, state.mapGrid, game.units, state.buildings, game.factories, state.humanPlayer)) continue
        state.scrollOffset.x = Math.max(0, x * 32 - 200)
        state.scrollOffset.y = Math.max(0, y * 32 - 200)
        return { x: canvas.left + x * 32 + 16 - state.scrollOffset.x, y: canvas.top + y * 32 + 16 - state.scrollOffset.y }
      }
    }
    return null
  })
  expect(point).not.toBeNull()
  await page.mouse.click(point.x, point.y)
  await expect.poll(() => page.evaluate(() => window.gameState.buildings.filter(b =>
    b.type === 'commandCenter' && b.owner === window.gameState.humanPlayer && b.health > 0).length)).toBe(1)
  await expect(card).toBeHidden()

  // Load a legacy queue representing the reported deadlock: an already placed
  // unique building plus a paid duplicate, and an unrelated order behind it.
  const recovered = await page.evaluate(() => {
    const q = window.__uniqueQueueTest
    const state = window.gameState
    state.buildingPlacementMode = false
    state.currentBuildingType = null
    const old = {
      buildingItems: [{ type: 'commandCenter', isBuilding: true }, { type: 'powerPlant', isBuilding: true }],
      currentBuilding: { type: 'commandCenter', duration: 10000, progress: 0.5 },
      buildingPaid: 1750, pausedBuilding: true, completedBuildings: []
    }
    const before = state.money
    q.restoreFromSerializableState(old)
    q.resumeProductionAfterUnpause()
    window.gameInstance.productionController.updateBuildingButtonStates()
    return { type: q.currentBuilding?.type, queued: q.buildingItems.map(item => item.type), refund: state.money - before }
  })
  expect(recovered).toEqual({ type: 'powerPlant', queued: ['powerPlant'], refund: 1750 })
  await expect(card).toBeHidden()
  await expect(power.locator('.batch-counter')).toHaveText('1')
  await page.evaluate(() => {
    const q = window.__uniqueQueueTest
    q.updateProgress(q.currentBuilding.startTime + q.currentBuilding.duration + 1)
    const state = window.gameState
    state.buildings.find(b => b.type === 'commandCenter' && b.owner === state.humanPlayer).health = 0
    window.gameInstance.productionController.updateBuildingButtonStates()
  })
  await expect(power).toHaveClass(/ready-for-placement/)
  await expect(card).toBeVisible()
  await expect(card).not.toHaveClass(/disabled/)
})

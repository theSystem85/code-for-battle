import { expect, test } from '@playwright/test'

test('[E98437] in-game restart removes the previous map oil and fire overlays', async({ page }) => {
  await page.goto('/?seed=41&size=64&players=1&oreFields=8&tutorial=0')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop)
  await expect(page.locator('#loadingScreen')).toBeHidden()

  const positions = await page.evaluate(async() => {
    const { restoreOilTrails } = await import('/src/game/oilTrails.js')
    const { restoreFires } = await import('/src/game/fireSystem.js')
    const state = window.gameState
    state.gamePaused = true
    const cells = []
    for (let y = 1; y < 20 && cells.length < 2; y++) {
      for (let x = 1; x < 20 && cells.length < 2; x++) {
        const tile = state.mapGrid[y][x]
        if (tile.type === 'land' && !tile.building && !tile.fire && !tile.ore) cells.push({ x, y })
      }
    }
    const [oil, fire] = cells
    restoreOilTrails(state, state.mapGrid, [{ ...oil, expiresAt: state.simulationTime + 60000, litAt: null }])
    restoreFires(state, state.mapGrid, [{ ...fire, age: 2, spreadElapsed: 0, suppression: 0 }])
    return { oil, fire, oilCount: state.oilTrails.length, fireCount: state.fires.length }
  })
  expect(positions.oilCount).toBe(1)
  expect(positions.fireCount).toBe(1)
  // Allow the renderer to draw the existing decorations before using Restart.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.locator('#restartBtn').click()
  await expect(page.locator('#loadingScreen')).toBeHidden()
  await expect.poll(() => page.evaluate(() => ({ oil: window.gameState.oilTrails.length, fire: window.gameState.fires.length }))).toEqual({ oil: 0, fire: 0 })
  const after = await page.evaluate(async({ oil, fire }) => {
    const { restoreOilTrails, getOilTrailAt, observeOilLeak } = await import('/src/game/oilTrails.js')
    const { restoreFires } = await import('/src/game/fireSystem.js')
    const { TILE_SIZE } = await import('/src/config.js')
    const state = window.gameState
    state.gamePaused = true
    const previousTileFire = state.mapGrid[fire.y][fire.x].fire != null
    const previousTileOil = getOilTrailAt(state, oil.x, oil.y) != null
    // Existing ordinary-service leak generation can create fresh artwork.
    const unit = { type: 'harvester', owner: state.humanPlayer, x: oil.x * TILE_SIZE, y: oil.y * TILE_SIZE, health: 50, maxHealth: 100, gas: 50, maxGas: 100, oilLeakActive: true }
    observeOilLeak(unit, state, state.mapGrid)
    const newOil = getOilTrailAt(state, oil.x, oil.y) != null
    // A real restored, active mark remains available after the clear, unlike a
    // former match's stale visual. Do not change the save/restore contract.
    restoreOilTrails(state, state.mapGrid, [{ ...oil, expiresAt: state.simulationTime + 60000, litAt: null }])
    restoreFires(state, state.mapGrid, [{ ...fire, age: 2, spreadElapsed: 0, suppression: 0 }])
    return { previousTileOil, previousTileFire, newOil, restoredOil: getOilTrailAt(state, oil.x, oil.y) != null, restoredFire: state.mapGrid[fire.y][fire.x].fire != null }
  }, positions)
  expect(after).toEqual({ previousTileOil: false, previousTileFire: false, newOil: true, restoredOil: true, restoredFire: true })
})

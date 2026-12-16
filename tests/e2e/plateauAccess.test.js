import { test, expect } from '@playwright/test'

test('[E00311] a ground unit climbs and descends through a generated open cliff face', async({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rts-map-river', 'true'))
  await page.goto('/?seed=301&size=120&players=4&oreFields=8')
  await page.waitForFunction(() => window.gameInstance?.gameLoop?.running && document.getElementById('loadingScreen')?.getAttribute('aria-busy') === 'false')
  const result = await page.evaluate(async() => {
    const { gameState: state } = await import('/src/gameState.js')
    const { createUnit, findPath } = await import('/src/units.js')
    const { initializeUnitMovement, updateUnitPosition } = await import('/src/game/movementCore.js')
    const { getEffectiveFireRange } = await import('/src/game/unitCombat/fireRange.js')
    const { TILE_SIZE } = await import('/src/config.js')
    state.gamePaused = true
    const grid = state.mapGrid
    const unit = createUnit({ owner: 'player1' }, 'lightTank', 84, 65)
    const target = createUnit({ owner: 'player2' }, 'lightTank', 84, 65)
    initializeUnitMovement(unit)
    const flat = getEffectiveFireRange(unit, target, grid)
    const climb = []
    let tick = 0
    for (const y of [69, 65]) {
      unit.moveTarget = { x: 84, y }
      unit.path = findPath({ x: unit.tileX, y: unit.tileY }, unit.moveTarget, grid, state.occupancyMap).slice(1)
      const levels = new Set()
      for (let n = 0; n < 600 && unit.tileY !== y; n++) {
        updateUnitPosition(unit, grid, state.occupancyMap, ++tick * 16, [unit], state)
        levels.add(grid[unit.tileY][unit.tileX].cliffLevel || 0)
      }
      climb.push([unit.tileX, unit.tileY, [...levels], (getEffectiveFireRange(unit, target, grid) - flat) / TILE_SIZE])
    }
    return climb
  })
  expect(result).toEqual([[84, 69, [0, 0.5, 1], 0.5], [84, 65, [1, 0.5, 0], 0]])
})

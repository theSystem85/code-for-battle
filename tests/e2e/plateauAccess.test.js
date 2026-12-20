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
    const unit = createUnit({ owner: 'player1' }, 'lightTank', 85, 65)
    const target = createUnit({ owner: 'player2' }, 'lightTank', 85, 65)
    initializeUnitMovement(unit)
    const flat = getEffectiveFireRange(unit, target, grid)
    const { UnitRenderer } = await import('/src/rendering/unitRenderer.js')
    const renderer = new UnitRenderer()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.canvas.width = Math.ceil(flat + TILE_SIZE + 3)
    const sample = () => {
      ctx.clearRect(0, 0, ctx.canvas.width, 4)
      renderer.renderElevationBonus(ctx, unit, 0, 2)
      return [flat - 2, flat + 2, flat + TILE_SIZE - 2, flat + TILE_SIZE + 1]
        .map(x => [...ctx.getImageData(x, 2, 1, 1).data])
    }
    const climb = []
    let ring, hidden, equal, delta
    let tick = 0
    for (const y of [69, 65]) {
      const x = y === 69 ? 84 : 85
      unit.moveTarget = { x, y }
      unit.path = findPath({ x: unit.tileX, y: unit.tileY }, unit.moveTarget, grid, state.occupancyMap).slice(1)
      const levels = new Set()
      for (let n = 0; n < 600 && (unit.tileX !== x || unit.tileY !== y); n++) {
        updateUnitPosition(unit, grid, state.occupancyMap, ++tick * 16, [unit], state)
        levels.add(grid[unit.tileY][unit.tileX].cliffLevel || 0)
      }
      if (y === 69) {
        delta = (getEffectiveFireRange(unit, target, grid) - getEffectiveFireRange(target, unit, grid)) / TILE_SIZE
        unit.selected = false
        hidden = sample()
        unit.selected = true
        ring = sample()
        unit.target = { ...unit }
        equal = sample()
        unit.target = null
      }
      climb.push([unit.tileX, unit.tileY, [...levels], (getEffectiveFireRange(unit, target, grid) - flat) / TILE_SIZE])
    }
    return { climb, delta, ring, hidden, equal }
  })
  const clear = [0, 0, 0, 0]
  const yellow = [255, 255, 0, 51]
  expect(result.delta).toBe(2)
  expect(result.ring).toEqual([clear, yellow, yellow, clear])
  expect(result.hidden).toEqual(Array(4).fill(clear))
  expect(result.equal).toEqual(result.hidden)
  expect(result.climb).toEqual([[84, 69, [0, 0.5, 1], 1], [85, 65, [1, 0.5, 0], 0]])
})

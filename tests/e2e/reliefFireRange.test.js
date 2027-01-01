import { test, expect } from '@playwright/test'

test('[E99034] downhill relief extends ground engagement range but not beyond the bonus', async({ page }) => {
  await page.goto('/?seed=55&size=64&players=2&tutorial=0')
  await page.waitForFunction(() => window.gameInstance?.gameLoop?.running && document.getElementById('loadingScreen')?.getAttribute('aria-busy') === 'false')
  const result = await page.evaluate(async() => {
    const { gameState: state } = await import('/src/gameState.js')
    const { TILE_SIZE } = await import('/src/config.js')
    const { createUnit } = await import('/src/units.js')
    const { getEffectiveFireRange } = await import('/src/game/unitCombat/fireRange.js')
    const { UnitRenderer } = await import('/src/rendering/unitRenderer.js')
    state.gamePaused = true
    const grid = state.mapGrid
    const HX = 14
    const HY = 14
    const LX = 22
    const LY = 14
    grid[HY][HX].landLevel = 3
    grid[LY][LX].landLevel = 0
    const shooter = createUnit({ owner: 'player1' }, 'tank', HX, HY)
    shooter.selected = true
    const enemy = createUnit({ owner: 'player2' }, 'tank', LX, LY)
    grid[HY][HX].landLevel = 0
    const flatBase = getEffectiveFireRange(shooter, enemy, grid)
    grid[HY][HX].landLevel = 3
    const boosted = getEffectiveFireRange(shooter, enemy, grid)
    const atEdge = createUnit({ owner: 'player2' }, 'tank', HX + 11, HY)
    const beyond = createUnit({ owner: 'player2' }, 'tank', HX + 14, HY)
    const dist = (a, b) => Math.hypot(b.x + TILE_SIZE / 2 - (a.x + TILE_SIZE / 2), b.y + TILE_SIZE / 2 - (a.y + TILE_SIZE / 2))
    const edgeDist = dist(shooter, atEdge)
    const beyondDist = dist(shooter, beyond)
    const renderer = new UnitRenderer()
    const ctx = document.createElement('canvas').getContext('2d')
    const base = getEffectiveFireRange(shooter)
    const outer = boosted
    ctx.canvas.width = Math.ceil(outer + TILE_SIZE + 3)
    shooter.target = enemy
    ctx.clearRect(0, 0, ctx.canvas.width, 4)
    renderer.renderElevationBonus(ctx, shooter, 0, 2)
    const sample = x => [...ctx.getImageData(x, 2, 1, 1).data]
    const ring = [base - 2, base + 2, outer - 2, outer + 1].map(sample)
    return {
      bonusTiles: (boosted - flatBase) / TILE_SIZE,
      flatBase,
      boosted,
      edgeDist,
      beyondDist,
      edgeInRange: edgeDist <= boosted,
      beyondInRange: beyondDist <= boosted,
      ring
    }
  })
  expect(result.bonusTiles).toBe(3)
  expect(result.edgeInRange).toBe(true)
  expect(result.beyondInRange).toBe(false)
  const yellow = [255, 255, 0, 51]
  const clear = [0, 0, 0, 0]
  expect(result.ring[0]).toEqual(clear)
  expect(result.ring[1]).toEqual(yellow)
  expect(result.ring[2]).toEqual(yellow)
  expect(result.ring[3]).toEqual(clear)
})

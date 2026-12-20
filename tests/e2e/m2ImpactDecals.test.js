import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

// TEST-8eeb7748fe7843b6b8ceaa0636f99db8
test('[E00206] M2 hits damage a tank without stamping the impact decal produced by a standard tank', async({ page }) => {
  await prepareRegressionScenario(page, 211)
  const results = await page.evaluate(async() => {
    const { handleTankFiring } = await import('/src/game/unitCombat/firingHandlers.js')
    const { updateBullets } = await import('/src/game/bulletSystem.js')
    const { getBaseFireRateForTankType } = await import('/src/game/unitCombat/combatConfig.js')
    const { TILE_SIZE } = await import('/src/config.js')
    const { isDecalBlockedTile } = await import('/src/game/tileDecals.js')
    const gs = window.gameState
    const r = window.__regression
    const results = []
    // Impacts are deliberately suppressed on blocked decoration surfaces even when a tile is land.
    const lanes = []
    for (let y = 20; y <= 38 && lanes.length < 2; y++) {
      if (lanes.length && y < lanes[0] + 3) continue
      if ([20, 21, 22, 23, 24].every(x => !isDecalBlockedTile(gs.mapGrid, x, y, 'impact'))) lanes.push(y)
    }
    if (lanes.length !== 2) throw new Error('Combat fixture requires two clear impact lanes')
    for (const [index, type] of ['lightTank', 'tank_v1'].entries()) {
      const y = lanes[index]
      const shooter = r.unit(type, r.human, 20, y)
      const target = r.unit('tank_v1', r.enemy, 24, y)
      shooter.direction = shooter.turretDirection = 0
      shooter.lastShotTime = 0
      const healthBefore = target.health
      for (let x = 20; x <= 24; x++) delete gs.mapGrid[y][x].decal
      const bullets = []
      gs.simulationTime += 10000
      const fired = handleTankFiring(shooter, target, bullets, gs.simulationTime,
        getBaseFireRateForTankType(type), target.x + 16, target.y + 16, 'bullet',
        window.gameInstance.units, gs.mapGrid)
      const impact = bullets[0]
      for (let frame = 0; frame < 60 && bullets.length; frame++) {
        updateBullets(bullets, window.gameInstance.units, gs.factories, gs, gs.mapGrid)
      }
      if (!impact) throw new Error(`${type} did not fire a projectile`)
      const impactX = Math.floor(impact.x / TILE_SIZE)
      const impactY = Math.floor(impact.y / TILE_SIZE)
      const decal = gs.mapGrid[impactY]?.[impactX]?.decal?.tag || null
      const blocked = isDecalBlockedTile(gs.mapGrid, impactX, impactY, 'impact')
      results.push({ type, fired, damage: healthBefore - target.health, decal, blocked, impactX, impactY, remaining: bullets.length })
    }
    return results
  })
  for (const result of results) {
    expect(result.fired).toBe(true)
    expect(result.damage).toBeGreaterThan(0)
    expect(result.remaining).toBe(0)
    expect(result.blocked, JSON.stringify(result)).toBe(false)
    expect(result.decal, JSON.stringify(result)).toBe(result.type === 'lightTank' ? null : 'impact')
  }
})

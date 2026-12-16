import { test, expect } from '@playwright/test'

test('[E00309] river option waits for Apply and regenerates the same seeded terrain after reload', async({ page }) => {
  await page.goto('/?seed=301&size=120&players=4&oreFields=8')
  const ready = async() => {
    await page.waitForFunction(() => window.gameState?.mapGrid?.length && window.gameInstance?.gameLoop)
    await expect(page.locator('#loadingScreen')).toHaveAttribute('aria-busy', 'false')
  }
  const water = () => page.evaluate(() => window.gameState.mapGrid.map(row => row.map(tile => tile.type === 'water' ? 1 : 0).join('')).join('/'))
  await ready()
  const toggle = page.locator('#mapRiverCheckbox')
  await expect(toggle).not.toBeChecked()
  const original = await water()
  await toggle.evaluate(input => input.click())
  const apply = page.locator('#mapSettingsApplyBtn')
  await expect(apply).toBeEnabled()
  expect(await water()).toBe(original)
  await apply.evaluate(button => button.click())
  await page.waitForFunction(() => window.gameState.mapRiver)
  await ready()
  await expect.poll(water).not.toBe(original)
  const river = await water()
  await page.reload()
  await ready()
  await expect(toggle).toBeChecked()
  expect(await water()).toBe(river)
})

test('[E00314] designated river bridge takes splash damage and both lanes revert to flowing water', async({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('rts-map-river', 'true')
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false }))
  })
  await page.goto('/?seed=301&size=120&players=4&oreFields=8')
  await page.waitForFunction(() => window.gameInstance?.gameLoop?.running && document.getElementById('loadingScreen')?.getAttribute('aria-busy') === 'false')
  const result = await page.evaluate(async() => {
    const { bridges, eachDeck, BRIDGE_HP } = await import('/src/game/bridgeRoads.js')
    const { triggerExplosion } = await import('/src/logic.js')
    const { TILE_SIZE } = await import('/src/config.js')
    const state = window.gameState
    const grid = state.mapGrid
    const [a, b] = bridges(grid)
    const lake = bridges(grid).filter(span => span.lake)
    const oneLakeCrossing = lake.length > 1 && lake.filter(span => !span.joinStart).length === 1 &&
      lake.filter(span => !span.joinEnd).length === 1
    const x = (a.x + (a.vertical ? 1 : a.length / 2)) * TILE_SIZE
    const y = (a.y + (a.vertical ? a.length / 2 : 1)) * TILE_SIZE
    state.scrollOffset.x = x - 400
    state.scrollOffset.y = y - 350
    const hit = visualOnly => triggerExplosion(x, y, BRIDGE_HP / 2, [], [], null, performance.now(),
      grid, TILE_SIZE, true, { soundEvent: false, visualOnly })
    const frames = async() => {
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame)
    }
    await frames()
    hit(true)
    const before = a.health
    hit(false)
    const middle = a.health
    await frames()
    const version = state.renderStats.gpuTerrain.webgpuStatus?.topologyRevision
    hit(false)
    await frames()
    const after = state.renderStats.gpuTerrain.webgpuStatus?.topologyRevision
    let restored = true
    eachDeck(a, (tx, ty) => {
      const tile = grid[ty][tx]
      if (tile.type !== 'water' || tile.bridge) restored = false
    })
    return { oneLakeCrossing, joinedRiver: a.joinEnd && b.joinStart, full: before === BRIDGE_HP, partial: middle === BRIDGE_HP / 2, restored,
      refreshed: version == null || version !== after, secondIntact: b.health === BRIDGE_HP }
  })
  expect(result).toEqual({ oneLakeCrossing: true, joinedRiver: true, full: true, partial: true, restored: true, refreshed: true, secondIntact: true })
})

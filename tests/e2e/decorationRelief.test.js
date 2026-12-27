import { test, expect } from '@playwright/test'

test('[E99820] map relief generation and a live editor stroke keep decoration off slopes', async({ page }) => {
  test.setTimeout(120000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=23&size=64&players=1&tutorial=0')
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 60000 })
  const generated = await page.evaluate(async() => {
    const { getTextureManager } = await import('/src/rendering.js')
    const { touchesReliefEdge } = await import('/src/game/landRelief.js')
    const grid = window.gameState.mapGrid
    const layout = getTextureManager().getDecorationLayout(grid)
    let decorations = 0, invalid = 0
    for (const cells of [layout.cells, layout.groundDetails || []]) for (let index = 0; index < cells.length; index++) {
      if (!cells[index]) continue
      decorations++
      if (touchesReliefEdge(grid, index % layout.width, Math.floor(index / layout.width))) invalid++
    }
    return { decorations, invalid, relief: grid.flat().filter(tile => tile.landLevel).length }
  })
  expect(generated.relief).toBeGreaterThan(0)
  expect(generated.decorations).toBeGreaterThan(0)
  expect(generated.invalid).toBe(0)

  if (await page.locator('#mapSettingsToggle').getAttribute('aria-expanded') !== 'true') await page.click('#mapSettingsToggle')
  await page.click('#mapEditRelief')
  await page.selectOption('#mapEditBrushSize', '1')
  const target = await page.evaluate(async() => {
    const { getTextureManager } = await import('/src/rendering.js')
    const { getValidDecorationCell } = await import('/src/rendering/decorationLayout.js')
    const { ordinary, touchesWater } = await import('/src/game/landRelief.js')
    const gs = window.gameState
    const grid = gs.mapGrid
    const layout = getTextureManager().getDecorationLayout(grid)
    gs.shadowOfWarEnabled = false
    const rect = document.getElementById('gameCanvas').getBoundingClientRect()
    for (let y = 4; y < grid.length - 4; y++) for (let x = 4; x < grid[y].length - 4; x++) {
      const px = rect.left + x * 32 + 16 - gs.scrollOffset.x
      const py = rect.top + y * 32 + 16 - gs.scrollOffset.y
      if (px < rect.left + 50 || py < rect.top + 50 || px > rect.right - 50 || py > rect.bottom - 50 ||
        document.elementFromPoint(px, py)?.id !== 'gameCanvas') continue
      const cell = getValidDecorationCell(layout, grid, x, y)
      if (!cell || cell.group.tagSet.has('city') || cell.group.tagSet.has('shore')) continue
      if (grid[y][x].landLevel || !ordinary(grid[y][x]) || touchesWater(grid, x, y) || grid[y][x].building || grid[y][x].buildOnlyOccupied) continue
      if ([...(gs.buildings || []), ...(gs.factories || []), ...(gs.blueprints || [])].some(b => Math.abs(b.x - x) < 7 && Math.abs(b.y - y) < 7)) continue
      return { x, y, px, py }
    }
    return null
  })
  expect(target).toBeTruthy()
  const inspect = () => page.evaluate(async({ x, y }) => {
    const { getTextureManager, getMapRenderer } = await import('/src/rendering.js')
    const { getValidDecorationCell } = await import('/src/rendering/decorationLayout.js')
    const grid = window.gameState.mapGrid
    const renderer = getMapRenderer()
    const layout = getTextureManager().getDecorationLayout(grid)
    const chunk = renderer.chunkCache.get(renderer.getChunkKey(Math.floor(x / renderer.chunkSize), Math.floor(y / renderer.chunkSize)))
    if (!chunk?.decorativeCanvas) return null
    const raster = chunk.decorativeCanvas.getContext('2d').getImageData(
      (x - chunk.startX) * 32 + chunk.padding, (y - chunk.startY) * 32 + chunk.padding, 32, 32
    ).data
    let opaque = 0
    for (let i = 3; i < raster.length; i += 4) if (raster[i]) opaque++
    return { level: grid[y][x].landLevel || 0, decorated: Boolean(getValidDecorationCell(layout, grid, x, y)),
      revision: chunk.revisionSnapshot.layout, published: chunk.decorativeLayoutRevision, opaque }
  }, target)
  await expect.poll(async() => (await inspect())?.opaque, { timeout: 30000 }).toBeGreaterThan(0)
  const before = await inspect()
  expect(before.decorated).toBe(true)
  expect(before.published).toBe(before.revision)
  await page.mouse.click(target.px, target.py)
  await expect.poll(async() => (await inspect())?.level).toBe(1)
  await expect.poll(async() => (await inspect())?.decorated).toBe(false)
  await expect.poll(async() => {
    const current = await inspect()
    return current && current.revision > before.revision && current.published === current.revision && current.opaque === 0
  }, { timeout: 30000 }).toBe(true)
  await page.click('#mapEditUndoRelief')
  await expect.poll(async() => {
    const current = await inspect()
    return current && current.level === 0 && current.decorated && current.opaque === before.opaque && current.published === current.revision
  }, { timeout: 30000 }).toBe(true)

  // A restored edited map must not regenerate a decorative fragment on the
  // new depression seam.
  await page.keyboard.down('Shift')
  await page.mouse.click(target.px, target.py)
  await page.keyboard.up('Shift')
  await expect.poll(() => page.evaluate(({ x, y }) => window.gameState.mapGrid[y][x].landLevel, target)).toBe(-1)
  await page.click('#mapEditModeBtn')
  if (await page.locator('#saveLoadToggle').getAttribute('aria-expanded') !== 'true') await page.click('#saveLoadToggle')
  await page.fill('#saveLabelInput', 'Relief decor round trip')
  await page.click('#saveGameBtn')
  const saved = page.locator('.save-game-label-button').filter({ hasText: 'Relief decor round trip' })
  await expect(saved).toBeVisible()
  if (await page.locator('#mapSettingsToggle').getAttribute('aria-expanded') !== 'true') await page.click('#mapSettingsToggle')
  await page.click('#mapEditRelief')
  await page.mouse.click(target.px, target.py)
  await expect.poll(() => page.evaluate(({ x, y }) => window.gameState.mapGrid[y][x].landLevel || 0, target)).toBe(0)
  await page.click('#mapEditModeBtn')
  if (await page.locator('#saveLoadToggle').getAttribute('aria-expanded') !== 'true') await page.click('#saveLoadToggle')
  await saved.click()
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 60000 })
  await expect.poll(() => page.evaluate(async({ x, y }) => {
    const { getTextureManager } = await import('/src/rendering.js')
    const { touchesReliefEdge } = await import('/src/game/landRelief.js')
    const grid = window.gameState.mapGrid
    const layout = getTextureManager().getDecorationLayout(grid)
    if (!layout) return null
    let invalid = 0
    for (const cells of [layout.cells, layout.groundDetails || []]) for (let index = 0; index < cells.length; index++) {
      if (cells[index] && touchesReliefEdge(grid, index % layout.width, Math.floor(index / layout.width))) invalid++
    }
    return { level: grid[y][x].landLevel, invalid }
  }, target), { timeout: 30000 }).toEqual({ level: -1, invalid: 0 })
})

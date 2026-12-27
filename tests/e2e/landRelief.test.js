import { test, expect } from '@playwright/test'

async function expand(page, id) {
  const button = page.locator('#' + id)
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click()
}

test('[E99031] apply terrain settings, paint and restore a depression from the sidebar', async({ page }) => {
  test.setTimeout(120000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=23&size=64&players=1&tutorial=0')
  const ready = () => expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 60000 })
  await ready()
  await expand(page, 'mapSettingsToggle')
  await expect(page.locator('#mapLandFlattening')).toHaveValue('70')
  await expect(page.locator('#singleTreeCount')).toHaveValue('400')
  await expect(page.locator('#woodsCount')).toHaveValue('50')
  expect(await page.evaluate(() => window.gameState.mapGrid.flat().some(t => t.landLevel))).toBe(true)
  await page.locator('#mapLandFlattening').press('End')
  await page.fill('#mapLandMaxLevel', '10')
  await page.fill('#mapLandDeepLevel', '4')
  await page.click('#mapSettingsApplyBtn')
  await expect(page.locator('#mapSettingsApplyBtn')).toBeDisabled()
  await ready()
  const levels = () => page.evaluate(() => window.gameState.mapGrid.flat().filter(t => t.landLevel).map(t => t.landLevel))
  await expect.poll(levels).toEqual([])
  await expand(page, 'mapSettingsToggle')
  await page.click('#mapEditRelief')
  expect(await page.evaluate(() => window.gameState.mapEditMode)).toBe(true)
  await page.selectOption('#mapEditBrushSize', '2')
  const point = await page.evaluate(() => {
    const { mapGrid: grid, scrollOffset: scroll, buildings } = window.gameState
    const rect = document.getElementById('gameCanvas').getBoundingClientRect()
    for (let y = 2; y < grid.length - 2; y++) for (let x = 2; x < grid[y].length - 2; x++) {
      const px = rect.left + x * 32 + 16 - scroll.x
      const py = rect.top + y * 32 + 16 - scroll.y
      if (px < rect.left + 120 || py < rect.top + 120 || px > rect.right - 120 || py > rect.bottom - 120 ||
        document.elementFromPoint(px,py)?.id !== 'gameCanvas') continue
      if (buildings.some(b => Math.abs(b.x - x) < 6 && Math.abs(b.y - y) < 6)) continue
      if (grid.slice(y - 2,y + 2).every(row => row.slice(x - 2,x + 2).every(t =>
        t.type === 'land' && !t.building && !t.cliffLevel && !t.cliffApproach && !t.cityBuilding))) return { x:px, y:py }
    }
  })
  expect(point).toBeTruthy()
  const paint = modifiers => page.locator('#gameCanvas').click({
    position, modifiers
  })
  const rect = await page.locator('#gameCanvas').boundingBox()
  const position = { x: point.x - rect.x, y: point.y - rect.y }
  // Compare only the interior, away from the editor outline.
  const patch = () => page.screenshot({ clip:{ x:point.x - 12,y:point.y - 12,width:24,height:24 } })
  await page.mouse.move(point.x,point.y)
  const flat = await patch()
  await paint([])
  expect(await levels()).toEqual([1,1,1,1])
  await expect.poll(async() => (await patch()).equals(flat)).toBe(false)
  await page.click('#mapEditUndoRelief')
  await page.mouse.move(point.x,point.y)
  await expect.poll(async() => (await patch()).equals(flat)).toBe(true)
  expect(await levels()).toEqual([])
  await paint([])
  await paint(['Shift'])
  await paint(['Shift'])
  expect(await levels()).toEqual([-1,-1,-1,-1])
  await page.click('#mapEditModeBtn')
  await expand(page,'saveLoadToggle')
  await page.fill('#saveLabelInput','Terrain round trip')
  await page.click('#saveGameBtn')
  const saved = page.locator('.save-game-label-button').filter({ hasText:'Terrain round trip' })
  await expect(saved).toBeVisible()
  await expand(page,'mapSettingsToggle')
  await page.click('#mapEditRelief')
  await paint([])
  expect(await levels()).toHaveLength(3)
  await page.click('#mapEditModeBtn')
  await page.fill('#mapLandDeepLevel','2')
  await page.click('#mapSettingsApplyBtn')
  await ready()
  await expect.poll(() => page.evaluate(() => window.gameState.mapLandDeepLevel)).toBe(2)
  await expect.poll(levels).toEqual([])
  await expand(page,'saveLoadToggle')
  await saved.click()
  await expect.poll(levels,{ timeout:30000 }).toEqual([-1,-1,-1,-1])
  await ready()
  expect(await page.evaluate(() => {
    const s = window.gameState
    return [s.mapLandFlattening,s.mapLandMaxLevel,s.mapLandDeepLevel]
  })).toEqual([100,10,4])
  expect(errors).toEqual([])
})

test('[E99032] keeps explicit flattening and independent height limits on a fresh browser load', async({ page }) => {
  test.setTimeout(120000)
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=23&size=64&players=1&tutorial=0')
  const ready = () => expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 60000 })
  await ready()
  await expand(page,'mapSettingsToggle')
  await page.locator('#mapLandFlattening').press('Home')
  await page.fill('#mapLandMaxLevel','0')
  await page.fill('#mapLandDeepLevel','10')
  await page.click('#mapSettingsApplyBtn')
  await expect(page.locator('#mapSettingsApplyBtn')).toBeDisabled()
  await ready()
  await page.reload()
  await ready()
  await expand(page,'mapSettingsToggle')
  await expect(page.locator('#mapLandFlattening')).toHaveValue('0')
  await expect(page.locator('#landFlatValue')).toHaveText('0%')
  await expect(page.locator('#mapLandMaxLevel')).toHaveValue('0')
  await expect(page.locator('#mapLandDeepLevel')).toHaveValue('10')
  const levels = await page.evaluate(() => window.gameState.mapGrid.flat().filter(t => t.landLevel).map(t => t.landLevel))
  expect(levels.length).toBeGreaterThan(0)
  expect(levels.every(z => z < 0 && z >= -10)).toBe(true)
})

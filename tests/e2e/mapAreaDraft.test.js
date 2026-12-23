import { expect, test } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

test('[E09865] exposes the rectangular map draft and previews the selected empty tiles without dispatch', async({ page }) => {
  await loadSharedScenario(page, 'E09591', 'flare-scenario-marker')
  await page.evaluate(() => {
    const gs = window.gameState
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    const unit = gs.units.find(u => u.id === 'flare-scenario-marker')
    unit.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, unit)
  })
  const point = (x, y) => page.evaluate(({ x, y }) => {
    const rect = document.getElementById('gameCanvas').getBoundingClientRect()
    return { x: rect.left + x * 32 + 16 - window.gameState.scrollOffset.x, y: rect.top + y * 32 + 16 - window.gameState.scrollOffset.y }
  }, { x, y })
  const origin = await point(25, 22)
  await page.mouse.move(origin.x, origin.y)
  await page.mouse.down()
  const item = page.locator('[data-map-action-menu="true"] [data-id="flameCarpetArea"]')
  await expect(item).toBeVisible()
  await page.waitForTimeout(300)
  const box = await item.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.up()
  await expect(page.locator('#gameCanvas')).toHaveAttribute('data-map-order-draft', 'flameCarpetArea')
  const start = await point(25, 20), end = await point(27, 21)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 6 })
  const preview = await page.evaluate(async() => {
    const { getMapOrderPreview } = await import('/src/ui/mapActions/mapOrderDraft.js')
    const draft = getMapOrderPreview()
    return { bounds: draft.areaBounds, count: draft.points.length }
  })
  expect(preview.bounds).toEqual({ left: 25, right: 27, top: 20, bottom: 21, tooLarge: false })
  expect(preview.count).toBeGreaterThan(0)
  expect(preview.count).toBeLessThanOrEqual(6)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.locator('#gameCanvas')).not.toHaveAttribute('data-map-order-draft')
})

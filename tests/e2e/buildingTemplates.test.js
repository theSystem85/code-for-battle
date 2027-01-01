import { test, expect } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E71470] save, reload, preview and queue ordinary buildings through Templates', async({ page }) => {
  test.setTimeout(180000)
  await loadSharedScenario(page, 'E71470', 'qa-static-route-harvester')
  const open = page.locator('#buildingTemplates')
  const dialog = page.locator('.template-dialog')
  await open.click()
  await dialog.getByLabel('Template name').fill('Grid')
  await dialog.getByText('Save', { exact: true }).click()
  await dialog.getByLabel('Template name').fill('Two plants')
  await dialog.getByText('Save', { exact: true }).click()
  await page.keyboard.press('Escape')
  if (await page.evaluate(() => window.gameState.buildingPlacementMode)) await page.keyboard.press('Escape')
  const tile = (x, y) => page.evaluate(({ x, y }) => {
    const rect = document.getElementById('gameCanvas').getBoundingClientRect()
    const offset = window.gameState.scrollOffset
    return { x: rect.left + x * 32 + 16 - offset.x, y: rect.top + y * 32 + 16 - offset.y }
  }, { x, y })
  const plans = () => page.evaluate(() => window.gameState.blueprints.map(({ type, x, y }) => [type, x, y]))
  const clickTile = async(x, y) => {
    const p = await tile(x, y)
    await page.mouse.click(p.x, p.y)
  }
  await page.evaluate(() => {
    window.gameState.speedMultiplier = 0.25
    window.gameState.scrollOffset.x = 0
    window.gameState.scrollOffset.y = 84 * 32 - 260
    window.gameInstance.gameLoop.requestRender()
  })
  const before = await page.evaluate(() => window.gameState.money)
  await open.click()
  await expect(dialog.getByLabel('Template name')).toHaveValue('Two plants')
  await dialog.getByText('Preview').click()
  const queue = dialog.getByText('Queue all')
  await expect(dialog.locator('.footprints span')).toHaveCount(2)
  await clickTile(9, 89)
  await expect(dialog.locator('.invalid').first()).toBeVisible()
  await expect(queue).toBeDisabled()
  await page.keyboard.press('Escape')
  expect(await plans()).toEqual([])
  expect(await page.evaluate(() => window.gameState.money)).toBe(before)
  await open.click()
  await dialog.getByText('Preview').click()
  await clickTile(6, 84)
  await page.keyboard.press('ArrowRight')
  await expect(dialog.locator('output')).toContainText('Ready')
  expect(await plans()).toEqual([])
  await queue.click()
  await expect.poll(plans).toEqual([['powerPlant', 7, 84], ['powerPlant', 11, 84]])
  expect(await page.evaluate(async() => {
    const { productionQueue } = await import('/src/productionQueue.js')
    return productionQueue.buildingItems.map(item => item.blueprint.x)
  })).toEqual([7, 11])
  await page.locator('#sellBtn').click()
  await clickTile(11, 84)
  await expect.poll(plans).toEqual([['powerPlant', 7, 84]])
  await page.reload()
  await waitForLoadingScreenHidden(page)
  await open.click()
  await expect(dialog.getByLabel('Template name')).toHaveValue('Two plants')
  page.once('dialog', d => d.accept())
  await dialog.getByText('Delete').click()
  await expect(dialog.getByLabel('Template name')).toHaveValue('')
})

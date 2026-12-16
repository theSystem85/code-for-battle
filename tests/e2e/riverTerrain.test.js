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

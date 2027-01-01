import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

async function startGame(page, query = '') {
  await page.addInitScript(() => {
    localStorage.setItem('cfb-story-intro-v1', 'seen')
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
  })
  await page.goto('/?seed=23&size=64&players=2&tutorial=0' + query)
  await waitForLoadingScreenHidden(page)
  await page.waitForFunction(() => window.gameState?.gameStarted)
}

async function sulfurTileCount(page) {
  return page.evaluate(() => window.gameState.mapGrid.flat().filter(tile => tile.sulfur).length)
}

async function openMapSettings(page) {
  const content = page.locator('#mapSettingsContent')
  if (!(await content.isVisible())) {
    await page.locator('#mapSettingsToggle').click()
  }
  await expect(page.locator('#mapSulfurSeedCount')).toBeVisible()
}

test('[E12001] map settings expose sulfur crystal seeds and deposit quantity and honor zero', async({ page }) => {
  await startGame(page)
  expect(await sulfurTileCount(page)).toBeGreaterThan(0)

  await openMapSettings(page)
  const seeds = page.locator('#mapSulfurSeedCount')
  const quantity = page.locator('#mapSulfurDepositQuantity')
  await expect(page.locator('label[for="mapSulfurSeedCount"]')).toHaveText('Sulfur Crystal Seeds')
  await expect(page.locator('label[for="mapSulfurDepositQuantity"]')).toHaveText('Sulfur Deposit Quantity')
  await expect(seeds).not.toHaveAttribute('title', /./)
  await expect(quantity).not.toHaveAttribute('title', /./)
  await expect(seeds).toHaveValue('')

  await seeds.fill('0')
  const apply = page.locator('#mapSettingsApplyBtn')
  await expect(apply).toBeEnabled()
  await apply.click()
  await expect.poll(() => sulfurTileCount(page)).toBe(0)
  expect(await page.evaluate(() => window.gameState.mapSulfurSeedCount)).toBe(0)

  await seeds.fill('10')
  await quantity.fill('6000')
  await expect(apply).toBeEnabled()
  await apply.click()
  await expect.poll(() => sulfurTileCount(page)).toBeGreaterThan(0)
  const units = await page.evaluate(() => window.gameState.mapGrid.flat().filter(tile => tile.sulfur).reduce((sum, tile) => sum + tile.sulfurDensity, 0))
  expect(units * 40).toBe(6000)
})

test('[E12002] sulfur URL settings generate the requested sulfur fields', async({ page }) => {
  await startGame(page, '&sulfurSeeds=0')
  expect(await sulfurTileCount(page)).toBe(0)
  await startGame(page, '&sulfurSeeds=8&sulfurQuantity=4000')
  expect(await sulfurTileCount(page)).toBeGreaterThan(0)
  const state = await page.evaluate(() => ({
    seeds: window.gameState.mapSulfurSeedCount,
    quantity: window.gameState.mapSulfurDepositQuantity,
    units: window.gameState.mapGrid.flat().filter(tile => tile.sulfur).reduce((sum, tile) => sum + tile.sulfurDensity, 0)
  }))
  expect(state.seeds).toBe(8)
  expect(state.quantity).toBe(4000)
  expect(state.units * 40).toBe(4000)
})

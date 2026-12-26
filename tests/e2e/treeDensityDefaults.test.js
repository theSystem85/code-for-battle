import { test, expect } from '@playwright/test'

test('[E15190] shows denser new map defaults while retaining custom tree counts', async({ page }) => {
  await page.goto('/?seed=212&size=64&players=2')
  await expect(page.locator('#singleTreeCount')).toHaveValue('400')
  await expect(page.locator('#woodsCount')).toHaveValue('50')
  await expect(page.locator('#decorativeTileCount')).toHaveValue('472')
  await page.evaluate(() => {
    localStorage.setItem('rts-singleTreeCount', '25')
    localStorage.setItem('rts-woodsCount', '7')
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => [window.gameState?.singleTreeCount, window.gameState?.woodsCount])).toEqual([25, 7])
  await expect(page.locator('#singleTreeCount')).toHaveValue('25')
  await expect(page.locator('#woodsCount')).toHaveValue('7')
})

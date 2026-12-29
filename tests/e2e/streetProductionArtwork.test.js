import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E98404] street production button loads the selected road artwork', async({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=11')
  await waitForLoadingScreenHidden(page)
  const skip = page.getByRole('button', { name: 'Skip tutorial', exact: true })
  if (await skip.isVisible()) await skip.click()
  const button = page.locator('[data-building-type="street"]')
  await expect(button).toBeVisible()
  await button.scrollIntoViewIfNeeded()
  const image = button.locator('img')
  await expect.poll(() => image.evaluate(img => ({
    loaded: img.complete && img.naturalWidth === 256 && img.naturalHeight === 256,
    path: new URL(img.currentSrc).pathname
  }))).toEqual({ loaded: true, path: '/images/sidebar/street.webp' })
})

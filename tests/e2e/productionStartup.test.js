import { test, expect } from '@playwright/test'

// Run through the bundled Dev configuration via npm run test:e2e:startup-build.
test('[E15221] loads the battlefield without a module initialization error', async({ page }) => {
  const startupErrors = []
  page.on('pageerror', error => startupErrors.push(error.message))
  page.on('console', message => {
    if (message.text().includes('Game startup failed')) startupErrors.push(message.text())
  })
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=23&size=64&players=1&tutorial=0')
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 90000 })
  await expect.poll(() => page.evaluate(() => Boolean(window.gameState?.gameStarted))).toBe(true)
  await expect(page.locator('#gameCanvas')).toBeVisible()
  expect(startupErrors).toEqual([])
})

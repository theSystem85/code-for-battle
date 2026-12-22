import { test, expect } from '@playwright/test'

test('[E09300] blocked ordinary Power Plant placement exposes neutral UI feedback', async({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return url.origin === baseURL && !url.pathname.startsWith('/api/') ? route.continue() : route.abort()
  })
  await page.addInitScript(() => {
    localStorage.setItem('cfb-story-intro-v1', 'seen')
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=11&size=100&players=2', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.gameState?.gameStarted && document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'))
  const plant = page.locator('.production-button[data-building-type="powerPlant"]')
  await plant.click()
  await page.waitForFunction(() => window.gameState.buildingPlacementMode === true && window.gameState.currentBuildingType === 'powerPlant')
  // Clicking the already occupied own yard is a deterministic UI error case,
  // not a search for a suitable location or a request to inspect another party.
  const point = await page.evaluate(() => {
    const s = window.gameState
    const yard = s.buildings.find(b => b.type === 'constructionYard' && b.owner === s.humanPlayer)
    const canvas = document.getElementById('gameCanvas').getBoundingClientRect()
    return { x: canvas.left + (yard.x + 0.5) * 32 - s.scrollOffset.x, y: canvas.top + (yard.y + 0.5) * 32 - s.scrollOffset.y }
  })
  await page.mouse.click(point.x, point.y)
  await expect(page.getByText('Power Plant placement blocked.', { exact: true }).first()).toBeVisible()
  expect(await page.evaluate(() => window.gameState.buildingPlacementMode)).toBe(true)
  await expect(plant.locator('.ready-counter')).toHaveText('1')
})

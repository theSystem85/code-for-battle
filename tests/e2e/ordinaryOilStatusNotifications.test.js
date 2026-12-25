import { expect, test } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

test('[E10013] own ordinary maintenance status appears once and links to the live service vehicle', async({ page }) => {
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.route('**/api/presence', route => route.fulfill({ json: { playing: 0, onlineMultiplayer: 0 } }))
  await loadSharedScenario(page, 'E08952', 'rescue-fixture')
  await page.evaluate(() => {
    const state = window.gameState
    state.gamePaused = true
    const unit = state.units.find(u => u.id === 'first-fixture')
    if (unit.type !== 'ambulance' || unit.owner !== state.humanPlayer) throw new Error('Expected own ordinary fixture ambulance')
    unit.oilLeakActive = false
  })
  // Let the independent UI observer establish its baseline on the ordinary fixture.
  await page.waitForTimeout(1000)
  await page.locator('#notificationHistoryBadge').click()
  const row = page.locator('#notificationHistoryPanel').getByRole('button', { name: /Ambulance: I’m leaking oil!/ })
  await expect(row).toHaveCount(0)
  await page.evaluate(() => { window.gameState.units.find(u => u.id === 'first-fixture').oilLeakActive = true })
  await expect(row).toHaveCount(1)
  await page.waitForTimeout(1650)
  await expect(row).toHaveCount(1)
  await page.evaluate(() => {
    const state = window.gameState
    state.smoothScroll.targetX = -999
    state.smoothScroll.targetY = -999
  })
  await row.click()
  await expect.poll(() => page.evaluate(() => {
    const state = window.gameState
    return Number.isFinite(state.smoothScroll.targetX) && state.smoothScroll.targetX >= 0 && state.smoothScroll.targetY >= 0
  })).toBe(true)
  await page.evaluate(() => { window.gameState.units.find(u => u.id === 'first-fixture').oilLeakActive = false })
  await page.waitForTimeout(1000)
  await page.evaluate(() => { window.gameState.units.find(u => u.id === 'first-fixture').oilLeakActive = true })
  await expect(row).toHaveCount(2)
})

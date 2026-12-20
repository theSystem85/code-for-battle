import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

// TEST-96bc68f6a79145f29e63d28e249bb15a
test('[E00080] expired attack notification history focuses the original unit with mouse or keyboard', { tag: ['@flaky'] }, async({ page }) => {
  await prepareRegressionScenario(page, 41, 64)
  await page.evaluate(async() => {
    const gameState = window.gameState
    const { handleAttackNotification, resetAttackNotifications } = await import('/src/game/attackNotifications.js')
    gameState.smoothScroll = null
    const unit = window.__regression.unit('harvester', gameState.humanPlayer, 24, 24)
    window.historyFocusUnit = unit
    resetAttackNotifications()
    handleAttackNotification(unit, { owner: 'enemy' }, 70000)
  })
  await page.locator('.notification__inline-link').click()
  const originalFocus = await page.evaluate(() => {
    const gameState = window.gameState
    const selectedUnits = window.selectedUnitsRef
    return { ids: selectedUnits.map(unit => unit.id), scroll: { ...gameState.scrollOffset } }
  })
  expect(originalFocus.ids).toEqual([await page.evaluate(() => window.historyFocusUnit.id)])
  await expect(page.locator('.notification')).toHaveCount(0, { timeout: 7000 })
  await page.evaluate(async() => {
    const { showNotification } = await import('/src/ui/notifications.js')
    showNotification('Plain history message')
  })
  await page.getByRole('button', { name: 'Notification history', exact: true }).click()
  const row = page.locator('.notif-history__item').filter({ hasText: 'Harvester is under attack!' })
  await expect(row).toHaveAttribute('type', 'button')
  await expect(page.locator('.notif-history__item').filter({ hasText: 'Plain history message' })).not.toHaveAttribute('type', 'button')
  for (const activation of ['click', 'Enter', 'Space']) {
    await page.evaluate(() => {
      const gameState = window.gameState
      const selectedUnits = window.selectedUnitsRef
      selectedUnits.length = 0
      window.historyFocusUnit.selected = false
      gameState.scrollOffset.x = 0
      gameState.scrollOffset.y = 0
    })
    if (activation === 'click') await row.locator('.notif-history__time').click()
    else { await row.focus(); await row.press(activation) }
    expect(await page.evaluate(() => {
      const gameState = window.gameState
      const selectedUnits = window.selectedUnitsRef
      return { ids: selectedUnits.map(unit => unit.id), scroll: { ...gameState.scrollOffset } }
    })).toEqual(originalFocus)
  }
})

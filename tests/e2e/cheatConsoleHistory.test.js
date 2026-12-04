import { test, expect } from '@playwright/test'

test.describe('Cheat console history navigation', () => {
  test.beforeEach(async({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('tutorial-progress', JSON.stringify({ completed: true, stepIndex: 0 }))
      localStorage.removeItem('rts-cheat-console-history')
      localStorage.setItem('rts-config-overrides', JSON.stringify({ cheatConsoleHistoryLimit: 3 }))
    })
  })

  test('[E00019] ArrowUp/ArrowDown restore recent commands and persist capped history', async({ page }) => {
    await page.goto('/?seed=11')

    await page.waitForFunction(() => {
      const gs = window.gameState
      return Boolean(gs?.gameStarted && !gs?.gamePaused && window.cheatSystem)
    }, { timeout: 30000 })

    await page.evaluate(async() => {
      const config = await import('/src/config.js')
      await config.ensureConfigOverridesLoaded()
      if (config.CHEAT_CONSOLE_HISTORY_LIMIT !== 3) config.setCheatConsoleHistoryLimit(3)
    })

    await page.keyboard.press('c')
    await page.waitForSelector('#cheat-input', { state: 'visible', timeout: 10000 })

    const input = page.locator('#cheat-input')
    await input.fill('status')
    await page.keyboard.press('Enter')
    await input.fill('give 999')
    await page.keyboard.press('Enter')
    await input.fill('godmode on')
    await page.keyboard.press('Enter')
    await input.fill('money 1')
    await page.keyboard.press('Enter')

    await input.fill('draft value')
    await page.keyboard.press('ArrowUp')
    await expect(input).toHaveValue('money 1')
    await page.keyboard.press('ArrowUp')
    await expect(input).toHaveValue('godmode on')
    await page.keyboard.press('ArrowUp')
    await expect(input).toHaveValue('give 999')

    await page.keyboard.press('ArrowDown')
    await expect(input).toHaveValue('godmode on')
    await page.keyboard.press('ArrowDown')
    await expect(input).toHaveValue('money 1')
    await page.keyboard.press('ArrowDown')
    await expect(input).toHaveValue('draft value')

    const storedHistory = await page.evaluate(async() => {
      const { flushGameStorageWrites, getStoredItem } = await import('/src/storage/indexedDbStorage.js')
      await flushGameStorageWrites()
      return JSON.parse(getStoredItem('rts-cheat-console-history') || '[]')
    })
    expect(storedHistory).toEqual(['give 999', 'godmode on', 'money 1'])
  })

  test('[E00294] displays cheat feedback above the open console and unlocks perks for the current party', { tag: ['@smoke'] }, async({ page }) => {
    await page.goto('/?seed=11')
    await page.waitForFunction(() => window.gameState?.gameStarted && window.cheatSystem)
    await page.keyboard.press('c')
    const input = page.locator('#cheat-input')
    const modal = page.locator('#cheat-dialog-overlay')
    const banner = page.locator('.notification')
    await expect(modal.getByText('perks unlock', { exact: true })).toBeVisible()
    await input.fill('perks unlock')
    await input.press('Enter')
    await expect(banner).toHaveText('All perks unlocked')
    await expect(modal).toBeVisible()
    const layer = locator => locator.evaluate(element => Number(window.getComputedStyle(element).zIndex))
    expect(await layer(banner)).toBeGreaterThan(await layer(modal))

    await input.fill('not-a-valid-cheat')
    await input.press('Enter')
    await expect(banner).toContainText('Unknown cheat code')
  })

  test('[E00304] inserts a cheat template and fills a placeholder from the picker', { tag: ['@smoke'] }, async({ page }) => {
    await page.goto('/?seed=11')
    await page.waitForFunction(() => window.gameState?.gameStarted && window.cheatSystem, null, { timeout: 30000 })
    await page.keyboard.press('c')
    await page.waitForSelector('#cheat-input', { state: 'visible' })

    const template = page.getByRole('button', { name: '[type] [amount] [party]', exact: true })
    await template.focus()
    await page.keyboard.press('Enter')

    const input = page.locator('#cheat-input')
    await expect(input).toHaveValue('[type] [amount] [party]')
    await expect(input).toBeFocused()
    await page.locator('.loading-screen.loading-screen--hidden').waitFor({ state: 'attached' })

    const token = page.locator('.cheat-token', { hasText: '[type]' })
    const box = await token.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const picker = page.locator('.cheat-picker')
    await expect(picker).toBeVisible()
    await picker.getByLabel('Filter values').fill('apa')
    await picker.getByRole('option', { name: 'apache', exact: true }).click()

    await expect(input).toHaveValue('apache [amount] [party]')
    await expect(picker).toBeHidden()
    await expect(page.locator('#cheat-dialog-overlay')).toBeVisible()
    await expect(page.locator('.notification', { hasText: 'Spawned' })).toHaveCount(0)
  })

  test('[E00275] the single sidebar star badge sits left of Online and reflects signed account cheats', { tag: ['@smoke'] }, async({ page }) => {
    await page.goto('/?seed=11')
    await page.waitForFunction(() => window.gameState?.gameStarted && !window.gameState.gamePaused && window.cheatSystem)

    const badge = page.locator('#sidebarStatusRow > .perk-star-control > #perkStarChip')
    const online = page.locator('#offlineModeButton')
    await expect(badge).toHaveText('★ 0')
    await expect(page.locator('.perk-star-chip')).toHaveCount(1)
    const badgeBounds = await badge.boundingBox()
    const onlineBounds = await online.boundingBox()
    const minimapBounds = await page.locator('#minimap').boundingBox()
    expect(badgeBounds.x + badgeBounds.width).toBeLessThanOrEqual(onlineBounds.x)
    expect(badgeBounds.y).toBeGreaterThanOrEqual(minimapBounds.y + minimapBounds.height)

    await page.keyboard.press('c')
    const input = page.locator('#cheat-input')
    await input.fill('stars 3')
    await input.press('Enter')
    await expect(badge).toHaveText('★ 3')
    await input.fill('stars -3')
    await input.press('Enter')
    await expect(badge).toHaveText('★ 0')
  })
})

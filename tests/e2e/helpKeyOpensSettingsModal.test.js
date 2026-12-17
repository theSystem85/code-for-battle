import { test, expect } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test.describe('Help shortcut routing', () => {
  test.beforeEach(async({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('tutorial-progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    })
    await page.goto('/?seed=31&size=32&players=2&oreFields=8')
    await page.waitForSelector('#gameCanvas', { state: 'visible' })
    await page.waitForSelector('#sidebar', { state: 'visible' })
    await page.waitForFunction(() => Boolean(window.gameState))
    await waitForLoadingScreenHidden(page)
  })

  test('[E00051] pressing i opens settings modal on keybindings tab and never shows legacy help overlay', { tag: ['@smoke'] }, async({ page }) => {
    await page.keyboard.press('i')

    const settingsModal = page.locator('#configSettingsModal')
    await expect(settingsModal).toHaveClass(/config-modal--open/)
    await expect(settingsModal).toHaveAttribute('aria-hidden', 'false')
    await expect(page.locator('[data-config-tab="keybindings"]')).toHaveClass(/config-modal__tab--active/)
    await expect(page.locator('#helpOverlay')).toHaveCount(0)
    await expect(page.getByText('Gyro control — double tap right stick to toggle', { exact: true })).toBeVisible()
  })

  test('[E00052] clicking sidebar info button opens settings modal on keybindings tab', { tag: ['@smoke'] }, async({ page }) => {
    await page.click('#helpBtn')

    const settingsModal = page.locator('#configSettingsModal')
    await expect(settingsModal).toHaveClass(/config-modal--open/)
    await expect(page.locator('[data-config-tab="keybindings"]')).toHaveClass(/config-modal__tab--active/)
    await expect(page.locator('#helpOverlay')).toHaveCount(0)
    await expect(page.getByText('Gyro control — double tap right stick to toggle', { exact: true })).toBeVisible()
  })

  test('[E00315] bridge pillar waves default on and remember the graphics preference', async({ page }) => {
    const waves = page.getByLabel('Bridge Pillar Waves')
    for (const enabled of [true, false]) {
      await page.keyboard.press('i')
      await page.locator('[data-config-tab="graphics"]').click()
      await expect(waves).toBeChecked({ checked: enabled })
      await waves.setChecked(!enabled)
      await expect(waves).toBeChecked({ checked: !enabled })
      if (enabled) {
        await page.reload()
        await waitForLoadingScreenHidden(page)
      }
    }
  })

  test('[E00291] saves ship shadow controls independently of the ground shadow controls', async({ page }) => {
    const openGraphics = async() => {
      await page.keyboard.press('i')
      await page.locator('[data-config-tab="graphics"]').click()
    }
    await openGraphics()
    const groundOpacity = page.locator('#settingsUnitShadowOpacityRange')
    const initialGroundOpacity = await groundOpacity.inputValue()
    const shipToggle = page.getByLabel('Show ship shadows')
    const xOffset = page.locator('#settingsNavalShadowOffsetXRange')
    const yOffset = page.locator('#settingsNavalShadowOffsetYRange')
    const shipOpacity = page.locator('#settingsNavalShadowOpacityRange')
    await xOffset.fill('-9')
    await yOffset.fill('13')
    await shipOpacity.fill('0.55')
    await shipToggle.uncheck()
    await expect(page.locator('#settingsNavalShadowOffsetXValue')).toHaveText('-9 px')
    await expect(page.locator('#settingsNavalShadowOffsetYValue')).toHaveText('13 px')
    await expect(page.locator('#settingsNavalShadowOpacityValue')).toHaveText('55%')
    await expect(groundOpacity).toHaveValue(initialGroundOpacity)
    await expect(page.locator('#settingsUnitShadowsToggle')).toBeChecked()

    await page.reload()
    await waitForLoadingScreenHidden(page)
    await openGraphics()
    await expect(shipToggle).not.toBeChecked()
    await expect(xOffset).toHaveValue('-9')
    await expect(yOffset).toHaveValue('13')
    await expect(shipOpacity).toHaveValue('0.55')
    await expect(groundOpacity).toHaveValue(initialGroundOpacity)
  })
})

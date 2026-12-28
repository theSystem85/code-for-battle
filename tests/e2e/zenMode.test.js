import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99921] Zen Mode toggles the rendered map HUD without changing local selection', async({ page }, testInfo) => {
  await prepareRegressionScenario(page, 317)
  await page.evaluate(() => {
    const r = window.__regression
    const unit = r.unit('harvester', r.human, 20, 20)
    const building = r.building('powerPlant', r.human, 23, 20)
    window.__zenFixture = { unit, building }
    unit.health = unit.maxHealth / 2
    unit.selected = true
    building.selected = true
    window.selectedUnitsRef.push(unit)
    const renderer = window.gameInstance.renderer
    const calls = window.__zenCalls = {}
    for (const [object, method, key] of [
      [renderer.buildingRenderer, 'renderBuildingOverlays', 'buildingHud'],
      [renderer.buildingRenderer, 'renderOwnerIndicator', 'flags'],
      [renderer.unitRenderer, 'renderHealthBar', 'health'],
      [renderer.unitRenderer, 'renderUnitBase', 'sprites']
    ]) {
      const original = object[method]
      object[method] = function(...args) {
        calls[key] = (calls[key] || 0) + 1
        return original.apply(this, args)
      }
    }
  })
  const button = page.getByRole('button', { name: 'Zen Mode', exact: true })
  const reset = () => page.evaluate(() => {
    for (const key of Object.keys(window.__zenCalls)) window.__zenCalls[key] = 0
  })
  const sample = async() => {
    await expect.poll(() => page.evaluate(() => window.__zenCalls.sprites || 0)).toBeGreaterThan(0)
    return page.evaluate(() => ({ ...window.__zenCalls }))
  }
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await reset()
  await page.evaluate(() => window.gameInstance.gameLoop.requestRender())
  let result = await sample()
  expect(result.buildingHud).toBeGreaterThan(0)
  expect(result.flags).toBeGreaterThan(0)
  expect(result.health).toBeGreaterThan(0)
  await page.screenshot({ path: testInfo.outputPath('zen-mode-off.png') })
  await reset()
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  result = await sample()
  expect(result.buildingHud).toBe(0)
  expect(result.flags).toBe(0)
  expect(result.health).toBe(0)
  expect(await page.evaluate(() => [window.__zenFixture.unit.selected, window.__zenFixture.building.selected])).toEqual([true, true])
  await page.screenshot({ path: testInfo.outputPath('zen-mode-on.png') })
  await reset()
  await page.keyboard.press('Shift+z')
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  result = await sample()
  expect(result.health).toBeGreaterThan(0)
})

test('[E99922] Zen Mode remains available in the phone sidebar', async({ browser }, testInfo) => {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true })
  try {
    await prepareRegressionScenario(page, 318)
    const button = page.getByRole('button', { name: 'Zen Mode', exact: true })
    await expect(button).toBeVisible()
    await expect(page.locator('#restartBtn')).toBeInViewport()
    await button.tap()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await page.screenshot({ path: testInfo.outputPath('zen-mode-phone.png') })
    await expect(page.locator('body')).toHaveClass(/zen-mode/)
    // Distinct taps: the existing 300 ms mobile double-tap prevention deliberately blocks the second click within that interval.
    await page.waitForTimeout(350)
    await button.tap()
    await expect(button).toHaveAttribute('aria-pressed', 'false')
  } finally {
    await page.close()
  }
})

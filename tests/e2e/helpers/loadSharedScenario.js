import { expect } from '@playwright/test'
import { waitForLoadingScreenHidden } from './loadingScreen.js'

export async function loadSharedScenario(page, id, firstUnitId, verifySaves = false) {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=418&size=64&players=2')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.unitCommandsHandler)
  await waitForLoadingScreenHidden(page)
  const before = verifySaves ? await page.evaluate(async() => {
    const { saveGame, getSaveGames } = await import('/src/saveGame.js')
    saveGame('Scenario guard save')
    return getSaveGames().find(entry => entry.label === 'Scenario guard save')
  }) : null
  await page.locator('#releaseNotesBtn').click()
  const scenario = page.locator(`#releaseNotesIndexPanel [data-release-scenario="${id}"]`).first()
  await expect(scenario).toBeVisible()
  if (verifySaves) {
    page.once('dialog', dialog => dialog.dismiss())
    await scenario.click()
    expect(await page.evaluate(unitId => window.gameState.units.some(unit => unit.id === unitId), firstUnitId)).toBe(false)
  }
  page.once('dialog', dialog => dialog.accept())
  await scenario.click()
  await page.waitForFunction(unitId => window.gameState.units.some(unit => unit.id === unitId), firstUnitId)
  await waitForLoadingScreenHidden(page)
  if (verifySaves) {
    const retained = await page.evaluate(async() => {
      const { getSaveGames } = await import('/src/saveGame.js')
      const list = getSaveGames()
      return { guard: list.find(entry => entry.label === 'Scenario guard save'), scenario: list.some(entry => entry.label === 'Rescue helicopter service scenario') }
    })
    expect(retained).toEqual({ guard: before, scenario: false })
  }
}

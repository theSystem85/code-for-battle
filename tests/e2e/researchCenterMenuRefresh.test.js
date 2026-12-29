import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E99878] unlocks the existing AI Center card as soon as the own research facility finishes', async({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('cfb-story-intro-v1', 'seen')
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
  })
  await page.goto('/?seed=521&size=64&players=1&tutorial=0')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.productionController)
  await waitForLoadingScreenHidden(page)
  const card = page.locator('[data-building-type="aiCenter"]')
  await page.evaluate(() => {
    const state = window.gameState
    state.gamePaused = true
    const yard = state.buildings.find(building => building.owner === state.humanPlayer && building.type === 'constructionYard')
    const center = { ...yard, id: 'ai-center-research-fixture', type: 'technologyResearchCenter', health: 500, maxHealth: 500,
      constructionFinished: false, simulationConstructionStartedAt: state.simulationTime, powerDisconnected: false }
    for (const [type, power] of [['powerPlant', 200], ['oreRefinery', -40], ['vehicleFactory', -40]]) {
      state.buildings.push({ ...yard, id: 'research-test-' + type, type, health: 500, constructionFinished: true, powerDisconnected: false, power })
    }
    state.buildings.push(center)
    state.perks.owners[state.humanPlayer] = { earned: 12, spent: 5, owned: ['tc.foundation', 'tc.autonomy'], log: [] }
    window.gameInstance.productionController.syncTechTreeWithBuildings()
    state.pendingButtonUpdate = false
  })
  await expect(card).toBeVisible()
  await expect(card).toHaveClass(/disabled/)
  await expect(card).toHaveAttribute('data-requirement', 'Requires a Technology Research Center')
  await page.evaluate(() => {
    const state = window.gameState
    state.buildings.find(building => building.id === 'ai-center-research-fixture').simulationConstructionStartedAt = state.simulationTime - 5000
    state.gamePaused = false
  })
  await expect.poll(() => page.evaluate(() => window.gameState.buildings.find(building => building.id === 'ai-center-research-fixture')?.constructionFinished)).toBe(true)
  await expect(card).not.toHaveClass(/disabled/)
  await expect(card).toHaveAttribute('data-requirement', '')
})

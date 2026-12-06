import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00308] can unite from a rival base and resumes hostility after diplomacy falls', async({ page }) => {
  await prepareRegressionScenario(page, 291, 50)
  await page.evaluate(async() => {
    const { recordDamageValue } = await import('/src/utils/combatStats.js')
    const { selectedUnits } = await import('/src/inputHandler.js')
    const state = window.gameState
    const { building } = window.__regression
    const blue = building('constructionYard', 'player1', 18, 18)
    const red = building('constructionYard', 'player2', 23, 18)
    const green = building('constructionYard', 'player3', 28, 18)
    state.playerCount = 3
    state.partyStates = [
      { partyId: 'player1', aiActive: false },
      { partyId: 'player2', aiActive: true },
      { partyId: 'player3', aiActive: true }
    ]
    recordDamageValue(blue, green, 500)
    recordDamageValue(red, green, 500)
    red.selected = true
    selectedUnits.splice(0, selectedUnits.length, red)
    window.__regression.diplomacyBases = { blue, red }
    window.gameInstance.gameLoop.requestRender()
  })
  await page.getByRole('button', { name: 'Unite', exact: true }).click()
  await expect(page.getByText('Alliance offer sent to Player 2')).toBeVisible()
  await page.evaluate(async() => {
    const { resolveAiAllianceOffers } = await import('/src/game/diplomacy.js')
    resolveAiAllianceOffers(window.gameState, window.gameState.buildings)
    window.gameInstance.gameLoop.requestRender()
  })
  await expect(page.getByText('Allied with Player 2')).toBeVisible()
  const canTargetAlly = await page.evaluate(async() => {
    const { canUnitTargetEntity } = await import('/src/game/unitCombat/combatHelpers.js')
    const { blue, red } = window.__regression.diplomacyBases
    return canUnitTargetEntity(blue, red)
  })
  expect(canTargetAlly).toBe(false)
  const canTargetAfterBreakup = await page.evaluate(async() => {
    const { recordDamageValue } = await import('/src/utils/combatStats.js')
    const { canUnitTargetEntity } = await import('/src/game/unitCombat/combatHelpers.js')
    const { blue, red } = window.__regression.diplomacyBases
    recordDamageValue(blue, red, 501)
    window.gameInstance.gameLoop.requestRender()
    return canUnitTargetEntity(blue, red)
  })
  expect(canTargetAfterBreakup).toBe(true)
  await expect(page.getByText('Allied with Player 2')).toBeHidden()
})

import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

// Only the ordinary, owner-specific economic capacity readout is exercised.
// This fixture intentionally stops simulation and does not connect players.
test('[E99080] orbital compute capacity remains independent of receiver and shared power', async({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=31&size=64&players=2&tutorial=0')
  await page.waitForFunction(() => window.gameInstance?.productionController && window.gameState?.gameStarted)
  await waitForLoadingScreenHidden(page)
  const card = page.locator('[data-building-type="civilianComputeStation"]')
  const label = card.locator('.building-power')
  const prior = await page.evaluate(async() => {
    const state = window.gameState
    const controller = window.gameInstance.productionController
    window.gameInstance.gameLoop.stop()
    const { createOrbitalPurchaseAccount } = await import('/src/game/orbitalPurchaseAuthority.js')
    const { syncDedicatedOrbitalButtons } = await import('/src/ui/orbitalOrderControls.js')
    const owner = state.humanPlayer
    const matchId = state.gameInstanceId
    const account = createOrbitalPurchaseAccount(matchId, owner)
    account.counts.compute = 2
    const otherOwner = owner === 'player1' ? 'player2' : 'player1'
    const otherAccount = createOrbitalPurchaseAccount(matchId, otherOwner)
    otherAccount.counts.compute = 9
    state.multiplayerSession = { localRole: 'host', isRemote: true, status: 'connected' }
    state.orbitalPurchaseRuntime = { scope: 'orbitalPurchaseRuntimeV1', matchId, accounts: { [owner]: account, [otherOwner]: otherAccount } }
    state.perks.owners[owner] = { earned: 12, spent: 3, owned: ['tc.foundation', 'tc.orbit', 'tc.orbit.compute'], log: [] }
    controller.forceUnlockBuildingType('civilianComputeStation')
    controller.activateTab('buildings')
    controller.updateBuildingButtonStates()
    window.computeCapacityFixture = { state, controller, account, owner, matchId, syncDedicatedOrbitalButtons }
    return { production: state.playerTotalPowerProduction, consumption: state.playerPowerConsumption, balance: state.playerPowerSupply }
  })
  await expect(card).toBeVisible()
  await expect(label).toHaveText('2 owned · 50 abstract compute units · Orbital orders')
  await page.evaluate(() => {
    const { state, controller, account, owner, syncDedicatedOrbitalButtons } = window.computeCapacityFixture
    const replacement = { ...account, counts: { ...account.counts, solar: 8, compute: 3 } }
    state.orbitalPurchaseRuntime.accounts[owner] = replacement
    syncDedicatedOrbitalButtons(controller, state)
  })
  await expect(label).toHaveText('3 owned · 75 abstract compute units · Orbital orders')
  await page.evaluate(() => {
    const { state, controller, owner, syncDedicatedOrbitalButtons } = window.computeCapacityFixture
    const account = state.orbitalPurchaseRuntime.accounts[owner]
    state.multiplayerSession = { localRole: 'client', isRemote: true, status: 'connected' }
    state.remoteOrbitalPurchaseView = { instance: state.gameInstanceId, view: { ...account, counts: { ...account.counts, compute: 4 } } }
    syncDedicatedOrbitalButtons(controller, state)
  })
  await expect(label).toHaveText('4 owned · 100 abstract compute units · Orbital orders')
  expect(await page.evaluate(() => ({ production: window.gameState.playerTotalPowerProduction,
    consumption: window.gameState.playerPowerConsumption, balance: window.gameState.playerPowerSupply }))).toEqual(prior)
})

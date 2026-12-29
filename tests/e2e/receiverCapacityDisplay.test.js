import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

// Exercise the real receiver card against owner-bound multiplayer presentation
// fixtures; this test deliberately does not establish a remote connection.
test('[E15222] receiver capacity follows dedicated counts and owner-only status changes', async({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=31&size=64&players=2&tutorial=0')
  await page.waitForFunction(() => window.gameInstance?.productionController && window.gameState?.gameStarted)
  await waitForLoadingScreenHidden(page)
  const card = page.locator('[data-building-type="civilianReceiverStation"]')
  const label = card.locator('.building-power')
  const setup = await page.evaluate(async() => {
    const state = window.gameState
    const controller = window.gameInstance.productionController
    window.gameInstance.gameLoop.stop()
    const { createOrbitalPurchaseAccount } = await import('/src/game/orbitalPurchaseAuthority.js')
    const { syncDedicatedOrbitalButtons } = await import('/src/ui/orbitalOrderControls.js')
    const { applyOwnerReceiverDisplaySnapshot, makeOwnerReceiverDisplaySnapshot, readOwnerReceiverDisplaySnapshot } = await import('/src/game/civilianReceiver.js')
    state.replayMode = false
    state.mapEditMode = false
    state.isSpectator = false
    const owner = state.humanPlayer
    const matchId = state.gameInstanceId
    const account = createOrbitalPurchaseAccount(matchId, owner)
    account.counts.solar = 3
    state.multiplayerSession = { localRole: 'host', isRemote: true, status: 'connected' }
    state.orbitalPurchaseRuntime = { scope: 'orbitalPurchaseRuntimeV1', matchId, accounts: { [owner]: account } }
    state.buildings.push({ type: 'civilianReceiverStation', owner, health: 200, constructionFinished: true, power: 0 })
    state.perks.owners[owner] = { earned: 12, spent: 3, owned: ['tc.foundation', 'tc.orbit', 'tc.orbit.solar'], log: [] }
    controller.forceUnlockBuildingType('civilianReceiverStation')
    controller.activateTab('buildings')
    controller.updateBuildingButtonStates()
    window.receiverDisplayFixture = { state, controller, account, owner, matchId, syncDedicatedOrbitalButtons, applyOwnerReceiverDisplaySnapshot, makeOwnerReceiverDisplaySnapshot, readOwnerReceiverDisplaySnapshot }
    return { production: state.playerTotalPowerProduction, consumption: state.playerPowerConsumption, balance: state.playerPowerSupply }
  })
  await expect(card).toBeHidden()
  await expect(label).toHaveText('Orbital: 300/300 MW · online')
  await page.evaluate(() => {
    const { account, state, controller, syncDedicatedOrbitalButtons } = window.receiverDisplayFixture
    account.counts.solar = 4
    syncDedicatedOrbitalButtons(controller, state)
  })
  await expect(label).toHaveText('Orbital: 400/400 MW · online')
  await page.evaluate(() => {
    const { account, state, controller, syncDedicatedOrbitalButtons } = window.receiverDisplayFixture
    const fixture = window.receiverDisplayFixture
    fixture.grid = fixture.makeOwnerReceiverDisplaySnapshot(state, fixture.owner, fixture.owner).grid
    state.multiplayerSession = { localRole: 'client', isRemote: true, status: 'connected' }
    state.remoteOrbitalPurchaseView = { instance: state.gameInstanceId, view: { ...account, counts: { ...account.counts } } }
    syncDedicatedOrbitalButtons(controller, state)
  })
  await expect(label).toHaveText('Orbital: 0/400 MW · offline')
  for (const online of [true, false, true]) {
    const net = await page.evaluate(async value => {
      const { state, controller, owner, matchId, grid, applyOwnerReceiverDisplaySnapshot, readOwnerReceiverDisplaySnapshot, syncDedicatedOrbitalButtons } = window.receiverDisplayFixture
      const projection = { ...grid, production: grid.production - (value ? 0 : 400) }
      const accepted = applyOwnerReceiverDisplaySnapshot(state, { owner, matchId, online: value, grid: projection }, true)
      const receipt = readOwnerReceiverDisplaySnapshot(state)
      if (!accepted || receipt?.grid?.production !== projection.production) throw new Error('Authenticated owner grid receipt was not installed')
      syncDedicatedOrbitalButtons(controller, state)
      ;(await import('/src/ui/energyBar.js')).updateEnergyBar(state, { updateLowEnergyMode: false })
      return projection.production - projection.consumption
    }, online)
    await expect(page.locator('#energyText')).toHaveText(`${net} MW`)
    await expect(label).toHaveText(online ? 'Orbital: 400/400 MW · online' : 'Orbital: 0/400 MW · offline')
    await expect(card.locator('.civilian-receiver-capacity')).toHaveAttribute('data-online', String(online))
  }
  expect(await page.evaluate(() => ({ production: window.gameState.playerTotalPowerProduction,
    consumption: window.gameState.playerPowerConsumption, balance: window.gameState.playerPowerSupply }))).toEqual(setup)
})

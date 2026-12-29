import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E99996] energy bar hover reflects real own power sources and connection changes', async({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=31&size=64&players=2&tutorial=0')
  await page.waitForFunction(() => window.gameInstance?.productionController && window.gameState?.gameStarted)
  await waitForLoadingScreenHidden(page)
  await page.evaluate(async() => {
    const state = window.gameState
    window.gameInstance.gameLoop.stop()
    const { updatePowerSupply } = await import('/src/buildings.js')
    const { updateEnergyBar } = await import('/src/ui/energyBar.js')
    const { createCivilianOrbitalHoldings } = await import('/src/game/civilianOrbitalPayloads.js')
    const owner = state.humanPlayer
    state.factories = [{ owner, health: 100 }]
    state.buildings = [
      { owner, type: 'powerPlant', health: 100, power: 200 },
      { owner, type: 'powerPlant', health: 100, power: 200, powerDisconnected: true },
      { owner, type: 'civilianReceiverStation', health: 100, power: 0, constructionFinished: true },
      { owner, type: 'hospital', health: 100, power: -150 }
    ]
    state.civilianOrbitalHoldings = { ...createCivilianOrbitalHoldings(owner), solar: 2 }
    window.refreshEnergyFixture = () => { updatePowerSupply(state.buildings, state); updateEnergyBar(state) }
    window.refreshEnergyFixture()
  })
  const bar = page.locator('#energyBarContainer')
  const tooltip = page.locator('#energy-breakdown-tooltip')
  await bar.hover()
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText('Power Plant')
  await expect(tooltip).toContainText('1/2 active · 200 MW')
  await expect(tooltip).toContainText('Icarus Solar Satellite')
  await expect(tooltip).toContainText('2/2 active · 200 MW')
  await expect(tooltip).toContainText('450 MW')
  await expect(page.locator('#energyText')).toHaveText('300 MW')
  await page.evaluate(() => { window.gameState.buildings[2].powerDisconnected = true; window.refreshEnergyFixture() })
  await expect(tooltip).toContainText('0/2 active · 0 MW')
  await expect(page.locator('#energyText')).toHaveText('100 MW')
  await page.mouse.move(600, 350)
  await expect(tooltip).toBeHidden()
})

test('[E99997] power plants survive a real save and legacy restore and carry grid metadata to guests', async({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=31&size=64&players=2&tutorial=0')
  await page.waitForFunction(() => window.gameInstance?.productionController && window.gameState?.gameStarted)
  await waitForLoadingScreenHidden(page)
  const result = await page.evaluate(async() => {
    const state = window.gameState
    state.gamePaused = true
    const { createBuilding, updatePowerSupply } = await import('/src/buildings.js')
    const { updateEnergyBar } = await import('/src/ui/energyBar.js')
    const { saveGame, loadGameFromState } = await import('/src/saveGame.js')
    const { decodeSaveObject } = await import('/src/saveFormat.js')
    const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
    const { createGameStateSnapshot } = await import('/src/network/stateSync.js')
    const owner = state.humanPlayer
    const a = { ...createBuilding('powerPlant', 15, 15), owner, constructionFinished: true }
    const b = { ...createBuilding('powerPlant', 20, 20), owner, constructionFinished: true, powerDisconnected: true }
    state.buildings.push(a, b)
    updatePowerSupply(state.buildings, state)
    saveGame('Power generation restore regression')
    const saved = decodeSaveObject(getStoredItem('rts_save_Power generation restore regression'))
    const payload = JSON.parse(saved.state)
    const original = payload.buildings.filter(entry => entry.id === a.id || entry.id === b.id).map(({ power, powerDisconnected }) => ({ power, offline: !!powerDisconnected }))
    // Simulate older saves that omitted the power field; keep explicit switch state.
    for (const entry of payload.buildings) delete entry.power
    await loadGameFromState(JSON.stringify(payload), 'Power generation restore regression')
    state.gamePaused = true
    updatePowerSupply(state.buildings, state)
    updateEnergyBar(state)
    const snapshot = createGameStateSnapshot().buildings.filter(entry => entry.id === a.id || entry.id === b.id)
    return { original, snapshot: snapshot.map(({ power, powerDisconnected }) => ({ power, offline: !!powerDisconnected })), restored: state.buildings.filter(entry => entry.id === a.id || entry.id === b.id).map(({ power, powerDisconnected }) => ({ power, offline: !!powerDisconnected })) }
  })
  const expected = [{ power: 200, offline: false }, { power: 200, offline: true }]
  expect(result).toEqual({ original: expected, restored: expected, snapshot: expected })
  await page.locator('#energyBarContainer').hover()
  await expect(page.locator('#energy-breakdown-tooltip')).toContainText('Power Plant')
  await expect(page.locator('#energy-breakdown-tooltip')).toContainText('1/2 active · 200 MW')
})

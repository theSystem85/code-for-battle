import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E09994] ordinary building and harvester production retain progress and payment through grid deficit and restoration', async({ page }) => {
  await page.goto('/?seed=11&size=64&players=1&tutorial=0')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.productionController)
  await waitForLoadingScreenHidden(page)
  await page.evaluate(async() => {
    const { productionQueue } = await import('/src/productionQueue.js')
    const { updatePowerSupply } = await import('/src/buildings.js')
    const { setProductionPlacementSetting } = await import('/src/ui/productionPlacementSettings.js')
    const s = window.gameState
    const c = window.gameInstance.productionController
    window.gameInstance.gameLoop.stop()
    s.gamePaused = false
    s.money = 1000000
    const make = (type, x, power) => ({ id: 'grid-fixture-' + type, type, owner: s.humanPlayer, x, y: 8, width: 3, height: 3, health: 500, maxHealth: 500, constructionFinished: true, power })
    const plant = make('powerPlant', 4, 1000)
    s.buildings.push(plant, make('vehicleFactory', 8, -150), make('oreRefinery', 12, -100))
    updatePowerSupply(s.buildings, s)
    c.forceUnlockBuildingType('powerPlant')
    c.forceUnlockUnitType('harvester')
    c.activateTab('buildings')
    setProductionPlacementSetting('autoActivate', false)
    setProductionPlacementSetting('autoAdvance', false)
    window.__ordinaryGridFixture = { plant, productionQueue, updatePowerSupply }
    c.updateBuildingButtonStates()
    document.querySelectorAll('[data-unit-type="harvester"], [data-building-type="powerPlant"]').forEach(button => {
      button.classList.add('unlocked')
      button.classList.remove('disabled')
    })
  })
  for (const [tab, selector] of [['buildings', '[data-building-type="powerPlant"]'], ['units', '[data-unit-type="harvester"]']]) {
    await page.locator('.tab-button[data-tab="' + tab + '"]').click()
    const card = page.locator(selector)
    // Match the existing isolated ordinary production fixture: expose the
    // unlocked card in its tab, but leave the real click and queue untouched.
    await card.evaluate(element => {
      element.closest('.tab-content')?.classList.add('active')
      element.style.display = 'block'
    })
    await expect(card).toBeVisible()
    const box = await card.boundingBox()
    await card.click({ position: { x: box.width / 2, y: box.height * 0.2 } })
    await expect(card).toHaveClass(/active/)
  }
  const receipt = await page.evaluate(async() => {
    const { plant, productionQueue: q, updatePowerSupply } = window.__ordinaryGridFixture
    const state = window.gameState
    const { getCardBuildTime } = await import('/src/ui/productionHoverCard.js')
    const lanes = () => [q.currentBuilding, q.currentUnit]
    const snapshot = () => lanes().map(item => ({ progress: item.progress, duration: item.duration, rate: item.powerRate, bar: Number.parseFloat(item.button.querySelector('.production-progress').style.width) }))
    const start = snapshot()
    const quarter = Math.min(...lanes().map(item => item.duration)) / 4
    state.simulationTime += quarter
    q.updateProgress(state.simulationTime)
    const full = snapshot()
    const paid = [q.buildingPaid, q.unitPaid]
    plant.powerDisconnected = true
    updatePowerSupply(state.buildings, state)
    const deficit = state.productionRateByOwner[state.humanPlayer]
    q.updateProgress(state.simulationTime)
    const slowed = snapshot()
    const paidAfterChange = [q.buildingPaid, q.unitPaid]
    const saved = JSON.parse(JSON.stringify(q.getSerializableState()))
    q.restoreFromSerializableState(saved)
    const restored = snapshot()
    const paidRestored = [q.buildingPaid, q.unitPaid]
    const legacy = JSON.parse(JSON.stringify(saved))
    delete legacy.currentBuilding.powerRate
    delete legacy.currentUnit.powerRate
    q.restoreFromSerializableState(legacy)
    q.updateProgress(state.simulationTime)
    const legacyRestored = snapshot()
    state.simulationTime += quarter
    q.updateProgress(state.simulationTime)
    const progressed = snapshot()
    // Ordinary fictional grid feed from one completed solar ownership record.
    const { createCivilianOrbitalHoldings } = await import('/src/game/civilianOrbitalPayloads.js')
    state.civilianOrbitalHoldings = { ...createCivilianOrbitalHoldings(state.humanPlayer), solar: 1 }
    state.buildings.push({ type: 'civilianReceiverStation', owner: state.humanPlayer, health: 200, constructionFinished: true, power: 0 })
    updatePowerSupply(state.buildings, state)
    const feedRate = state.productionRateByOwner[state.humanPlayer]
    q.updateProgress(state.simulationTime)
    const fed = snapshot()
    plant.powerDisconnected = false
    updatePowerSupply(state.buildings, state)
    q.updateProgress(state.simulationTime)
    const recovered = snapshot()
    return { start, full, paid, deficit, slowed, paidAfterChange, savedRates: [saved.currentBuilding.powerRate, saved.currentUnit.powerRate], restored, paidRestored, legacyRestored, progressed, feedRate, fed, recovered,
      estimate: getCardBuildTime('building', 'powerPlant', state, q) }
  })
  expect(receipt.deficit).toBeGreaterThanOrEqual(0.1)
  expect(receipt.deficit).toBeLessThan(1)
  expect(receipt.feedRate).toBeGreaterThan(receipt.deficit)
  expect(receipt.paidAfterChange).toEqual(receipt.paid)
  expect(receipt.paidRestored).toEqual(receipt.paid)
  expect(receipt.savedRates).toEqual([receipt.deficit, receipt.deficit])
  for (let i = 0; i < 2; i++) {
    expect(receipt.start[i].rate).toBe(1)
    expect(receipt.full[i].progress).toBeGreaterThan(0)
    expect(receipt.slowed[i].progress).toBeCloseTo(receipt.full[i].progress, 5)
    expect(receipt.slowed[i].duration).toBeCloseTo(receipt.start[i].duration / receipt.deficit, 5)
    expect(receipt.restored[i].progress).toBeCloseTo(receipt.slowed[i].progress, 5)
    expect(receipt.restored[i].rate).toBe(receipt.deficit)
    expect(receipt.legacyRestored[i].duration).toBeCloseTo(receipt.slowed[i].duration, 5)
    expect(receipt.legacyRestored[i].progress).toBeCloseTo(receipt.slowed[i].progress, 5)
    expect(receipt.progressed[i].progress).toBeGreaterThan(receipt.restored[i].progress)
    expect(receipt.fed[i].rate).toBe(receipt.feedRate)
    expect(receipt.fed[i].progress).toBeCloseTo(receipt.progressed[i].progress, 5)
    expect(receipt.fed[i].duration).toBeCloseTo(receipt.start[i].duration / receipt.feedRate, 5)
    expect(receipt.recovered[i].duration).toBeCloseTo(receipt.start[i].duration, 5)
    expect(receipt.recovered[i].progress).toBeCloseTo(receipt.progressed[i].progress, 5)
    expect(receipt.recovered[i].bar).toBeCloseTo(receipt.recovered[i].progress * 100, 3)
  }
})

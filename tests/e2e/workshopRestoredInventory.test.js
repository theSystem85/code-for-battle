import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

// Exercise the real workshop completion, with no supply facility in the test arena.
test('[E99871] restored vehicles leave workshop with empty inventories and intact capacities', async({ page }) => {
  await prepareRegressionScenario(page, 821, 64, 90000)
  const rows = await page.evaluate(async() => {
    const { createUnit } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { registerUnitWreck } = await import('/src/game/unitWreckManager.js')
    const { updateWorkshopLogic } = await import('/src/game/workshopLogic.js')
    const gs = window.gameState
    const human = window.__regression.human
    const ws = Object.assign(createBuilding('vehicleWorkshop', 30, 30), { owner: human, constructionFinished: true })
    gs.buildings.push(ws)
    placeBuilding(ws, gs.mapGrid, gs.occupancyMap, { recordTransition: false })
    const fixtures = [
      ['tank_v1', 'ammunition', 'maxAmmunition'],
      ['ambulance', 'medics', 'maxMedics'],
      ['tankerTruck', 'supplyGas', 'maxSupplyGas'],
      ['ammunitionTruck', 'ammoCargo', 'maxAmmoCargo'],
      ['fireEngine', 'water', 'maxWater']
    ]
    return fixtures.map(([type, value, capacity], index) => {
      const fresh = createUnit({ owner: human, id: human }, type, 25, 25)
      const wreck = registerUnitWreck({ ...fresh, id: `stock-wreck-${index}`, health: 0 }, gs)
      const ids = new Set(gs.units.map(unit => unit.id))
      ws.currentRestoration = { wreckId: wreck.id, unitType: type, buildDuration: 1000, elapsed: 999 }
      updateWorkshopLogic(gs.units, gs.buildings, gs.mapGrid, 50)
      const restored = gs.units.find(unit => !ids.has(unit.id) && unit.type === type)
      if (!restored) throw new Error(`Not restored: ${type}`)
      return { type, fresh: fresh[value], capacity: fresh[capacity], restored: restored[value], restoredCapacity: restored[capacity],
        health: restored.health, maxHealth: restored.maxHealth, fuel: typeof fresh.gas === 'number' ? restored.gas : null,
        noCrew: !restored.crew || Object.values(restored.crew).every(alive => !alive), removed: !gs.unitWrecks.some(item => item.id === wreck.id) }
    })
  })
  for (const row of rows) {
    expect(row.fresh, row.type).toBeGreaterThan(0)
    expect(row.restored, row.type).toBe(0)
    expect(row.restoredCapacity, row.type).toBe(row.capacity)
    expect(row.health, row.type).toBe(row.maxHealth)
    expect(row.fuel === null || row.fuel === 0, row.type).toBe(true)
    expect(row.noCrew, row.type).toBe(true)
    expect(row.removed, row.type).toBe(true)
  }
})

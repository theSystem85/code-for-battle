import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'
import { gzipSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const scenarioId = 'E09588'
const unitId = 'oil-scenario-leaking-vehicle'

// Generate only in a disposable browser; the checked-in gzip is a normal save.
test('[E09588] oil trail normal save and virtual status survive game restore', async({ page }) => {
  if (process.env.CFB_GENERATE_OIL_SCENARIO === '1') {
    await prepareRegressionScenario(page, '419&size=64&players=2')
    const save = await page.evaluate(async({ unitId }) => {
      const { observeOilLeak } = await import('/src/game/oilTrails.js')
      const { saveGame } = await import('/src/saveGame.js')
      const { decodeSaveObject } = await import('/src/saveFormat.js')
      const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
      const gs = window.gameState
      const truck = window.__regression.unit('tankerTruck', window.__regression.human, 24, 24)
      truck.id = unitId
      observeOilLeak(truck, gs, gs.mapGrid, () => 0)
      truck.health -= 5
      observeOilLeak(truck, gs, gs.mapGrid, () => 0)
      truck.x += 32
      observeOilLeak(truck, gs, gs.mapGrid, () => 0)
      truck.x += 32
      observeOilLeak(truck, gs, gs.mapGrid, () => 0)
      truck.tileX = 26
      truck.tileY = 24
      // Fix fixture occupancy to center-based unit location before export.
      const { buildOccupancyMap } = await import('/src/units.js')
      gs.occupancyMap = buildOccupancyMap(window.gameInstance.units, gs.mapGrid)
      saveGame('Oil trail status scenario')
      return decodeSaveObject(getStoredItem('rts_save_Oil trail status scenario'))
    }, { unitId })
    writeFileSync('tests/fixtures/dev-scenarios/' + scenarioId + '.json.gz', gzipSync(JSON.stringify(save)))
    expect(JSON.parse(save.state).oilTrails).toHaveLength(3)
    return
  }
  await loadSharedScenario(page, scenarioId, unitId)
  const before = await page.evaluate(async id => {
    const { activateOilTrailEffect } = await import('/src/game/oilTrails.js')
    const { consumeUnitGas } = await import('/src/game/movementHelpers.js')
    const gs = window.gameState
    gs.gamePaused = true
    const unit = window.gameInstance.units.find(u => u.id === id)
    const gas = unit.gas
    consumeUnitGas(unit, 1)
    const activated = activateOilTrailEffect(gs, gs.mapGrid, 24, 24)
    return { count: gs.oilTrails.length, active: unit.oilLeakActive, fuelConsumed: gas - unit.gas, activated }
  }, unitId)
  expect(before).toEqual({ count: 3, active: true, fuelConsumed: 2, activated: true })
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(async() => page.evaluate(() => window.gameState.oilTrails.filter(trail => trail.litAt != null).length)).toBe(3)
  await page.evaluate(() => { window.gameState.gamePaused = true })
})

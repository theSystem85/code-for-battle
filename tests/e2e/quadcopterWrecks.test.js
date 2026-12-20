import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00338] destruction removes grounded and flying quadcopters without leaving wrecks', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  const ids = await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const state = window.gameState
    const owner = window.__regression.human
    const types = ['scoutQuadcopter', 'supplyQuadcopter', 'strikeQuadcopter', 'tank_v1']
    types.forEach((type, index) => {
      const unit = createUnit({ id: owner, owner }, type, 20 + index * 2, 22, { id: `wreck-test-${type}` })
      if (type !== 'strikeQuadcopter' && type !== 'tank_v1') {
        Object.assign(unit, { flightState: 'grounded', altitude: 0, quadcopterBattery: 0, groundedOccupancyApplied: true })
      }
      state.units.push(unit)
      updateUnitOccupancy(unit, -1, -1, state.occupancyMap)
      unit.health = 0
    })
    state.gamePaused = false
    return types.map(type => `wreck-test-${type}`)
  })
  await expect.poll(() => page.evaluate(unitIds => ({
    living: window.gameState.units.filter(unit => unitIds.includes(unit.id)).map(unit => unit.id),
    wrecks: window.gameState.unitWrecks.filter(wreck => unitIds.includes(wreck.sourceUnitId)).map(wreck => wreck.sourceUnitId)
  }), ids)).toEqual({ living: [], wrecks: ['wreck-test-tank_v1'] })
})

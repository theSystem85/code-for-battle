import { expect, it } from 'vitest'
import { restoredBuildingGridPower } from '../../src/game/buildingGridFields.js'
import { effectiveBuildingGridPower } from '../../src/game/buildingPowerDisconnect.js'
import { energyBreakdown } from '../../src/ui/energyBreakdown.js'

it('[U99895] restores legacy ordinary building MW but avoids a duplicate yard contribution', () => {
  expect(restoredBuildingGridPower({ type: 'powerPlant' })).toBe(200)
  expect(restoredBuildingGridPower({ type: 'oreRefinery' })).toBe(-150)
  expect(restoredBuildingGridPower({ type: 'powerPlant', power: 0 })).toBe(0)
  expect(restoredBuildingGridPower({ type: 'constructionYard' })).toBeUndefined()
  const offline = { type: 'powerPlant', owner: 'player1', health: 100, powerDisconnected: true }
  offline.power = restoredBuildingGridPower(offline)
  expect(effectiveBuildingGridPower(offline)).toBe(0)
})

it('[U99896] does not hide a known restored plant with missing or zero runtime MW', () => {
  const state = { humanPlayer: 'player1', playerTotalPowerProduction: 200, buildings: [{ type: 'powerPlant', owner: 'player1', health: 100 }] }
  expect(energyBreakdown(state)).toMatchObject({ complete: false, sources: [{ type: 'powerPlant', count: 1, active: 0, mw: 0 }] })
  state.buildings[0].power = restoredBuildingGridPower(state.buildings[0])
  expect(energyBreakdown(state)).toMatchObject({ complete: true, sources: [{ type: 'powerPlant', count: 1, active: 1, mw: 200 }] })
})

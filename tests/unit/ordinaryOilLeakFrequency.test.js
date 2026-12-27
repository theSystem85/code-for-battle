import { describe, expect, it } from 'vitest'
import { TILE_SIZE } from '../../src/config.js'
import { observeOilLeak } from '../../src/game/oilTrails.js'

// Fictional ordinary maintenance status, sampled without damage generation,
// ignition, or other simulation updates.
const ordinaryTypes = ['harvester', 'tankerTruck', 'ambulance', 'fireEngine']
function observe(type, roll, armor) {
  const state = { simulationTime: 0 }
  const grid = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => ({ type: 'land' })))
  const unit = { type, x: TILE_SIZE, y: TILE_SIZE, health: 99, maxHealth: 100, gas: 50, maxGas: 100,
    oilLeakObservedHealth: 100, ...(armor === undefined ? {} : { armor }) }
  observeOilLeak(unit, state, grid, () => roll)
  return { unit, state }
}

describe('ordinary vehicle maintenance leak frequency', () => {
  it('[U99055] halves the current threshold for each ordinary unarmoured service type', () => {
    for (const type of ordinaryTypes) {
      // The former 0.25 threshold is now 0.125 (exclusive).
      expect(observe(type, 0.1249).unit.oilLeakActive).toBe(true)
      expect(observe(type, 0.125).unit.oilLeakActive).not.toBe(true)
      expect(observe(type, 0.20).state.oilTrails).toBeUndefined()
    }
  })
  it('[U99056] retains proportional service thresholds for explicitly rated ordinary vehicles', () => {
    expect(observe('ambulance', 0.0624, 1).unit.oilLeakActive).toBe(true)
    expect(observe('ambulance', 0.0625, 1).unit.oilLeakActive).not.toBe(true)
  })
})

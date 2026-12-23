import { describe, expect, it } from 'vitest'
import { FLARE_TANK_TYPE, FLARE_CARPET_COOLDOWN, FLARE_CARPET_MAX_CELLS, FLARE_CARPET_TILE_LIFETIME, OIL_GLOW_LIFETIME, applyFlameCarpet,
  markFlareDestruction, readFlareCarpetState, restoreOilTrails, updateOilTrailEffects } from '../../src/game/oilTrails.js'
import { TILE_SIZE, UNIT_COSTS, UNIT_PROPERTIES } from '../../src/config.js'
import { buildCompactTechTreeCsv } from '../../src/ai-api/techTree.js'
import { productionUnlockRules, VEHICLE_FACTORY_UNIT_TYPES } from '../../src/production/productionUnlockRules.js'

function scenario() {
  const grid = Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => ({ type: 'land' })))
  const state = { simulationTime: 100, buildings: [] }
  const unit = { type: FLARE_TANK_TYPE, x: TILE_SIZE * 5, y: TILE_SIZE * 5, health: 80, owner: 'player1' }
  const point = (x, y) => ({ x: (x + .5) * TILE_SIZE, y: (y + .5) * TILE_SIZE })
  return { grid, state, unit, point }
}
describe('fictional game-board Flame Carpet', () => {
  it('[U09668] unlocks the new build button from the ordinary vehicle factory and fire department', () => {
    expect(UNIT_COSTS[FLARE_TANK_TYPE]).toBeGreaterThan(0)
    expect(UNIT_PROPERTIES[FLARE_TANK_TYPE].health).toBeGreaterThan(0)
    expect(VEHICLE_FACTORY_UNIT_TYPES).toContain(FLARE_TANK_TYPE)
    expect(buildCompactTechTreeCsv()).toContain('U,flareTank,')
    expect(buildCompactTechTreeCsv({ includeFlareCarpet: false })).not.toContain('U,flareTank,')
    expect(productionUnlockRules.some(rule => rule.units?.includes(FLARE_TANK_TYPE) &&
      rule.requires.includes('vehicleFactory') && rule.requires.includes('fireDepartment'))).toBe(true)
  })
  it('[U09669] marks only bounded nearby game cells, respects the cooldown and supports optional saved data', () => {
    const { grid, state, unit, point } = scenario()
    expect(applyFlameCarpet(unit, Array(FLARE_CARPET_MAX_CELLS + 1).fill(point(6, 5)), state, grid)).toBe(false)
    expect(applyFlameCarpet(unit, [point(18, 18)], state, grid)).toBe(false)
    expect(applyFlameCarpet(unit, [point(6, 5), point(7, 5), point(18, 18)], state, grid)).toBe(true)
    expect(state.oilTrails).toMatchObject([{ x: 6, y: 5, kind: 'carpet' }, { x: 7, y: 5, kind: 'carpet' }])
    expect(applyFlameCarpet(unit, [point(8, 5)], state, grid)).toBe(false)
    expect(readFlareCarpetState(unit)).toEqual({ flareCarpetReadyAt: 100 + FLARE_CARPET_COOLDOWN })
    const restored = { simulationTime: 100 }
    restoreOilTrails(restored, grid, JSON.parse(JSON.stringify(state.oilTrails)))
    expect(restored.oilTrails).toEqual(state.oilTrails)
  })
  it('[U09670] the finite generic status affects ordinary game unit and building HP and expires', () => {
    const { grid, state, unit, point } = scenario()
    const building = { health: 100, owner: 'player2' }
    grid[5][6].building = building
    const ordinary = { health: 50, x: TILE_SIZE * 7, y: TILE_SIZE * 5, owner: 'player2' }
    expect(applyFlameCarpet(unit, [point(6, 5), point(7, 5)], state, grid)).toBe(true)
    updateOilTrailEffects(state, grid, [ordinary], 1000)
    expect(building.health).toBe(98)
    expect(ordinary.health).toBe(48)
    state.simulationTime += FLARE_CARPET_TILE_LIFETIME
    updateOilTrailEffects(state, grid, [ordinary], 1000)
    expect(state.oilTrails).toHaveLength(0)
    expect(ordinary.health).toBe(48)
  })
  it('[U09820] restores a painted tile with its remaining 20 simulation seconds and expires it exactly once', () => {
    const { grid, state, unit, point } = scenario()
    expect(applyFlameCarpet(unit, [point(6, 5)], state, grid)).toBe(true)
    expect(state.oilTrails[0].expiresAt - state.oilTrails[0].litAt).toBe(20000)
    state.simulationTime += 10000
    expect(applyFlameCarpet(unit, [point(6, 5)], state, grid)).toBe(false)
    expect(state.oilTrails[0].expiresAt).toBe(20100)
    const restored = { simulationTime: 50000 }
    restoreOilTrails(restored, grid, JSON.parse(JSON.stringify(state.oilTrails)), state.simulationTime)
    expect(restored.oilTrails[0].expiresAt).toBe(60000)
    restored.simulationTime = 59999
    updateOilTrailEffects(restored, grid, [], 0)
    expect(restored.oilTrails).toHaveLength(1)
    restored.simulationTime = 60000
    updateOilTrailEffects(restored, grid, [], 0)
    expect(restored.oilTrails).toHaveLength(0)
    // Old saved marks retain their stored, shorter expiry. No migration reset.
    const old = { simulationTime: 1000 }
    restoreOilTrails(old, grid, [{ x: 6, y: 5, kind: 'carpet', litAt: 100, expiresAt: 100 + OIL_GLOW_LIFETIME }])
    expect(old.oilTrails[0].expiresAt).toBe(4600)
  })
  it('[U09821] leaves the separately existing removal status duration unchanged', () => {
    const { grid, state, unit } = scenario()
    markFlareDestruction(unit, state, grid)
    expect(state.oilTrails.every(mark => mark.expiresAt - mark.litAt === OIL_GLOW_LIFETIME)).toBe(true)
  })
  it('[U09671] destroyed marker vehicle leaves a bounded virtual area status that really changes nearby HP', () => {
    const { grid, state, unit } = scenario()
    unit.health = 0
    markFlareDestruction(unit, state, grid)
    expect(state.oilTrails).toHaveLength(5)
    const visitor = { health: 50, x: TILE_SIZE * 6, y: TILE_SIZE * 5 }
    updateOilTrailEffects(state, grid, [visitor], 1000)
    expect(visitor.health).toBe(48)
  })
})

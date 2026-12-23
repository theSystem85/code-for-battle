import { updateFireSystem } from '../../src/game/fireSystem.js'
import { assignZippoRaid } from '../../src/ai/zippoOrders.js'
import { updateZippoCombat, fireRemoteJet } from '../../src/game/zippoCombat.js'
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
    expect(state.oilTrails).toBeUndefined()
    state.simulationTime += 320
    updateZippoCombat(unit, state, grid)
    expect(state.oilTrails).toMatchObject([{ x: 6, y: 5, kind: 'carpet' }, { x: 7, y: 5, kind: 'carpet' }])
    expect(applyFlameCarpet(unit, [point(8, 5)], state, grid)).toBe(false)
    expect(readFlareCarpetState(unit)).toMatchObject({ flareCarpetReadyAt: 100 + FLARE_CARPET_COOLDOWN })
    const restored = { simulationTime: state.simulationTime }
    restoreOilTrails(restored, grid, JSON.parse(JSON.stringify(state.oilTrails)))
    expect(restored.oilTrails).toEqual(state.oilTrails)
  })
  it('[U09670] the finite generic status affects ordinary game unit and building HP and expires', () => {
    const { grid, state, unit, point } = scenario()
    const building = { health: 100, owner: 'player2' }
    grid[5][6].building = building
    const ordinary = { health: 50, x: TILE_SIZE * 7, y: TILE_SIZE * 5, owner: 'player2' }
    expect(applyFlameCarpet(unit, [point(6, 5), point(7, 5)], state, grid)).toBe(true)
    state.simulationTime += 320
    updateZippoCombat(unit, state, grid)
    expect(grid[5][6].fire).toBeDefined()
    updateOilTrailEffects(state, grid, [ordinary], 1000)
    expect(building.health).toBe(100) // ordinary fire owns building damage
    updateFireSystem([], state, grid, 1000)
    expect(building.health).toBeLessThan(100)
    expect(ordinary.health).toBe(48)
    state.simulationTime += FLARE_CARPET_TILE_LIFETIME
    updateOilTrailEffects(state, grid, [ordinary], 1000)
    expect(state.oilTrails).toHaveLength(0)
    expect(ordinary.health).toBe(48)
  })
  it('[U09820] restores a painted tile with its remaining 20 simulation seconds and expires it exactly once', () => {
    const { grid, state, unit, point } = scenario()
    expect(applyFlameCarpet(unit, [point(6, 5)], state, grid)).toBe(true)
    state.simulationTime += 240
    updateZippoCombat(unit, state, grid)
    expect(state.oilTrails[0].expiresAt - state.oilTrails[0].litAt).toBe(20000)
    state.simulationTime += 10000
    expect(applyFlameCarpet(unit, [point(6, 5)], state, grid)).toBe(false)
    expect(state.oilTrails[0].expiresAt).toBe(20340)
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
    expect(visitor.health).toBe(46.5)
  })
})

it('[U09863] requires a gunner and ammo for remote fire and advances impacts along the turret line', () => {
  const { grid, unit, state } = scenario()
  Object.assign(unit, { ammunition: 1, turretDirection: Math.PI / 2, crew: { commander: true, gunner: false } })
  expect(fireRemoteJet(unit, state, grid)).toBe(false)
  unit.crew.gunner = true
  expect(fireRemoteJet(unit, state, grid)).toBe(true)
  expect(unit.ammunition).toBe(0)
  state.simulationTime += 239
  updateZippoCombat(unit, state, grid)
  expect(state.oilTrails).toBeUndefined()
  state.simulationTime++
  updateZippoCombat(unit, state, grid)
  expect(state.oilTrails).toMatchObject([{ x: 5, y: 6 }])
  state.simulationTime += 8000
  updateZippoCombat(unit, state, grid)
  expect(state.oilTrails).toHaveLength(5)
  expect(fireRemoteJet(unit, state, grid)).toBe(false)
})

it('[U09864] leads sparse moving targets up to the range boundary and lights woods at impact', () => {
  const { grid, unit, state } = scenario()
  unit.target = { tileX: 6, x: TILE_SIZE * 6, y: TILE_SIZE * 5, health: 70, path: [{ x: 13, y: 5 }] }
  grid[5][8].type = 'woods'
  updateZippoCombat(unit, state, grid)
  expect(unit.flareJet.cells.map(c => c.x)).toEqual([6, 7, 8, 9, 10])
  state.simulationTime += 600
  updateZippoCombat(unit, state, grid)
  expect(grid[5][8].fire).toBe(state.fires[0])
  expect(state.oilTrails.map(c => c.x)).toEqual([6, 7, 9, 10])
})

it('[U09865] adds a quarter from diagonal and cardinal sources at each grade', () => {
  const { grid, state } = scenario()
  for (let grade = 1; grade <= 5; grade++) {
    state.simulationTime = 100 + (grade - 1) * 4000
    restoreOilTrails(state, grid, [4, 5, 6].map(x => ({ x, y: x === 4 ? 4 : 5, litAt: 100, kind: 'carpet', expiresAt: 20100 })))
    const visitor = { x: 5 * TILE_SIZE, y: 5 * TILE_SIZE, health: 100 }
    updateOilTrailEffects(state, grid, [visitor], 1000)
    expect(visitor.health).toBe(100 - 3 * grade)
  }
})

it('[U09867] prioritizes working harvesters and switches buildings after ignition', () => {
  const { grid, unit, state } = scenario()
  Object.assign(unit, { ammunition: 10, tileX: 5, tileY: 5 })
  const worker = { type: 'harvester', harvesting: true, health: 50, tileX: 9, tileY: 5, owner: 'player2' }
  const building = { type: 'powerPlant', x: 6, y: 6, width: 2, height: 2, owner: 'player2', health: 100 }
  state.buildings = [building, { ...building, x: 10 }]
  const decide = now => assignZippoRaid(unit.owner, [unit, worker], state, grid, now)
  decide(1000)
  expect(unit.target).toBe(worker)
  worker.harvesting = false
  decide(2000)
  expect(unit.target).toBe(building)
  grid[7][7].fire = {}
  decide(3000)
  expect(unit.target).toBe(state.buildings[1])
})

it('[U09868] promotes an oil marker to a full carpet burn without duplicates', () => {
  const { state, grid, unit, point } = scenario()
  restoreOilTrails(state, grid, [{ x: 6, y: 5, litAt: null, expiresAt: 500 }])
  applyFlameCarpet(unit, [point(6, 5)], state, grid)
  state.simulationTime += 240
  updateZippoCombat(unit, state, grid)
  expect(state.oilTrails).toEqual([{ x: 6, y: 5, kind: 'carpet', litAt: 340, expiresAt: 20340 }])
})

it('[U09870] sweeps adjacent enemy footprints once while skipping friendly and burning buildings', () => {
  const { unit, state, grid } = scenario()
  state.partyStates = [{ partyId: unit.owner, aiActive: true }]
  function plant(x, owner) {
    const building = { x, y: 6, width: 2, height: 1, health: 100, type: 'powerPlant', owner }
    grid[6][x].building = grid[6][x + 1].building = building
    return building
  }
  unit.target = plant(5, 'player2')
  plant(1, unit.owner)
  plant(3, 'player2')
  plant(7, 'player2')
  grid[6][8].fire = {}
  updateZippoCombat(unit, state, grid)
  expect(unit.flareJet.cells).toEqual([{ x: 6, y: 6 }, { x: 3, y: 6 }])
  state.simulationTime += 400
  updateZippoCombat(unit, state, grid)
  expect(state.fires).toHaveLength(2)
  expect(grid[6][1].fire).toBeUndefined()
})

it('[U09871] covers the active ore patch and keeps distant ore outside the attack radius', () => {
  const { unit, state, grid } = scenario()
  unit.target = { type: 'harvester', health: 50, tileX: 9, x: TILE_SIZE * 9, y: TILE_SIZE * 5, harvesting: true }
  grid[5][10].ore = grid[6][10].ore = grid[4][9].ore = 1
  updateZippoCombat(unit, state, grid)
  expect(unit.flareJet.cells).toEqual([{ x: 9, y: 5 }, { x: 9, y: 4 }, { x: 10, y: 5 }])
})

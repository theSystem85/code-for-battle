import { describe, expect, it, vi } from 'vitest'
import { FIRE_EXTINGUISH_SECONDS, TILE_SIZE } from '../../src/config.js'
import { updateFireSystem } from '../../src/game/fireSystem.js'
import { getFireServiceTarget, findFireServiceDestination } from '../../src/input/fireEngineService.js'
import { OIL_TRAIL_LIMIT, OIL_GLOW_DELAY, OIL_GLOW_LIFETIME, OIL_TRAIL_LIFETIME, observeOilLeak, restoreOilTrails,
  updateOilTrailEffects, updateOilBurningUnit, readOilLeakState, activateOilTrailEffect, getOilTrailAt, suppressOilTrailEffect } from '../../src/game/oilTrails.js'
import { consumeUnitGas } from '../../src/game/movementHelpers.js'
import { renderOilTrails } from '../../src/rendering/oilTrailRenderer.js'

const world = () => ({ grid: Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => ({ type: 'land' }))), state: { simulationTime: 0 } })
const vehicle = () => ({ x: TILE_SIZE, y: TILE_SIZE, health: 100, maxHealth: 100, gas: 50, maxGas: 100 })
describe('Fictional oil trail status', () => {
  it('[U09660] creates marks only after damage roll, once per tile and drains twice the normal fuel', () => {
    const { grid, state } = world()
    const unit = vehicle()
    const random = vi.fn(() => 0)
    observeOilLeak(unit, state, grid, random)
    expect(random).not.toHaveBeenCalled()
    unit.health -= 5
    observeOilLeak(unit, state, grid, random)
    expect(random).toHaveBeenCalledTimes(1)
    expect(unit.oilLeakActive).toBe(true)
    observeOilLeak(unit, state, grid, random)
    expect(state.oilTrails).toHaveLength(1)
    unit.x += TILE_SIZE
    observeOilLeak(unit, state, grid, random)
    expect(state.oilTrails.map(t => [t.x, t.y])).toEqual([[1, 1], [2, 1]])
    consumeUnitGas(unit, 3)
    expect(unit.gas).toBe(44)
    unit.health = 100
    observeOilLeak(unit, state, grid, random)
    consumeUnitGas(unit, 3)
    expect(unit.gas).toBe(41)
    expect(unit.oilLeakActive).toBe(false)
  })
  it('[U09661] does not make air, naval or carried vehicles leak and honors a failed roll', () => {
    const { grid, state } = world()
    for (const flags of [{ isAirUnit: true }, { isNaval: true }, { embarkedOnId: 'v' }, {}]) {
      const unit = { ...vehicle(), ...flags }
      observeOilLeak(unit, state, grid, () => 1)
      unit.health = 50
      observeOilLeak(unit, state, grid, () => 1)
      expect(unit.oilLeakActive).not.toBe(true)
    }
    expect(state.oilTrails).toBeUndefined()
  })
  it('[U09662] lights only a stored tile and propagates the finite virtual status one step at a time', () => {
    const { grid, state } = world()
    const unit = vehicle()
    unit.oilLeakActive = true
    unit.health = 80
    for (let x = 1; x <= 3; x++) {
      unit.x = x * TILE_SIZE
      observeOilLeak(unit, state, grid)
    }
    grid[1][1].fire = {}
    state.simulationTime = 100
    updateOilTrailEffects(state, grid, [], 16)
    expect(state.oilTrails.map(x => x.litAt)).toEqual([100, null, null])
    expect(activateOilTrailEffect(state, grid, 7, 7)).toBe(false)
    state.simulationTime += OIL_GLOW_DELAY
    updateOilTrailEffects(state, grid, [], 16)
    expect(state.oilTrails.map(x => x.litAt)).toEqual([100, 450, null])
    state.simulationTime += OIL_GLOW_DELAY
    updateOilTrailEffects(state, grid, [unit], 1000)
    expect(unit.health).toBe(78)
    expect(state.oilTrails.map(x => x.litAt)).toEqual([100, 450, 800])
    state.simulationTime += OIL_GLOW_LIFETIME
    updateOilTrailEffects(state, grid, [], 16)
    expect(state.oilTrails).toHaveLength(0)
    expect(grid[1][2].type).toBe('land')
  })
  it('[U09673] a leaking game sprite acquires a finite visual HP status when the marker reaches its tile', () => {
    const { grid, state } = world()
    const unit = { ...vehicle(), oilLeakActive: true, health: 80 }
    observeOilLeak(unit, state, grid)
    activateOilTrailEffect(state, grid, 1, 1)
    updateOilTrailEffects(state, grid, [unit], 1000)
    expect(unit.oilBurningUntil).toBe(OIL_GLOW_LIFETIME)
    expect(unit.health).toBe(78)
    updateOilBurningUnit(unit, state, 1000)
    expect(unit.health).toBe(78)
    unit.x += TILE_SIZE
    updateOilBurningUnit(unit, state, 1000)
    expect(unit.health).toBe(76)
    state.simulationTime = OIL_GLOW_LIFETIME
    updateOilBurningUnit(unit, state, 1000)
    expect(unit.oilBurningUntil).toBe(0)
    expect(unit.health).toBe(76)
  })
  it('[U09663] caps the number of records and drops malformed, expired or water records on restore', () => {
    const { grid, state } = world()
    const unit = { ...vehicle(), oilLeakActive: true, health: 80 }
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) {
      unit.x = x * TILE_SIZE
      unit.y = y * TILE_SIZE
      observeOilLeak(unit, state, grid)
    }
    expect(state.oilTrails).toHaveLength(OIL_TRAIL_LIMIT)
    const snapshot = JSON.parse(JSON.stringify(state.oilTrails))
    const restored = { simulationTime: 2000 }
    restoreOilTrails(restored, grid, snapshot, 0)
    expect(restored.oilTrails).toHaveLength(OIL_TRAIL_LIMIT)
    expect(restored.oilTrails[0].expiresAt).toBe(2000 + OIL_TRAIL_LIFETIME)
    expect(readOilLeakState(unit)).toMatchObject({ oilLeakActive: true, oilLeakLastX: 19, oilLeakLastY: 19 })
    grid[19][19].type = 'water'
    restoreOilTrails(restored, grid, [null, { x: 19, y: 19, expiresAt: 5000 }, { x: -1, y: 0, expiresAt: 5000 }])
    expect(restored.oilTrails).toHaveLength(0)
  })
  it('[U09667] lets the existing water service remove unlit and lit markers and keeps the ordinary fire service priority', () => {
    const { grid, state } = world()
    const unit = { ...vehicle(), oilLeakActive: true, health: 80 }
    observeOilLeak(unit, state, grid)
    unit.x += TILE_SIZE
    observeOilLeak(unit, state, grid)
    activateOilTrailEffect(state, grid, 2, 1)
    const engine = { id: 'engine', type: 'fireEngine', health: 60, owner: 'player1', water: 10000, maxWater: 10000, x: TILE_SIZE, y: TILE_SIZE }
    const target = getFireServiceTarget(state, grid, 1, 1, 'player1', [engine])
    expect(target).toMatchObject({ oilTrailTarget: true, x: 1, y: 1 })
    expect(findFireServiceDestination(grid, target, engine, () => true, new Set())).toMatchObject({ x: 1, y: 1 })
    updateFireSystem([engine], state, grid, FIRE_EXTINGUISH_SECONDS * 1000)
    expect(engine.extinguishing).toEqual({ x: 1, y: 1 })
    expect(state.oilTrails).toHaveLength(1)
    updateFireSystem([engine], state, grid, FIRE_EXTINGUISH_SECONDS * 1000)
    expect(state.oilTrails).toHaveLength(0)
    expect(getFireServiceTarget(state, grid, 1, 1, 'player1', [engine])).toBeNull()
  })
  it('[U09812] keeps a unique restored marker and rejects an obsolete service reference', () => {
    const { grid, state } = world()
    state.simulationTime = 1000
    restoreOilTrails(state, grid, [{ x: 2, y: 1, litAt: null, expiresAt: 1500 }])
    const original = getOilTrailAt(state, 2, 1)
    state.simulationTime = 2000
    restoreOilTrails(state, grid, [
      { x: 2, y: 1, litAt: null, expiresAt: 1500 },
      { x: 2, y: 1, litAt: null, expiresAt: 1600 },
      { x: 3, y: 1, litAt: null, expiresAt: 1000 }
    ], 1000)
    expect(state.oilTrails).toHaveLength(1)
    expect(getOilTrailAt(state, 2, 1)).toMatchObject({ expiresAt: 2500 })
    expect(suppressOilTrailEffect(state, original, 1)).toBe(false)
    expect(state.oilTrails[0].suppression).toBeUndefined()
  })
  it('[U09810] excludes expired oil marks from the fire-service cursor and water debit before sweep', () => {
    const { grid, state } = world()
    restoreOilTrails(state, grid, [
      { x: 1, y: 1, litAt: null, expiresAt: 100 },
      { x: 2, y: 1, litAt: null, expiresAt: 2000 }
    ])
    const expired = state.oilTrails[0]
    const live = state.oilTrails[1]
    const engine = { id: 'engine', type: 'fireEngine', health: 60, owner: 'player1', water: 10000, maxWater: 10000, x: TILE_SIZE, y: TILE_SIZE }
    state.simulationTime = 100
    expect(getOilTrailAt(state, 1, 1)).toBeNull()
    expect(getFireServiceTarget(state, grid, 1, 1, 'player1', [engine])).toBeNull()
    expect(suppressOilTrailEffect(state, expired, 1)).toBe(false)
    expect(expired.suppression).toBeUndefined()
    updateFireSystem([engine], state, grid, 100)
    expect(engine.extinguishing).toEqual({ x: 2, y: 1 })
    expect(live.suppression).toBeGreaterThan(0)
    updateOilTrailEffects(state, grid, [], 100)
    expect(state.oilTrails).toEqual([live])
    state.simulationTime = live.expiresAt
    const water = engine.water
    updateFireSystem([engine], state, grid, 100)
    expect(engine.water).toBe(water)
    expect(engine.extinguishing).toBeNull()
  })
  it('[U09811] never draws an expired mark before the next simulation sweep', () => {
    const { grid, state } = world()
    restoreOilTrails(state, grid, [
      { x: 1, y: 1, litAt: null, expiresAt: 100 },
      { x: 2, y: 1, litAt: null, expiresAt: 101 }
    ])
    state.simulationTime = 100
    const ctx = { canvas: { width: 100, height: 100 }, save: vi.fn(), restore: vi.fn(), fillRect: vi.fn() }
    renderOilTrails(ctx, state, { x: 0, y: 0 })
    expect(ctx.fillRect).toHaveBeenCalledTimes(2)
  })
  it('[U09664] does not paint out of view or through fog and only uses small opaque stamps', () => {
    const { state } = world()
    state.shadowOfWarEnabled = true
    state.visibilityMap = [[], [{ visible: true }, { visible: false }]]
    state.oilTrails = [{ x: 0, y: 1, litAt: null }, { x: 1, y: 1, litAt: 0 }, { x: 10, y: 10, litAt: 0 }]
    const ctx = { canvas: { width: 100, height: 100 }, save: vi.fn(), restore: vi.fn(), fillRect: vi.fn() }
    renderOilTrails(ctx, state, { x: 0, y: 0 })
    expect(ctx.fillRect).toHaveBeenCalledTimes(2)
    expect(ctx.fillRect.mock.calls.every(([, , w, h]) => w <= 14 && h <= 8)).toBe(true)
  })
})

// IMP-69c026f4cdcc463fbd1549c9810fba19: ordinary service/refuelling clears the
// generic vehicle resource-leak status on a successful fuel replenishment.
// Focused fixtures use benign unarmed resource/service vehicles only
// (harvester, tanker truck) and ordinary service receipt transitions.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import '../setup.js'

// Silent test doubles: this suite never loads or plays game audio.
vi.mock('../../src/sound.js', async() => ({ ...await vi.importActual('../../src/sound.js'), playSound: vi.fn() }))
vi.mock('../../src/audio/serviceLoops.js', async() => ({ ...await vi.importActual('../../src/audio/serviceLoops.js'), requestRefuelPump: vi.fn() }))

// Same mock set as the existing tanker suite; config keeps all real values
// except the bounded service constants used below.
vi.mock('../../src/config.js', async() => {
  const actual = await vi.importActual('../../src/config.js')
  return {
    ...actual,
    TILE_SIZE: 32,
    GAS_REFILL_TIME: 10000,
    TANKER_SUPPLY_CAPACITY: 10000,
    SERVICE_DISCOVERY_RANGE: 10,
    SERVICE_SERVING_RANGE: 1.5
  }
})

vi.mock('../../src/performanceUtils.js', () => ({
  logPerformance: vi.fn(fn => fn)
}))

vi.mock('../../src/units.js', () => ({
  findPath: vi.fn()
}))

vi.mock('../../src/inputHandler.js', () => ({
  getUnitCommandsHandler: vi.fn(() => ({
    clearUtilityQueueState: () => {},
    advanceUtilityQueue: () => {},
    setUtilityQueue: () => {}
  }))
}))

vi.mock('../../src/game/unifiedMovement.js', () => ({
  stopUnitMovement: vi.fn()
}))

vi.mock('../../src/game/tankerTruckUtils.js', () => ({
  computeTankerKamikazeApproach: vi.fn(),
  clearTankerKamikazeState: vi.fn(),
  updateKamikazeTargetPoint: vi.fn(),
  detonateTankerTruck: vi.fn()
}))

// Workshop fixtures use the same isolated dependency set as the existing
// workshop suite.
vi.mock('../../src/utils.js', () => ({
  updateUnitSpeedModifier: vi.fn(),
  getUnitCost: vi.fn(() => 1000)
}))

vi.mock('../../src/gameState.js', () => ({
  gameState: { humanPlayer: 'player1', money: 10000, occupancyMap: [], factories: [], unitWrecks: [] }
}))

vi.mock('../../src/game/unitWreckManager.js', () => ({
  getWreckById: vi.fn(() => null),
  removeWreckById: vi.fn()
}))

import { observeOilLeak, clearOilLeakOnFuelService, readOilLeakState } from '../../src/game/oilTrails.js'
import { updateGasStationLogic } from '../../src/game/gasStationLogic.js'
import { updateTankerTruckLogic } from '../../src/game/tankerTruckLogic.js'
import { updateWorkshopLogic } from '../../src/game/workshopLogic.js'

const TILE = 32
const landGrid = () => Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => ({ type: 'land' })))

// Benign unarmed resource/service vehicle; no weapons, targeting or combat state.
function resourceVehicle(overrides = {}) {
  return {
    id: 'svc-1',
    type: 'harvester',
    owner: 'player1',
    x: TILE, y: TILE, tileX: 1, tileY: 1,
    health: 100, maxHealth: 100,
    gas: 50, maxGas: 100,
    ...overrides
  }
}

// Seed an existing ordinary service status and decorative mark directly;
// the service test does not exercise how a leak is produced.
function makeLeaking(unit, state) {
  unit.health = 95
  unit.oilLeakObservedHealth = 95
  unit.oilLeakActive = true
  unit.oilLeakIdleMs = 100
  unit.oilLeakSpillIndex = 1
  unit.oilLeakLastX = unit.tileX
  unit.oilLeakLastY = unit.tileY
  state.oilTrails ??= []
  state.oilTrails.push({ x: unit.tileX, y: unit.tileY, litAt: null, expiresAt: 5000 })
  return unit
}

function serviceState(overrides = {}) {
  return { simulationTime: 0, humanPlayer: 'player1', money: 500, factories: [], ...overrides }
}

// 3x3 station centred on pixel (368, 368); a unit parked there is in area.
const stationAt = (tileX = 10, tileY = 10) => ({
  id: 'station-1', type: 'gasStation', owner: 'player1',
  x: tileX, y: tileY, width: 3, height: 3, health: 100, maxHealth: 100
})
const parkedUnit = (overrides = {}) => resourceVehicle({ x: 352, y: 352, tileX: 11, tileY: 11, ...overrides })

function tankerServing(target, overrides = {}) {
  return {
    id: 't1', type: 'tankerTruck', owner: 1,
    x: target.x, y: target.y, tileX: target.tileX, tileY: target.tileY,
    health: 100, maxHealth: 100,
    supplyGas: 10000, maxSupplyGas: 10000,
    refuelTarget: target, refuelTimer: 0,
    ...overrides
  }
}

describe('ordinary refuelling clears the generic leak status', () => {
  let grid
  let state

  beforeEach(() => {
    grid = landGrid()
    state = serviceState()
  })

  it('[U09932] clears on the first successful gas-station delivery without HP, mark or status side effects', () => {
    const unit = makeLeaking(parkedUnit(), state, grid)
    unit.oilBurningUntil = 1234
    unit.needsEmergencyFuel = true
    unit.outOfGasPlayed = true
    const marks = [...state.oilTrails]
    expect(marks).toHaveLength(1)
    const health = unit.health
    const observed = unit.oilLeakObservedHealth

    updateGasStationLogic([unit], [stationAt()], state, 1000)

    expect(unit.oilLeakActive).toBe(false)
    expect(unit.gas).toBeGreaterThan(50)
    expect(unit.health).toBe(health)
    expect(unit.oilLeakObservedHealth).toBe(observed)
    expect(unit.oilBurningUntil).toBe(1234)
    expect(unit.needsEmergencyFuel).toBe(true)
    expect(unit.outOfGasPlayed).toBe(true)
    expect(unit.oilLeakLastX).toBe(null)
    expect(unit.oilLeakLastY).toBe(null)
    // Existing decorative marks are untouched by the service.
    expect(state.oilTrails).toEqual(marks)
  })

  it('[U09933] clears a leaking tanker truck when the station refills its supply cargo', () => {
    const unit = makeLeaking(parkedUnit({
      type: 'tankerTruck', gas: 100, maxSupplyGas: 10000, supplyGas: 4000
    }), state, grid)

    updateGasStationLogic([unit], [stationAt()], state, 1000)

    expect(unit.oilLeakActive).toBe(false)
    expect(unit.supplyGas).toBeGreaterThan(4000)
    expect(unit.health).toBe(95)
    expect(state.oilTrails).toHaveLength(1)
  })

  it('[U09934] does not clear without an actual transfer at the station', () => {
    // Full tank: the station has nothing to deliver.
    const full = makeLeaking(parkedUnit({ gas: 100 }), state, grid)
    updateGasStationLogic([full], [stationAt()], state, 1000)
    expect(full.oilLeakActive).toBe(true)

    // Outside the service area: no service receipt at all.
    const away = makeLeaking(resourceVehicle({ x: TILE * 18, y: TILE * 18, tileX: 18, tileY: 18 }), state, grid)
    updateGasStationLogic([away], [stationAt()], state, 1000)
    expect(away.oilLeakActive).toBe(true)
    expect(away.gas).toBe(50)

    // Zero-length frame: no positive transfer, so no clearance.
    const idle = makeLeaking(parkedUnit({ id: 'svc-2' }), state, grid)
    updateGasStationLogic([idle], [stationAt()], state, 0)
    expect(idle.oilLeakActive).toBe(true)
    expect(idle.gas).toBe(50)
  })

  it('[U09935] clears on the first successful tanker-truck delivery without HP, mark or status side effects', () => {
    const target = makeLeaking(resourceVehicle({
      owner: 1, x: 320, y: 320, tileX: 10, tileY: 10, gas: 10
    }), state, grid)
    target.oilBurningUntil = 4321
    const tanker = tankerServing(target)
    const marks = [...state.oilTrails]
    expect(marks).toHaveLength(1)
    const gameState = { mapGrid: grid, humanPlayer: 'player1', buildings: [], units: [] }

    updateTankerTruckLogic([tanker, target], gameState, 100)

    expect(target.oilLeakActive).toBe(false)
    expect(target.gas).toBeGreaterThan(10)
    expect(tanker.supplyGas).toBeLessThan(10000)
    expect(target.health).toBe(95)
    expect(target.oilLeakObservedHealth).toBe(95)
    expect(target.oilBurningUntil).toBe(4321)
    expect(target.oilLeakLastX).toBe(null)
    expect(target.oilLeakLastY).toBe(null)
    // Existing decorative marks are untouched by the service.
    expect(state.oilTrails).toEqual(marks)
  })

  it('[U09936] does not clear on a mere tanker assignment outside serving range', () => {
    const target = makeLeaking(resourceVehicle({
      owner: 1, x: 320, y: 320, tileX: 10, tileY: 10, gas: 10
    }), state, grid)
    // Assigned, but four tiles away: beyond the 1.5-tile serving range.
    const tanker = tankerServing(target, { x: 320 + 4 * TILE, y: 320, tileX: 14, tileY: 10 })
    const gameState = { mapGrid: grid, humanPlayer: 'player1', buildings: [], units: [] }

    updateTankerTruckLogic([tanker, target], gameState, 100)

    expect(tanker.refuelTarget).toBe(null)
    expect(target.gas).toBe(10)
    expect(tanker.supplyGas).toBe(10000)
    expect(target.oilLeakActive).toBe(true)
  })

  it('[U09937] does not clear when the tanker transfer fails for lack of supply', () => {
    const target = makeLeaking(resourceVehicle({
      owner: 1, x: 320, y: 320, tileX: 10, tileY: 10, gas: 10
    }), state, grid)
    const tanker = tankerServing(target, { supplyGas: 0 })
    const gameState = { mapGrid: grid, humanPlayer: 'player1', buildings: [], units: [] }

    updateTankerTruckLogic([tanker, target], gameState, 100)

    expect(tanker.refuelTarget).toBe(null)
    expect(target.gas).toBe(10)
    expect(target.oilLeakActive).toBe(true)
  })

  it('[U09938] keeps the shared helper a no-op without a positive leak status', () => {
    const unit = resourceVehicle()
    unit.oilLeakIdleMs = 250
    unit.oilLeakSpillIndex = 3
    const snapshot = { ...readOilLeakState(unit) }
    expect(clearOilLeakOnFuelService(unit)).toBe(false)
    expect(readOilLeakState(unit)).toEqual(snapshot)
    expect(clearOilLeakOnFuelService(null)).toBe(false)
    expect(clearOilLeakOnFuelService(undefined)).toBe(false)
  })

  it('[U09940] preserves the existing full-repair clearance', () => {
    const unit = makeLeaking(resourceVehicle(), state, grid)
    unit.health = unit.maxHealth
    observeOilLeak(unit, state, grid, () => 0)
    expect(unit.oilLeakActive).toBe(false)
    expect(unit.oilLeakLastX).toBe(null)
    expect(unit.oilLeakLastY).toBe(null)
  })

  it('[U09941] preserves the workshop repair service: healing to full still clears the leak', () => {
    const unit = makeLeaking(resourceVehicle({
      x: 4 * TILE, y: 5 * TILE, tileX: 4, tileY: 5, path: [], moveTarget: null
    }), state, grid)
    const workshop = {
      id: 'ws-1', type: 'vehicleWorkshop', owner: 'player1',
      x: 4, y: 5, width: 3, height: 3, health: 100, maxHealth: 100,
      repairSlots: [{ x: 4, y: 5, unit }],
      repairQueue: []
    }
    unit.repairingAtWorkshop = true
    unit.repairSlot = workshop.repairSlots[0]
    const marks = [...state.oilTrails]
    expect(marks).toHaveLength(1)

    // The ordinary workshop service heals the benign vehicle to full health...
    updateWorkshopLogic([unit], [workshop], grid, 1000)
    expect(unit.health).toBe(100)
    expect(unit.oilLeakActive).toBe(true)

    // ...and the existing repair clearance in the leak observation remains.
    observeOilLeak(unit, state, grid, () => 0)
    expect(unit.oilLeakActive).toBe(false)
    expect(state.oilTrails).toEqual(marks)
  })
})

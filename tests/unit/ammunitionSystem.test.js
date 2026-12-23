
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { updateAmmunitionSystem } from '../../src/game/ammunitionSystem.js'
import { gameState } from '../../src/gameState.js'
import { getServiceRadiusPixels } from '../../src/utils/serviceRadius.js'
import { playVisiblePositionalSound } from '../../src/audio/worldSound.js'

vi.mock('../../src/audio/worldSound.js', () => ({ playVisiblePositionalSound: vi.fn() }))

// Mock dependencies
vi.mock('../../src/config.js', async(importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    TILE_SIZE: 32,
    AMMO_RESUPPLY_TIME: 1000,
    AMMO_FACTORY_RANGE: 5,
    AMMO_TRUCK_RANGE: 3
  }
})

vi.mock('../../src/gameState.js', () => ({
  gameState: {
    playerPowerSupply: 100,
    enemyPowerSupply: 100
  }
}))

vi.mock('../../src/utils/serviceRadius.js', () => ({
  getServiceRadiusPixels: vi.fn(),
  ensureServiceRadius: vi.fn(),
  isServiceBuilding: vi.fn()
}))

vi.mock('../../src/performanceUtils.js', () => ({
  logPerformance: (fn) => fn
}))

describe('Ammunition System', () => {
  let units
  let buildings
  const TILE_SIZE = 32

  beforeEach(() => {
    vi.clearAllMocks()

    // Reset gameState
    gameState.playerPowerSupply = 100
    gameState.enemyPowerSupply = 100

    // Setup basic mock data
    units = []
    buildings = []

    // Default mock for getServiceRadiusPixels
    getServiceRadiusPixels.mockReturnValue(5 * TILE_SIZE)
  })

  it('[U07340] plays the reload clunk once at completion even when a distant truck resets the service flag', () => {
    const tank = { id: 'tank', type: 'tank', owner: 'player', health: 100, x: 32, y: 32,
      ammunition: 0, maxAmmunition: 100 }
    const truck = { id: 'near', type: 'ammunitionTruck', owner: 'player', health: 100, x: 0, y: 32,
      ammoCargo: 500, maxAmmoCargo: 500 }
    const distantTruck = { ...truck, id: 'far', x: 640 }
    const group = [tank, truck, distantTruck]

    for (let i = 0; i < 3; i++) updateAmmunitionSystem(group, [], gameState, 250)
    expect(tank.ammunition).toBe(75)
    expect(playVisiblePositionalSound).not.toHaveBeenCalled()

    updateAmmunitionSystem(group, [], gameState, 250)
    updateAmmunitionSystem(group, [], gameState, 250)
    expect(tank.ammunition).toBe(100)
    expect(playVisiblePositionalSound).toHaveBeenCalledExactlyOnceWith('ammoReloadClunk', 48, 48, 0.65, 'player')
  })

  it.each(['factory', 'truck'])('[U07120] refills mine storage from a nearby %s and respects capacity and cargo', sourceType => {
    const layer = { id: 'layer', type: 'mineLayer', owner: 'player', health: 100,
      x: 11 * TILE_SIZE, y: 11 * TILE_SIZE, tileX: 11, tileY: 11,
      mineCapacity: 20, remainingMines: 0, movement: { isMoving: false } }
    const factory = { id: 'factory', type: 'ammunitionFactory', owner: 'player', health: 100,
      x: 10, y: 10, width: 2, height: 2 }
    const truck = { id: 'truck', type: 'ammunitionTruck', owner: 'player', health: 100,
      x: 10 * TILE_SIZE, y: 11 * TILE_SIZE, ammoCargo: 5, maxAmmoCargo: 500 }
    const sources = sourceType === 'factory' ? [factory] : []
    const group = sourceType === 'factory' ? [layer] : [layer, truck]
    updateAmmunitionSystem(group, sources, gameState, 1000)
    expect(layer.remainingMines).toBe(sourceType === 'factory' ? 20 : 5)
    expect(layer.ammunition).toBeUndefined()
    if (sourceType === 'truck') expect(truck.ammoCargo).toBe(0)
  })

  it.each(['enemy', 'moving', 'out of range'])('[U07121] does not refill a mine layer that is %s', condition => {
    const layer = { id: 'layer', type: 'mineLayer', owner: condition === 'enemy' ? 'enemy' : 'player',
      health: 100, x: (condition === 'out of range' ? 90 : 11) * TILE_SIZE, y: 11 * TILE_SIZE,
      mineCapacity: 20, remainingMines: 0, movement: { isMoving: condition === 'moving' } }
    const factory = { type: 'ammunitionFactory', owner: 'player', health: 100, x: 10, y: 10, width: 2, height: 2 }
    updateAmmunitionSystem([layer], [factory], gameState, 1000)
    expect(layer.remainingMines).toBe(0)
  })

  describe('Resupply from factories', () => {
    it('[U00150] should resupply a stationary unit within range', () => {
      const factory = {
        id: 'factory1',
        type: 'ammunitionFactory',
        x: 10,
        y: 10,
        width: 2,
        height: 2,
        health: 100,
        owner: 'player'
      }
      buildings.push(factory)

      const unit = {
        id: 'unit1',
        x: 11 * TILE_SIZE,
        y: 11 * TILE_SIZE,
        type: 'tank',
        health: 100,
        maxAmmunition: 100,
        ammunition: 50,
        owner: 'player',
        movement: { isMoving: false }
      }
      units.push(unit)

      // Service radius large enough to cover unit
      getServiceRadiusPixels.mockReturnValue(10 * TILE_SIZE)

      updateAmmunitionSystem(units, buildings, gameState, 100) // 100ms delta

      expect(unit.resupplyingAmmo).toBe(true)
      expect(unit.ammunition).toBeGreaterThan(50)
      expect(unit.ammoRefillTimer).toBe(100)
    })

    it('[U00151] should NOT resupply a moving unit', () => {
      const factory = {
        id: 'factory1',
        type: 'ammunitionFactory',
        x: 10,
        y: 10,
        width: 2,
        height: 2,
        health: 100,
        owner: 'player'
      }
      buildings.push(factory)

      const unit = {
        id: 'unit1',
        x: 11 * TILE_SIZE,
        y: 11 * TILE_SIZE,
        type: 'tank',
        health: 100,
        maxAmmunition: 100,
        ammunition: 50,
        owner: 'player',
        movement: { isMoving: true }
      }
      units.push(unit)

      getServiceRadiusPixels.mockReturnValue(10 * TILE_SIZE)

      updateAmmunitionSystem(units, buildings, gameState, 100)

      expect(unit.resupplyingAmmo).toBeFalsy()
      expect(unit.ammunition).toBe(50)
    })

    it('[U00152] should NOT resupply a unit outside range', () => {
      const factory = {
        id: 'factory1',
        type: 'ammunitionFactory',
        x: 10,
        y: 10,
        width: 2,
        height: 2,
        health: 100,
        owner: 'player'
      }
      buildings.push(factory)

      const unit = {
        id: 'unit1',
        x: 50 * TILE_SIZE, // Far away
        y: 50 * TILE_SIZE,
        type: 'tank',
        health: 100,
        maxAmmunition: 100,
        ammunition: 50,
        owner: 'player',
        movement: { isMoving: false }
      }
      units.push(unit)

      getServiceRadiusPixels.mockReturnValue(5 * TILE_SIZE)

      updateAmmunitionSystem(units, buildings, gameState, 100)

      expect(unit.resupplyingAmmo).toBeFalsy()
      expect(unit.ammunition).toBe(50)
    })
  })

  describe('Power Penalty', () => {
    it('[U00153] should resupply slower when power is negative', () => {
      gameState.playerPowerSupply = -10

      const factory = {
        id: 'factory1',
        type: 'ammunitionFactory',
        x: 10,
        y: 10,
        width: 2,
        height: 2,
        health: 100,
        owner: 'player'
      }
      buildings.push(factory)

      const unit = {
        id: 'unit1',
        x: 11 * TILE_SIZE,
        y: 11 * TILE_SIZE,
        type: 'tank',
        health: 100,
        maxAmmunition: 100,
        ammunition: 50,
        owner: 'player',
        movement: { isMoving: false }
      }
      units.push(unit)

      getServiceRadiusPixels.mockReturnValue(10 * TILE_SIZE)

      // Calculate expected refill
      // Base rate = 100 / 1000 = 0.1 per ms
      // Penalty: 0.1 / 2 = 0.05 per ms
      // Delta = 100ms -> +5 ammo

      updateAmmunitionSystem(units, buildings, gameState, 100)

      expect(unit.resupplyingAmmo).toBe(true)
      // Initial 50 + 5 = 55
      expect(unit.ammunition).toBeCloseTo(55)
    })

    it('[U00154] should resupply at normal rate when power is positive', () => {
      gameState.playerPowerSupply = 10

      const factory = {
        id: 'factory1',
        type: 'ammunitionFactory',
        x: 10,
        y: 10,
        width: 2,
        height: 2,
        health: 100,
        owner: 'player'
      }
      buildings.push(factory)

      const unit = {
        id: 'unit1',
        x: 11 * TILE_SIZE,
        y: 11 * TILE_SIZE,
        type: 'tank',
        health: 100,
        maxAmmunition: 100,
        ammunition: 50,
        owner: 'player',
        movement: { isMoving: false }
      }
      units.push(unit)

      getServiceRadiusPixels.mockReturnValue(10 * TILE_SIZE)

      // Calculate expected refill
      // Base rate = 100 / 1000 = 0.1 per ms
      // No Penalty: 0.1 per ms
      // Delta = 100ms -> +10 ammo

      updateAmmunitionSystem(units, buildings, gameState, 100)

      expect(unit.resupplyingAmmo).toBe(true)
      // Initial 50 + 10 = 60
      expect(unit.ammunition).toBeCloseTo(60)
    })
  })

  describe('Resupply from trucks', () => {

    it('[U00155] reloads an ammunition truck from the factory service radius', () => {
      const factory = {
        id: 'factory1',
        type: 'ammunitionFactory',
        x: 10,
        y: 10,
        width: 3,
        height: 3,
        health: 100,
        owner: 'player'
      }
      buildings.push(factory)

      const truck = {
        id: 'truck1',
        type: 'ammunitionTruck',
        x: 16 * TILE_SIZE,
        y: 11 * TILE_SIZE,
        tileX: 16,
        tileY: 11,
        health: 100,
        maxAmmoCargo: 500,
        ammoCargo: 0,
        movement: { isMoving: false }
      }
      units.push(truck)

      getServiceRadiusPixels.mockImplementation(building => {
        if (building.id === 'factory1') {
          return 6 * TILE_SIZE
        }
        return 5 * TILE_SIZE
      })

      updateAmmunitionSystem(units, buildings, gameState, 1000)

      expect(truck.reloadingAmmo).toBe(true)
      expect(truck.ammoCargo).toBeGreaterThan(0)
      expect(truck.ammoReloadTimer).toBe(1000)
      expect(truck.ammoReloadTargetId).toBe('factory1')
    })
    it('[U00156] should resupply a unit from an ammo truck', () => {
      const truck = {
        id: 'truck1',
        type: 'ammunitionTruck',
        x: 10 * TILE_SIZE,
        y: 10 * TILE_SIZE,
        health: 100,
        maxAmmoCargo: 500,
        ammoCargo: 500,
        owner: 'player'
      }
      units.push(truck)

      const tank = {
        id: 'tank1',
        type: 'tank',
        x: 10 * TILE_SIZE, // Same location for simplicity
        y: 10 * TILE_SIZE,
        health: 100,
        maxAmmunition: 100,
        ammunition: 50,
        owner: 'player',
        movement: { isMoving: false }
      }
      units.push(tank)

      // Truck range is 3 tiles = 96 pixels
      // Distance is 0

      updateAmmunitionSystem(units, buildings, gameState, 100)

      expect(tank.resupplyingAmmo).toBe(true)
      expect(tank.ammunition).toBeGreaterThan(50)
      expect(truck.ammoCargo).toBeLessThan(500)
    })


    it('[U00157] should not resupply enemy or airborne units from an ammo truck', () => {
      const truck = {
        id: 'truck1',
        type: 'ammunitionTruck',
        x: 10 * TILE_SIZE,
        y: 10 * TILE_SIZE,
        health: 100,
        maxAmmoCargo: 500,
        ammoCargo: 500,
        owner: 'player1'
      }
      const enemyTank = {
        id: 'enemy1',
        type: 'tank',
        x: 10 * TILE_SIZE,
        y: 10 * TILE_SIZE,
        health: 100,
        maxAmmunition: 100,
        ammunition: 40,
        owner: 'player2',
        movement: { isMoving: false }
      }
      const airborneApache = {
        id: 'apache1',
        type: 'apache',
        x: 10 * TILE_SIZE,
        y: 10 * TILE_SIZE,
        health: 100,
        maxRocketAmmo: 12,
        rocketAmmo: 2,
        owner: 'player1',
        isAirUnit: true,
        flightState: 'airborne',
        movement: { isMoving: false }
      }
      units.push(truck, enemyTank, airborneApache)

      updateAmmunitionSystem(units, buildings, gameState, 100)

      expect(enemyTank.ammunition).toBe(40)
      expect(enemyTank.resupplyingAmmo).toBeFalsy()
      expect(airborneApache.rocketAmmo).toBe(2)
      expect(airborneApache.resupplyingAmmo).toBeFalsy()
      expect(truck.ammoCargo).toBe(500)
    })

    it('[U00158] should not resupply if truck has no cargo', () => {
      const truck = {
        id: 'truck1',
        type: 'ammunitionTruck',
        x: 10 * TILE_SIZE,
        y: 10 * TILE_SIZE,
        health: 100,
        maxAmmoCargo: 500,
        ammoCargo: 0,
        owner: 'player'
      }
      units.push(truck)

      const tank = {
        id: 'tank1',
        type: 'tank',
        x: 10 * TILE_SIZE,
        y: 10 * TILE_SIZE,
        health: 100,
        maxAmmunition: 100,
        ammunition: 50,
        owner: 'player',
        movement: { isMoving: false }
      }
      units.push(tank)

      updateAmmunitionSystem(units, buildings, gameState, 100)

      expect(tank.resupplyingAmmo).toBeFalsy()
      expect(tank.ammunition).toBe(50)
    })
  })

  describe('Reloading Ammo Trucks', () => {
    it('[U00159] should reload ammo truck at factory', () => {
      const factory = {
        id: 'factory1',
        type: 'ammunitionFactory',
        x: 10, // tiles
        y: 10, // tiles
        width: 2,
        height: 2,
        health: 100,
        owner: 'player'
      }
      buildings.push(factory)

      // Truck needs tileX/tileY or x/y that converts to tileX/tileY in range
      // Factory is at 10,10 to 11,11 range +5
      // Truck at 12,12 is within range
      const truck = {
        id: 'truck1',
        type: 'ammunitionTruck',
        x: 12 * TILE_SIZE,
        y: 12 * TILE_SIZE,
        tileX: 12,
        tileY: 12,
        health: 100,
        maxAmmoCargo: 500,
        ammoCargo: 100,
        movement: { isMoving: false },
        owner: 'player'
      }
      units.push(truck)

      // isUnitWithinBuildingRange uses coordinates
      // 12 - 10 = 2 distance each axis. sqrt(8) ~ 2.8 < 5

      updateAmmunitionSystem(units, buildings, gameState, 100)

      expect(truck.reloadingAmmo).toBe(true)
      expect(truck.ammoCargo).toBeGreaterThan(100)
      expect(truck.ammoReloadTargetId).toBe(factory.id)
    })
  })

  describe('Helicopter Logic', () => {
    it('[U00160] should resupply rockets for apache', () => {
      const factory = {
        id: 'factory1',
        type: 'ammunitionFactory',
        x: 10,
        y: 10,
        width: 2,
        height: 2,
        health: 100,
        owner: 'player'
      }
      buildings.push(factory)

      const heli = {
        id: 'heli1',
        type: 'apache',
        x: 11 * TILE_SIZE,
        y: 11 * TILE_SIZE,
        health: 100,
        maxRocketAmmo: 20,
        rocketAmmo: 5,
        flightState: 'grounded',
        movement: { isMoving: false },
        owner: 'player'
      }
      units.push(heli)

      getServiceRadiusPixels.mockReturnValue(10 * TILE_SIZE)

      updateAmmunitionSystem(units, buildings, gameState, 100)

      expect(heli.resupplyingAmmo).toBe(true)
      expect(heli.rocketAmmo).toBeGreaterThan(5)
    })
  })
})

it('[U09866] restores a depleted Zippo from truck cargo and factory service', () => {
  getServiceRadiusPixels.mockReturnValue(160)
  const tank = { id: 'zip', type: 'flareTank', x: 32, y: 32, owner: 'player1', health: 80, ammunition: 0, maxAmmunition: 12 }
  const truck = { ...tank, id: 'ammo', type: 'ammunitionTruck', ammoCargo: 20, maxAmmoCargo: 20 }
  updateAmmunitionSystem([truck, tank], [], gameState, 1000)
  expect([tank.ammunition, truck.ammoCargo]).toEqual([12, 8])
  tank.ammunition = 0
  updateAmmunitionSystem([tank], [{ type: 'ammunitionFactory', owner: 'player1', health: 200, x: 1, y: 1, width: 2, height: 2 }], gameState, 1000)
  expect(tank.ammunition).toBe(12)
})

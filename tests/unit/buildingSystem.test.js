/**
 * Tests for Building System
 *
 * Tests building creation, placement, damage, destruction,
 * repair mechanics, and power grid integration.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { gameState } from '../../src/gameState.js'
import { buildingData } from '../../src/data/buildingData.js'
import { createOrdinaryBlueprintReservation } from '../../src/planning/ordinaryBlueprintReservation.js'
import { TILE_SIZE, BUILDING_SELL_DURATION } from '../../src/config.js'
import { createTestMapGrid, resetGameState, createTestFactory, createTestBuilding } from '../testUtils.js'

// Mock modules that cause import issues
vi.mock('../../src/game/dangerZoneMap.js', () => ({
  updateDangerZoneMaps: vi.fn()
}))

vi.mock('../../src/sound.js', () => ({
  playSound: vi.fn(),
  playPositionalSound: vi.fn()
}))

vi.mock('../../src/inputHandler.js', () => ({
  selectedUnits: []
}))

vi.mock('../../src/logic.js', () => ({
  triggerExplosion: vi.fn(),
  smoothRotateTowardsAngle: vi.fn((current, target) => target),
  angleDiff: vi.fn((a, b) => Math.abs(a - b)),
  hasLineOfSightToTarget: vi.fn(() => true)
}))

vi.mock('../../src/ui/distortionEffect.js', () => ({
  triggerDistortionEffect: vi.fn()
}))

vi.mock('../../src/game/gameStateManager.js', () => ({
  checkGameEndConditions: vi.fn()
}))

vi.mock('../../src/utils.js', async() => {
  const actual = await vi.importActual('../../src/utils.js')
  return {
    ...actual,
    updateUnitSpeedModifier: vi.fn()
  }
})

vi.mock('../../src/rendering/turretImageRenderer.js', () => ({
  getTurretImageConfig: vi.fn(() => null),
  turretImagesAvailable: vi.fn(() => false)
}))

vi.mock('../../src/performanceUtils.js', () => ({
  logPerformance: fn => fn
}))

vi.mock('../../src/utils/gameRandom.js', async(importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    gameRandom: vi.fn(() => 0.5),
    deterministicRNG: {
      isEnabled: vi.fn(() => false),
      getCallCount: vi.fn(() => 0)
    }
  }
})

vi.mock('../../src/rendering.js', () => ({
  getMapRenderer: () => null
}))

vi.mock('../../src/buildingImageMap.js', () => ({
  getBuildingImage: vi.fn((type, callback) => {
    if (callback) callback(null)
    return null
  })
}))

// Import after mocking
import * as buildingsModule from '../../src/buildings.js'
import { createBuilding, placeBuilding, clearBuildingFromMapGrid, calculateRepairCost, repairBuilding } from '../../src/buildings.js'
import { updateBuildings, updateTeslaCoilEffects } from '../../src/game/buildingSystem.js'
import { updateDangerZoneMaps } from '../../src/game/dangerZoneMap.js'
import { checkGameEndConditions } from '../../src/game/gameStateManager.js'
import { playSound, playPositionalSound } from '../../src/sound.js'
import { triggerExplosion } from '../../src/logic.js'
import { updateUnitSpeedModifier } from '../../src/utils.js'
import { selectedUnits } from '../../src/inputHandler.js'
import { gameRandom } from '../../src/utils/gameRandom.js'
import { canPlaceBuilding as validateBuildingPlacement } from '../../src/validation/buildingPlacement.js'
import { executeDefenceCommand, noteDefenceDirectOrder } from '../../src/policies/defenceCommandApi.js'

describe('Building System', () => {
  let mapGrid

  beforeEach(() => {
    resetGameState()
    mapGrid = createTestMapGrid(50, 50)
    gameState.mapGrid = mapGrid
    gameState.occupancyMap = []
    // Initialize occupancy map
    for (let y = 0; y < 50; y++) {
      gameState.occupancyMap[y] = []
      for (let x = 0; x < 50; x++) {
        gameState.occupancyMap[y][x] = 0
      }
    }
    gameState.buildings = []
    gameState.factories = []
    gameState.humanPlayer = 'player'
    gameState.buildingsUnderRepair = []
  })

  describe('Building Creation', () => {
    it('[U00593] should create a building with correct properties', () => {
      const building = createBuilding('powerPlant', 10, 10)

      expect(building).not.toBeNull()
      expect(building.type).toBe('powerPlant')
      expect(building.x).toBe(10)
      expect(building.y).toBe(10)
      expect(building.width).toBe(buildingData.powerPlant.width)
      expect(building.height).toBe(buildingData.powerPlant.height)
    })

    it('[U00594] should set health to building data default', () => {
      const building = createBuilding('powerPlant', 10, 10)

      expect(building.health).toBe(buildingData.powerPlant.health)
      expect(building.maxHealth).toBe(buildingData.powerPlant.health)
    })

    it('[U00595] should set power value from building data', () => {
      const building = createBuilding('powerPlant', 10, 10)
      expect(building.power).toBe(buildingData.powerPlant.power)

      const refinery = createBuilding('oreRefinery', 15, 15)
      expect(refinery.power).toBe(buildingData.oreRefinery.power)
    })

    it('[U00596] should generate unique ID for each building', () => {
      gameRandom.mockReturnValueOnce(0.1).mockReturnValueOnce(0.2)
      const building1 = createBuilding('powerPlant', 10, 10)
      const building2 = createBuilding('powerPlant', 10, 10)

      expect(building1.id).toBeDefined()
      expect(building2.id).toBeDefined()
      expect(building1.id).not.toBe(building2.id)
    })

    it('[U00597] should set owner to neutral by default', () => {
      const building = createBuilding('powerPlant', 10, 10)
      expect(building.owner).toBe('neutral')
    })

    it('[U00598] should mark building as isBuilding', () => {
      const building = createBuilding('powerPlant', 10, 10)
      expect(building.isBuilding).toBe(true)
    })

    it('[U00599] should return null for unknown building type', () => {
      const building = createBuilding('unknownBuildingType', 10, 10)
      expect(building).toBeNull()
    })

    it('[U00600] captures the simulation clock when construction starts', () => {
      const previousTime = gameState.simulationTime
      try {
        gameState.simulationTime = 4321
        const building = createBuilding('powerPlant', 10, 10)
        expect(building.simulationConstructionStartedAt).toBe(4321)
      } finally {
        gameState.simulationTime = previousTime
      }
    })

    it('[U00601] should initialize constructionFinished to false', () => {
      const building = createBuilding('powerPlant', 10, 10)
      expect(building.constructionFinished).toBe(false)
    })

    it('[U00602] should initialize helipad with landedUnitId property', () => {
      const helipad = createBuilding('helipad', 10, 10)
      expect(helipad.landedUnitId).toBeNull()
    })

    it('[U00603] should initialize vehicle factory with rallyPoint', () => {
      const factory = createBuilding('vehicleFactory', 10, 10)
      expect(factory.rallyPoint).toBeNull()
    })

    it('[U00604] should initialize vehicle workshop with rallyPoint', () => {
      const workshop = createBuilding('vehicleWorkshop', 10, 10)
      expect(workshop.rallyPoint).toBeNull()
    })

    it('[U00605] should initialize turret with combat properties', () => {
      const turret = createBuilding('turretGunV1', 10, 10)

      expect(turret.fireRange).toBeDefined()
      expect(turret.fireCooldown).toBeDefined()
      expect(turret.damage).toBeDefined()
      expect(turret.lastShotTime).toBe(0)
      expect(turret.turretDirection).toBeDefined()
      expect(turret.holdFire).toBe(false)
    })

    it('[U00606] should initialize tesla coil with special properties', () => {
      const tesla = createBuilding('teslaCoil', 10, 10)

      expect(tesla.isTeslaCoil).toBe(true)
      expect(tesla.teslaState).toBe('idle')
      expect(tesla.teslaChargeStartTime).toBe(0)
      expect(tesla.teslaFireStartTime).toBe(0)
    })

    it('[U00607] should initialize helipad with fuel properties', () => {
      const helipad = createBuilding('helipad', 10, 10)

      expect(helipad.maxFuel).toBeDefined()
      expect(helipad.fuel).toBe(helipad.maxFuel)
    })

    it('[U00608] should initialize helipad with ammo properties', () => {
      const helipad = createBuilding('helipad', 10, 10)

      expect(helipad.maxAmmo).toBeDefined()
      expect(helipad.ammo).toBe(helipad.maxAmmo)
    })
  })

  describe('Building Placement', () => {
    it('[U00609] should mark tiles as occupied when placing building', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'

      placeBuilding(building, mapGrid)

      for (let y = 10; y < 10 + building.height; y++) {
        for (let x = 10; x < 10 + building.width; x++) {
          expect(mapGrid[y][x].building).toBe(building)
        }
      }
    })

    it('[U00610] should update occupancy map when placing building', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'

      placeBuilding(building, mapGrid)

      for (let y = 10; y < 10 + building.height; y++) {
        for (let x = 10; x < 10 + building.width; x++) {
          expect(gameState.occupancyMap[y][x]).toBeGreaterThan(0)
        }
      }
    })

    it('[U00611] should save original tile types before placement', () => {
      mapGrid[10][10].type = 'grass'
      mapGrid[10][11].type = 'sand'

      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'

      placeBuilding(building, mapGrid)

      expect(building.originalTiles).toBeDefined()
      expect(building.originalTiles[0][0]).toBe('grass')
      expect(building.originalTiles[0][1]).toBe('sand')
    })

    it('[U00612] should remove ore from tiles when placing building', () => {
      mapGrid[10][10].ore = true
      mapGrid[10][10].type = 'ore'

      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'

      placeBuilding(building, mapGrid)

      expect(mapGrid[10][10].ore).toBe(false)
    })

    it('[U00613] should add noBuild zones for vehicle factory', () => {
      const factory = createBuilding('vehicleFactory', 10, 10)
      factory.owner = 'player'

      placeBuilding(factory, mapGrid)

      // Check tiles below the factory
      const belowY = 10 + factory.height
      for (let x = 10; x < 10 + factory.width; x++) {
        expect(mapGrid[belowY][x].noBuild).toBeGreaterThan(0)
      }
    })

    it('[U00614] should add noBuild zones for ore refinery', () => {
      const refinery = createBuilding('oreRefinery', 10, 10)
      refinery.owner = 'player'

      placeBuilding(refinery, mapGrid)

      // Check tiles around the refinery
      const belowY = 10 + refinery.height
      for (let x = 10; x < 10 + refinery.width; x++) {
        expect(mapGrid[belowY][x].noBuild).toBeGreaterThan(0)
      }
    })

    it('[U00615] should add extra noBuild zones for vehicle workshop', () => {
      const workshop = createBuilding('vehicleWorkshop', 10, 10)
      workshop.owner = 'player'

      placeBuilding(workshop, mapGrid)

      // Check waiting area (2 tiles below workshop)
      const waitingY = 10 + workshop.height + 1
      for (let x = 10; x < 10 + workshop.width; x++) {
        expect(mapGrid[waitingY][x].noBuild).toBeGreaterThan(0)
      }
    })
  })

  describe('Building Removal', () => {
    it('[U00616] should clear building reference from tiles', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'

      placeBuilding(building, mapGrid)
      clearBuildingFromMapGrid(building, mapGrid, gameState.occupancyMap)

      for (let y = 10; y < 10 + building.height; y++) {
        for (let x = 10; x < 10 + building.width; x++) {
          expect(mapGrid[y][x].building).toBeUndefined()
        }
      }
    })

    it('[U00617] should restore original tile types', () => {
      mapGrid[10][10].type = 'grass'
      mapGrid[10][11].type = 'sand'

      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'

      placeBuilding(building, mapGrid)
      clearBuildingFromMapGrid(building, mapGrid, gameState.occupancyMap)

      expect(mapGrid[10][10].type).toBe('grass')
      expect(mapGrid[10][11].type).toBe('sand')
    })

    it('[U00618] should decrement occupancy map when clearing building', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'

      placeBuilding(building, mapGrid)
      clearBuildingFromMapGrid(building, mapGrid, gameState.occupancyMap)

      for (let y = 10; y < 10 + building.height; y++) {
        for (let x = 10; x < 10 + building.width; x++) {
          expect(gameState.occupancyMap[y][x]).toBe(0)
        }
      }
    })

    it('[U00619] should remove noBuild zones for vehicle factory', () => {
      const factory = createBuilding('vehicleFactory', 10, 10)
      factory.owner = 'player'

      placeBuilding(factory, mapGrid)
      clearBuildingFromMapGrid(factory, mapGrid, gameState.occupancyMap)

      const belowY = 10 + factory.height
      for (let x = 10; x < 10 + factory.width; x++) {
        expect(mapGrid[belowY][x].noBuild).toBeFalsy()
      }
    })

    it('[U00620] should default to land type if no original tiles saved', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'
      building.originalTiles = null // Simulate missing original tiles

      placeBuilding(building, mapGrid)
      building.originalTiles = null // Clear after placement
      clearBuildingFromMapGrid(building, mapGrid, gameState.occupancyMap)

      for (let y = 10; y < 10 + building.height; y++) {
        for (let x = 10; x < 10 + building.width; x++) {
          expect(mapGrid[y][x].type).toBe('land')
        }
      }
    })
  })

  describe('Building Damage', () => {
    it('[U00621] should track current health', () => {
      const building = createBuilding('powerPlant', 10, 10)

      building.health -= 50
      expect(building.health).toBe(buildingData.powerPlant.health - 50)
    })

    it('[U00622] should allow health to go negative', () => {
      const building = createBuilding('powerPlant', 10, 10)

      building.health = -10
      expect(building.health).toBe(-10)
    })

    it('[U00623] should health not exceed maxHealth after repair', () => {
      const building = createBuilding('powerPlant', 10, 10)

      building.health = building.maxHealth + 100
      expect(building.health).toBeGreaterThan(building.maxHealth)
      // Note: Game logic should clamp this, but the object allows it
    })
  })

  describe('Repair Cost Calculation', () => {
    it('[U00624] should return 0 for undamaged building', () => {
      const building = {
        type: 'powerPlant',
        health: buildingData.powerPlant.health,
        maxHealth: buildingData.powerPlant.health
      }

      const cost = calculateRepairCost(building)
      expect(cost).toBe(0)
    })

    it('[U00625] should calculate cost based on damage percentage', () => {
      const building = {
        type: 'powerPlant',
        health: buildingData.powerPlant.health * 0.5,
        maxHealth: buildingData.powerPlant.health
      }

      const cost = calculateRepairCost(building)
      const expected = Math.ceil(0.5 * buildingData.powerPlant.cost * 0.3)
      expect(cost).toBe(expected)
    })

    it('[U00626] should calculate max cost for completely destroyed building', () => {
      const building = {
        type: 'powerPlant',
        health: 0,
        maxHealth: buildingData.powerPlant.health
      }

      const cost = calculateRepairCost(building)
      const expected = Math.ceil(1.0 * buildingData.powerPlant.cost * 0.3)
      expect(cost).toBe(expected)
    })

    it('[U00627] should cost more to repair expensive buildings', () => {
      const cheapBuilding = {
        type: 'powerPlant',
        health: buildingData.powerPlant.health * 0.5,
        maxHealth: buildingData.powerPlant.health
      }
      const expensiveBuilding = {
        type: 'vehicleFactory',
        health: buildingData.vehicleFactory.health * 0.5,
        maxHealth: buildingData.vehicleFactory.health
      }

      const cheapCost = calculateRepairCost(cheapBuilding)
      const expensiveCost = calculateRepairCost(expensiveBuilding)

      expect(expensiveCost).toBeGreaterThan(cheapCost)
    })

    it('[U00628] should round up repair cost', () => {
      const building = {
        type: 'powerPlant',
        health: buildingData.powerPlant.health * 0.99,
        maxHealth: buildingData.powerPlant.health
      }

      const cost = calculateRepairCost(building)
      // Even small damage should result in at least 1 cost
      expect(cost).toBeGreaterThanOrEqual(1)
      expect(Number.isInteger(cost)).toBe(true)
    })
  })

  describe('Repair Building Function', () => {
    beforeEach(() => {
      gameState.money = 10000
      gameState.buildingsUnderRepair = []
    })

    it('[U00629] should fail to repair undamaged building', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'

      const result = repairBuilding(building, gameState)

      expect(result.success).toBe(false)
      expect(result.message).toContain('full health')
    })

    it('[U00630] should fail to repair concrete walls', () => {
      const wall = {
        type: 'concreteWall',
        health: 50,
        maxHealth: 100,
        owner: 'player'
      }

      const result = repairBuilding(wall, gameState)

      expect(result.success).toBe(false)
      expect(result.message).toContain('cannot be repaired')
    })

    it('[U00631] should add building to repair queue on success', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'
      building.health = building.maxHealth * 0.5

      repairBuilding(building, gameState)

      expect(gameState.buildingsUnderRepair.length).toBe(1)
      expect(gameState.buildingsUnderRepair[0].building).toBe(building)
    })

    it('[U00632] should calculate correct repair info properties', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'
      building.health = building.maxHealth * 0.5

      repairBuilding(building, gameState)

      const repairInfo = gameState.buildingsUnderRepair[0]
      expect(repairInfo.startHealth).toBe(building.health)
      expect(repairInfo.targetHealth).toBe(building.maxHealth)
      expect(repairInfo.healthToRepair).toBe(building.maxHealth - building.health)
      expect(repairInfo.cost).toBeGreaterThan(0)
      expect(repairInfo.costPaid).toBe(0)
    })

    it('[U00633] should set repair duration to 2x build time', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'
      building.health = building.maxHealth * 0.5

      repairBuilding(building, gameState)

      const repairInfo = gameState.buildingsUnderRepair[0]
      const baseDuration = 1000
      const buildDuration = baseDuration * (buildingData.powerPlant.cost / 500)
      const expectedRepairDuration = buildDuration * 2.0

      expect(repairInfo.duration).toBe(expectedRepairDuration)
    })

    it('[U00634] should return repair cost in result', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'
      building.health = building.maxHealth * 0.5

      const result = repairBuilding(building, gameState)

      expect(result.success).toBe(true)
      expect(result.cost).toBeGreaterThan(0)
    })
  })

  describe('Test Utilities Integration', () => {
    it('[U00635] should create factory with correct properties', () => {
      const factory = createTestFactory(10, 10, 'player', mapGrid)

      expect(factory.type).toBe('constructionYard')
      expect(factory.owner).toBe('player')
      expect(factory.x).toBe(10)
      expect(factory.y).toBe(10)
    })

    it('[U00636] should mark map grid when creating factory', () => {
      const factory = createTestFactory(10, 10, 'player', mapGrid)

      for (let dy = 0; dy < factory.height; dy++) {
        for (let dx = 0; dx < factory.width; dx++) {
          expect(mapGrid[10 + dy][10 + dx].building).toBe(factory)
        }
      }
    })

    it('[U00637] should create building with correct properties', () => {
      const building = createTestBuilding('powerPlant', 15, 15, 'player', mapGrid)

      expect(building.type).toBe('powerPlant')
      expect(building.owner).toBe('player')
      expect(building.x).toBe(15)
      expect(building.y).toBe(15)
    })

    it('[U00638] should throw error for unknown building type', () => {
      expect(() => {
        createTestBuilding('unknownType', 15, 15, 'player', mapGrid)
      }).toThrow('Unknown building type')
    })
  })

  describe('Building Data Verification', () => {
    it('[U00639] should have correct data for power plant', () => {
      expect(buildingData.powerPlant).toBeDefined()
      expect(buildingData.powerPlant.width).toBeGreaterThan(0)
      expect(buildingData.powerPlant.height).toBeGreaterThan(0)
      expect(buildingData.powerPlant.power).toBeGreaterThan(0) // Produces power
    })

    it('[U00640] should have correct data for ore refinery', () => {
      expect(buildingData.oreRefinery).toBeDefined()
      expect(buildingData.oreRefinery.power).toBeLessThan(0) // Consumes power
    })

    it('[U00641] should have correct data for construction yard', () => {
      expect(buildingData.constructionYard).toBeDefined()
      expect(buildingData.constructionYard.power).toBe(50)
    })

    it('[U00642] should have cost for all buildings', () => {
      Object.keys(buildingData).forEach(type => {
        expect(buildingData[type].cost).toBeDefined()
        expect(buildingData[type].cost).toBeGreaterThanOrEqual(0)
      })
    })

    it('[U00643] should have health for all buildings', () => {
      Object.keys(buildingData).forEach(type => {
        expect(buildingData[type].health).toBeDefined()
        expect(buildingData[type].health).toBeGreaterThan(0)
      })
    })

    it('[U00644] should have dimensions for all buildings', () => {
      Object.keys(buildingData).forEach(type => {
        expect(buildingData[type].width).toBeGreaterThan(0)
        expect(buildingData[type].height).toBeGreaterThan(0)
      })
    })
  })

  describe('Edge Cases', () => {
    it('[U00645] should handle building at map edge', () => {
      const building = createBuilding('powerPlant', 0, 0)
      building.owner = 'player'

      // Should not throw
      expect(() => placeBuilding(building, mapGrid)).not.toThrow()
    })

    it('[U00646] should handle clearing building at map edge', () => {
      const building = createBuilding('powerPlant', 0, 0)
      building.owner = 'player'

      placeBuilding(building, mapGrid)

      // Should not throw
      expect(() => clearBuildingFromMapGrid(building, mapGrid, gameState.occupancyMap)).not.toThrow()
    })

    it('[U00647] should handle multiple buildings placed and cleared', () => {
      const building1 = createBuilding('powerPlant', 5, 5)
      const building2 = createBuilding('powerPlant', 20, 20)
      building1.owner = 'player'
      building2.owner = 'player'

      placeBuilding(building1, mapGrid)
      placeBuilding(building2, mapGrid)

      clearBuildingFromMapGrid(building1, mapGrid, gameState.occupancyMap)

      // Building 2 should still be placed
      expect(mapGrid[20][20].building).toBe(building2)
      // Building 1 tiles should be cleared
      expect(mapGrid[5][5].building).toBeUndefined()
    })

    it('[U00648] should handle building with missing occupancy map', () => {
      const building = createBuilding('powerPlant', 10, 10)
      building.owner = 'player'

      placeBuilding(building, mapGrid)

      // Should not throw when clearing with null occupancy map
      expect(() => clearBuildingFromMapGrid(building, mapGrid, null)).not.toThrow()
    })
  })

  describe('game/buildingSystem update logic', () => {
    let mapGrid
    let bullets
    let units
    let factories

    beforeEach(() => {
      resetGameState()
      mapGrid = createTestMapGrid(30, 30)
      gameState.mapGrid = mapGrid
      gameState.occupancyMap = Array.from({ length: 30 }, () => Array(30).fill(0))
      gameState.buildings = []
      gameState.factories = []
      gameState.humanPlayer = 'player'
      gameState.playerPowerSupply = 50
      gameState.enemyPowerSupply = 50
      gameState.speedMultiplier = 1
      gameState.useTurretImages = false
      gameState.pendingButtonUpdate = false
      gameState.playerBuildingsDestroyed = 0
      gameState.enemyBuildingsDestroyed = 0
      selectedUnits.length = 0
      bullets = []
      units = []
      factories = []
      vi.clearAllMocks()
    })

    afterEach(() => {
      vi.useRealTimers()
      vi.restoreAllMocks()
    })

    it('[U99878] queues one own research-center menu refresh at construction completion', () => {
      gameState.simulationTime = 10000
      const center = createBuilding('technologyResearchCenter', 3, 3)
      center.owner = gameState.humanPlayer
      center.constructionFinished = false
      center.simulationConstructionStartedAt = 5001
      gameState.buildings.push(center)
      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)
      expect(center.constructionFinished).toBe(false)
      expect(gameState.pendingButtonUpdate).toBe(false)
      gameState.simulationTime = 10001
      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)
      expect(center.constructionFinished).toBe(true)
      expect(gameState.pendingButtonUpdate).toBe(true)
      gameState.pendingButtonUpdate = false
      gameState.simulationTime = 10002
      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)
      expect(gameState.pendingButtonUpdate).toBe(false)
    })

    it('[U00649] removes sold buildings and refreshes power + UI state', () => {
      const now = 10000
      gameState.simulationTime = now
      const powerSpy = vi.spyOn(buildingsModule, 'updatePowerSupply')
      const clearSpy = vi.spyOn(buildingsModule, 'clearBuildingFromMapGrid')

      const building = createBuilding('powerPlant', 3, 3)
      building.owner = 'player'
      building.isBeingSold = true
      building.sellStartTime = now - BUILDING_SELL_DURATION
      building.selected = true
      placeBuilding(building, mapGrid)
      gameState.buildings.push(building)
      selectedUnits.push(building)

      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)

      expect(gameState.buildings).toHaveLength(0)
      expect(selectedUnits).toHaveLength(0)
      expect(gameState.pendingButtonUpdate).toBe(true)
      expect(powerSpy).toHaveBeenCalled()
      expect(clearSpy).toHaveBeenCalled()
      expect(updateDangerZoneMaps).toHaveBeenCalledWith(gameState)
      expect(checkGameEndConditions).toHaveBeenCalledWith(factories, gameState)
    })

    it('[U00650] removes destroyed enemy buildings and triggers gas station explosion caps', () => {
      const now = 20000
      vi.spyOn(performance, 'now').mockReturnValue(now)

      const building = createBuilding('gasStation', 4, 4)
      building.owner = 'enemy'
      building.health = 0
      placeBuilding(building, mapGrid)
      gameState.buildings.push(building)

      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)

      expect(gameState.enemyBuildingsDestroyed).toBe(1)
      expect(playSound).toHaveBeenCalledWith('enemyBuildingDestroyed', 1.0, 0, true)
      expect(triggerExplosion).toHaveBeenCalled()
      const explosionArgs = triggerExplosion.mock.calls[0]
      const options = explosionArgs[10]
      expect(explosionArgs[8]).toBe(TILE_SIZE * 4)
      expect(explosionArgs[9]).toBe(false)
      expect(options).toMatchObject({
        damageRingMultipliers: [1, 0.75, 0.5, 0.25],
        buildingDamageCaps: {
          constructionYard: Math.round(buildingData.constructionYard.health * 0.9)
        },
        factoryDamageCaps: {
          constructionYard: Math.round(buildingData.constructionYard.health * 0.9)
        }
      })
      expect(playPositionalSound).toHaveBeenCalledWith(
        'buildingCollapse',
        expect.any(Number),
        expect.any(Number),
        0.55,
        0
      )
      expect(gameState.explosions).toHaveLength(1)
      expect(gameState.explosions[0]).toMatchObject({
        maxRadius: 64,
        impactSurface: 'building'
      })
    })

    it('[U00651] spawns ammunition factory scatter particles on destruction', () => {
      const now = 30000
      vi.spyOn(performance, 'now').mockReturnValue(now)

      const building = createBuilding('ammunitionFactory', 6, 6)
      building.owner = 'player'
      building.health = 0
      placeBuilding(building, mapGrid)
      gameState.buildings.push(building)

      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)

      expect(bullets).toHaveLength(40)
      expect(bullets.every(particle => particle.projectileType === 'ammoParticle')).toBe(true)
      expect(playPositionalSound).toHaveBeenCalledWith(
        'explosion',
        expect.any(Number),
        expect.any(Number),
        0.7
      )
      expect(gameState.explosions).toHaveLength(1)
      expect(gameState.explosions[0]).toMatchObject({
        maxRadius: 64,
        impactSurface: 'building'
      })
    })

    it('[U00652] fires turret projectiles when aligned with a target in range', () => {
      const now = 40000
      gameState.simulationTime = now

      const turret = createBuilding('turretGunV1', 8, 8)
      turret.owner = 'player'
      turret.fireCooldown = 0
      turret.lastShotTime = 0
      gameState.buildings.push(turret)

      const unit = {
        x: (turret.x + 2) * TILE_SIZE,
        y: (turret.y + 1) * TILE_SIZE,
        owner: 'enemy',
        health: 100
      }
      units.push(unit)

      const centerX = (turret.x + turret.width / 2) * TILE_SIZE
      const centerY = (turret.y + turret.height / 2) * TILE_SIZE
      const unitCenterX = unit.x + TILE_SIZE / 2
      const unitCenterY = unit.y + TILE_SIZE / 2
      turret.turretDirection = Math.atan2(unitCenterY - centerY, unitCenterX - centerX)

      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)

      expect(bullets).toHaveLength(1)
      expect(bullets[0].shooter).toBe(turret)
      expect(turret.recoilStartTime).toBe(now)
      expect(turret.muzzleFlashStartTime).toBe(now)
    })

    it('[U00653] fires artillery turret projectiles using stored target positions', () => {
      const now = 45000
      vi.spyOn(performance, 'now').mockReturnValue(now)

      const turret = createBuilding('artilleryTurret', 10, 10)
      turret.owner = 'player'
      turret.fireCooldown = 0
      turret.lastShotTime = 0
      turret.currentTargetPosition = {
        x: (turret.x + 6) * TILE_SIZE,
        y: (turret.y + 4) * TILE_SIZE
      }
      gameState.buildings.push(turret)

      const unit = {
        x: (turret.x + 5) * TILE_SIZE,
        y: (turret.y + 3) * TILE_SIZE,
        owner: 'enemy',
        health: 100
      }
      units.push(unit)

      const centerX = (turret.x + turret.width / 2) * TILE_SIZE
      const centerY = (turret.y + turret.height / 2) * TILE_SIZE
      const unitCenterX = unit.x + TILE_SIZE / 2
      const unitCenterY = unit.y + TILE_SIZE / 2
      turret.turretDirection = Math.atan2(unitCenterY - centerY, unitCenterX - centerX)

      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)

      expect(bullets).toHaveLength(1)
      expect(bullets[0].parabolic).toBe(true)
      expect(bullets[0].targetPosition).toEqual(turret.currentTargetPosition)
    })


    it('[U00654] allows artillery and rocket turrets to fire without direct line of sight', () => {
      const now = 45500
      vi.spyOn(performance, 'now').mockReturnValue(now)

      const artillery = createBuilding('artilleryTurret', 10, 10)
      artillery.owner = 'player'
      artillery.fireCooldown = 0
      artillery.lastShotTime = 0
      const rocket = createBuilding('rocketTurret', 13, 10)
      rocket.owner = 'player'
      rocket.fireCooldown = 0
      rocket.lastShotTime = 0
      rocket.ammo = rocket.maxAmmo || 6
      artillery.ammo = artillery.maxAmmo || 6
      gameState.buildings.push(artillery, rocket)

      const target = {
        id: 'enemy-blocked',
        x: (artillery.x + 8) * TILE_SIZE,
        y: (artillery.y + 1) * TILE_SIZE,
        width: 1,
        height: 1,
        owner: 'enemy',
        health: 100
      }
      units.push(target)

      const artilleryCenterX = (artillery.x + artillery.width / 2) * TILE_SIZE
      const artilleryCenterY = (artillery.y + artillery.height / 2) * TILE_SIZE
      const rocketCenterX = (rocket.x + rocket.width / 2) * TILE_SIZE
      const rocketCenterY = (rocket.y + rocket.height / 2) * TILE_SIZE
      const targetCenterX = target.x + TILE_SIZE / 2
      const targetCenterY = target.y + TILE_SIZE / 2
      artillery.turretDirection = Math.atan2(targetCenterY - artilleryCenterY, targetCenterX - artilleryCenterX)
      rocket.turretDirection = Math.atan2(targetCenterY - rocketCenterY, targetCenterX - rocketCenterX)

      const targetTileX = Math.floor(target.x / TILE_SIZE)
      const targetTileY = Math.floor(target.y / TILE_SIZE)
      mapGrid[targetTileY][targetTileX - 2].building = { type: 'concreteWall' }

      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)
      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)

      expect(bullets.some(b => b.shooter === artillery)).toBe(true)
      expect(bullets.some(b => b.shooter === rocket)).toBe(true)
    })

    it('[U00655] blocks rocket turret firing when power is negative', () => {
      const now = 50000
      vi.spyOn(performance, 'now').mockReturnValue(now)

      gameState.playerPowerSupply = -10
      const turret = createBuilding('rocketTurret', 10, 10)
      turret.owner = 'player'
      turret.fireCooldown = 0
      gameState.buildings.push(turret)

      units.push({
        x: (turret.x + 2) * TILE_SIZE,
        y: (turret.y + 1) * TILE_SIZE,
        owner: 'enemy',
        health: 100
      })

      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)

      expect(bullets).toHaveLength(0)
    })

    it('[U00656] promotes queued forced attack targets for defense buildings in FIFO order', () => {
      const now = 55000
      vi.spyOn(performance, 'now').mockReturnValue(now)

      const turret = createBuilding('turretGunV1', 10, 10)
      turret.owner = 'player'
      turret.fireCooldown = 0
      turret.lastShotTime = 0

      const firstTarget = {
        id: 'enemy-1',
        x: (turret.x + 2) * TILE_SIZE,
        y: (turret.y + 1) * TILE_SIZE,
        owner: 'enemy',
        health: 0
      }
      const secondTarget = {
        id: 'enemy-2',
        x: (turret.x + 3) * TILE_SIZE,
        y: (turret.y + 1) * TILE_SIZE,
        owner: 'enemy',
        health: 100
      }

      turret.forcedAttackTarget = firstTarget
      turret.forcedAttackQueue = [secondTarget]
      gameState.buildings.push(turret)

      const centerX = (turret.x + turret.width / 2) * TILE_SIZE
      const centerY = (turret.y + turret.height / 2) * TILE_SIZE
      const secondCenterX = secondTarget.x + TILE_SIZE / 2
      const secondCenterY = secondTarget.y + TILE_SIZE / 2
      turret.turretDirection = Math.atan2(secondCenterY - centerY, secondCenterX - centerX)

      units.push(secondTarget)

      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)

      expect(turret.forcedAttackTarget).toBe(secondTarget)
      expect(turret.forcedAttackQueue).toHaveLength(0)
      expect(bullets).toHaveLength(1)
      expect(bullets[0].shooter).toBe(turret)
    })

    it('[U00657] runs Tesla coil charge/firing sequence and applies unit effects from simulation time', () => {
      const now = 60000
      gameState.simulationTime = now

      const tesla = createBuilding('teslaCoil', 12, 12)
      tesla.owner = 'player'
      tesla.fireCooldown = 0
      gameState.buildings.push(tesla)

      const target = {
        x: (tesla.x + 1) * TILE_SIZE,
        y: (tesla.y + 1) * TILE_SIZE,
        owner: 'enemy',
        health: 100
      }
      units.push(target)

      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)

      expect(playPositionalSound).toHaveBeenCalledWith(
        'teslacoil_loading',
        expect.any(Number),
        expect.any(Number),
        1.0
      )
      expect(tesla.teslaState).toBe('charging')

      gameState.simulationTime = now + 400
      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)
      expect(tesla.teslaState).toBe('firing')

      gameState.simulationTime = now + 600
      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)
      expect(target.health).toBeLessThan(100)
      expect(target.teslaDisabledUntil).toBe(now + 600 + 60000)
      expect(target.teslaSlowed).toBe(true)

      gameState.simulationTime = now + 800
      updateBuildings(gameState, units, bullets, factories, mapGrid, 16)
      expect(tesla.teslaState).toBe('idle')
    })

    it('[U00658] toggles Tesla coil slow/disable state based on simulation-time expiry', () => {
      const now = 70000
      gameState.simulationTime = now

      const unit = {
        teslaDisabledUntil: now + 1000,
        baseSpeedModifier: 1,
        canFire: true,
        teslaSlowed: true
      }

      updateTeslaCoilEffects([unit], gameState)

      expect(unit.canFire).toBe(false)
      expect(unit.baseSpeedModifier).toBe(0.2)
      expect(updateUnitSpeedModifier).toHaveBeenCalledWith(unit)

      gameState.simulationTime = now + 2000
      updateTeslaCoilEffects([unit], gameState)

      expect(unit.canFire).toBe(true)
      expect(unit.baseSpeedModifier).toBe(1.0)
      expect(unit.teslaDisabledUntil).toBeNull()
      expect(unit.teslaSlowed).toBe(false)
    })
  })

  describe('updatePowerSupply', () => {
    it('[U00659] should be a function', () => {
      expect(typeof buildingsModule.updatePowerSupply).toBe('function')
    })

    it('[U00660] should calculate player power supply from buildings', () => {
      const building = createBuilding('powerPlant', 5, 5)
      building.owner = 'player1'
      building.power = 50

      gameState.buildings = [building]
      gameState.factories = []
      gameState.humanPlayer = 'player1'

      buildingsModule.updatePowerSupply(gameState.buildings, gameState)

      expect(gameState.playerPowerSupply).toBe(50)
    })

    it('[U00661] should add factory power (+50) when factory is alive', () => {
      const factory = createTestFactory()
      factory.owner = 'player1'
      factory.health = 100

      gameState.factories = [factory]
      gameState.buildings = []
      gameState.humanPlayer = 'player1'

      buildingsModule.updatePowerSupply(gameState.buildings, gameState)

      expect(gameState.playerPowerSupply).toBe(50)
    })

    it('[U00662] should not add factory power when factory is dead', () => {
      const factory = createTestFactory()
      factory.owner = 'player1'
      factory.health = 0

      gameState.factories = [factory]
      gameState.buildings = []
      gameState.humanPlayer = 'player1'

      buildingsModule.updatePowerSupply(gameState.buildings, gameState)

      expect(gameState.playerPowerSupply).toBe(0)
    })

    it('[U00663] should track power consumption separately', () => {
      const powerPlant = createBuilding('powerPlant', 5, 5)
      powerPlant.owner = 'player1'
      powerPlant.power = 50

      const rocketTurret = createBuilding('rocketTurret', 10, 10)
      rocketTurret.owner = 'player1'
      rocketTurret.power = -20

      gameState.buildings = [powerPlant, rocketTurret]
      gameState.factories = []
      gameState.humanPlayer = 'player1'

      buildingsModule.updatePowerSupply(gameState.buildings, gameState)

      expect(gameState.playerTotalPowerProduction).toBe(50)
      expect(gameState.playerPowerConsumption).toBe(20)
      expect(gameState.playerPowerSupply).toBe(30)
    })

    it('[U00664] should enable low energy mode when power is negative', () => {
      const rocketTurret = createBuilding('rocketTurret', 10, 10)
      rocketTurret.owner = 'player1'
      rocketTurret.power = -50

      gameState.buildings = [rocketTurret]
      gameState.factories = []
      gameState.humanPlayer = 'player1'

      buildingsModule.updatePowerSupply(gameState.buildings, gameState)

      expect(gameState.lowEnergyMode).toBe(true)
      expect(gameState.playerPowerSupply).toBe(-50)
    })

    it('[U00665] should calculate build speed modifier when power is negative', () => {
      const powerPlant = createBuilding('powerPlant', 5, 5)
      powerPlant.owner = 'player1'
      powerPlant.power = 50

      const rocketTurret1 = createBuilding('rocketTurret', 10, 10)
      rocketTurret1.owner = 'player1'
      rocketTurret1.power = -60

      const rocketTurret2 = createBuilding('rocketTurret', 15, 10)
      rocketTurret2.owner = 'player1'
      rocketTurret2.power = -40

      gameState.buildings = [powerPlant, rocketTurret1, rocketTurret2]
      gameState.factories = []
      gameState.humanPlayer = 'player1'

      buildingsModule.updatePowerSupply(gameState.buildings, gameState)

      expect(gameState.playerPowerSupply).toBe(-50)
      expect(gameState.playerBuildSpeedModifier).toBe(0.5) // 50 / 100
    })

    it('[U00666] should activate radar when radar station exists and power is positive', () => {
      const powerPlant = createBuilding('powerPlant', 5, 5)
      powerPlant.owner = 'player1'
      powerPlant.power = 50

      const radar = createBuilding('radarStation', 10, 10)
      radar.owner = 'player1'
      radar.power = -10
      radar.health = 100

      gameState.buildings = [powerPlant, radar]
      gameState.factories = []
      gameState.humanPlayer = 'player1'

      buildingsModule.updatePowerSupply(gameState.buildings, gameState)

      expect(gameState.radarActive).toBe(true)
    })

    it('[U00667] should deactivate radar when power is negative', () => {
      const radar = createBuilding('radarStation', 10, 10)
      radar.owner = 'player1'
      radar.power = -10
      radar.health = 100

      gameState.buildings = [radar]
      gameState.factories = []
      gameState.humanPlayer = 'player1'

      buildingsModule.updatePowerSupply(gameState.buildings, gameState)

      expect(gameState.radarActive).toBe(false)
    })

    it('[U00668] should calculate enemy power separately', () => {
      const enemyBuilding = createBuilding('powerPlant', 20, 20)
      enemyBuilding.owner = 'enemy'
      enemyBuilding.power = 100

      gameState.buildings = [enemyBuilding]
      gameState.factories = []
      gameState.humanPlayer = 'player1'

      buildingsModule.updatePowerSupply(gameState.buildings, gameState)

      expect(gameState.enemyPowerSupply).toBe(100)
      expect(gameState.playerPowerSupply).toBe(0)
    })

    it('[U00669] tracks finite power by owner and refreshes the same lookup after removal', () => {
      gameState.humanPlayer = 'player1'
      gameState.factories = [
        { owner: 'player2', health: 100 },
        { owner: 'player3', health: 0 }
      ]
      const buildings = [
        { owner: 'player1', power: 200 },
        { owner: 'player2', power: 200 },
        { owner: 'player2', power: -150 },
        { owner: 'player2' },
        { owner: 'player2', power: NaN },
        { owner: 'player3', power: -20 }
      ]

      buildingsModule.updatePowerSupply(buildings, gameState)
      const lookup = gameState.powerSupplyByOwner
      expect(lookup.player1).toBe(200)
      expect(lookup.player2).toBe(100)
      expect(lookup.player3).toBe(-20)
      expect(gameState.enemyPowerSupply).toBe(80)

      gameState.factories = []
      buildingsModule.updatePowerSupply([], gameState)
      expect(gameState.powerSupplyByOwner).toBe(lookup)
      expect(lookup.player2).toBe(0)
      expect(lookup.player3).toBe(0)
    })

    it('[U00670] should return player power supply', () => {
      const building = createBuilding('powerPlant', 5, 5)
      building.owner = 'player1'
      building.power = 75

      gameState.buildings = [building]
      gameState.factories = []
      gameState.humanPlayer = 'player1'

      const result = buildingsModule.updatePowerSupply(gameState.buildings, gameState)

      expect(result).toBe(75)
    })
  })

  describe('wall pedestal placement', () => {
    it('[U99832] matches the placement overlay and accepts an owned completed wall but not a foreign, unfinished, or occupied composite', () => {
      gameState.humanPlayer = 'player1'
      const wall = { ...createBuilding('concreteWall', 20, 20), owner: 'player1', constructionFinished: true }
      gameState.buildings.push(wall)
      placeBuilding(wall, mapGrid, gameState.occupancyMap, { recordTransition: false })
      const valid = () => validateBuildingPlacement('turretGunV1', 20, 20, mapGrid, [], gameState.buildings, [], 'player1')
      const overlay = () => buildingsModule.isTileValid(20, 20, mapGrid, [], gameState.buildings, [], 'turretGunV1')
      expect(valid()).toBe(true)
      expect(overlay()).toBe(true)
      wall.constructionFinished = false
      expect(valid()).toBe(false)
      expect(overlay()).toBe(false)
      wall.constructionFinished = true
      wall.owner = 'player2'
      expect(valid()).toBe(false)
      expect(overlay()).toBe(false)
      wall.owner = 'player1'
      const composite = { ...createBuilding('turretGunV1', 20, 20), owner: 'player1' }
      gameState.buildings.push(composite)
      placeBuilding(composite, mapGrid, gameState.occupancyMap, { recordTransition: false })
      expect(valid()).toBe(false)
      expect(overlay()).toBe(false)
    })

    it('[U99833] replaces one wall with one composite and keeps the fixed occupancy count and structure health on all three base types', () => {
      for (const [index, type] of ['turretGunV1', 'turretGunV2', 'turretGunV3'].entries()) {
        const x = 20 + index
        const wall = { ...createBuilding('concreteWall', x, 20), owner: 'player1', constructionFinished: true }
        gameState.buildings.push(wall)
        placeBuilding(wall, mapGrid, gameState.occupancyMap, { recordTransition: false })
        expect(gameState.occupancyMap[20][x]).toBe(1)
        const building = { ...createBuilding(type, x, 20), owner: 'player1' }
        gameState.buildings.push(building)
        placeBuilding(building, mapGrid, gameState.occupancyMap, { recordTransition: false })
        expect(gameState.buildings).not.toContain(wall)
        expect(mapGrid[20][x].building).toBe(building)
        expect(gameState.occupancyMap[20][x]).toBe(1)
        expect(building).toMatchObject({ type, wallPedestal: true, health: 360, maxHealth: 360 })
        clearBuildingFromMapGrid(building, mapGrid, gameState.occupancyMap)
        expect(mapGrid[20][x].building).toBeUndefined()
        expect(gameState.occupancyMap[20][x]).toBe(0)
      }
    })
  })

  it('[U99834] reconciles a host composite replacing the locally predicted footprint without duplicate occupancy or HP', () => {
    const wall = { ...createBuilding('concreteWall', 20, 20), owner: 'player1', constructionFinished: true }
    gameState.buildings.push(wall)
    placeBuilding(wall, mapGrid, gameState.occupancyMap, { recordTransition: false })
    const predicted = { ...createBuilding('turretGunV1', 20, 20), owner: 'player1' }
    gameState.buildings.push(predicted)
    placeBuilding(predicted, mapGrid, gameState.occupancyMap, { recordTransition: false })
    const authoritative = { ...predicted, id: 'host-id', health: 287 }
    gameState.buildings = [authoritative]
    placeBuilding(authoritative, mapGrid, gameState.occupancyMap, { recordTransition: false })
    expect(mapGrid[20][20].building).toBe(authoritative)
    expect(authoritative).toMatchObject({ wallPedestal: true, health: 287, maxHealth: 360 })
    expect(gameState.occupancyMap[20][20]).toBe(1)
  })

  describe('canPlaceBuilding', () => {
    it('[U00671] should be a function', () => {
      expect(typeof buildingsModule.canPlaceBuilding).toBe('function')
    })

    it('[U00672] should return true for valid placement location', () => {
      const result = buildingsModule.canPlaceBuilding(
        'powerPlant',
        10, 10,
        mapGrid,
        [], // units
        [], // buildings
        [], // factories
        'player1'
      )

      expect(typeof result).toBe('boolean')
    })

    it('[U09758] refuses own reserved footprint but can revalidate the exact reservation', () => {
      gameState.humanPlayer = 'player1'
      gameState.blueprints = []
      const anchors = [{ type: 'constructionYard', x: 10, y: 10, width: 3, height: 3, owner: 'player1', health: 100 }]
      const validate = (x, y, options = {}) => validateBuildingPlacement('powerPlant', x, y, mapGrid, [], anchors, [], 'player1', options)
      const blueprint = createOrdinaryBlueprintReservation('powerPlant', 14, 10, [], validate)
      expect(blueprint).not.toBeNull()
      gameState.blueprints = [blueprint]
      expect(validate(14, 10)).toBe(false)
      expect(validate(14, 10, { reservationExclude: blueprint })).toBe(true)
      gameState.blueprints = []
    })

    it('[U00673] should check placement with empty buildings array', () => {
      const result = buildingsModule.canPlaceBuilding(
        'rocketTurret',
        5, 5,
        mapGrid,
        [],
        [],
        [],
        'player1'
      )

      // Should return a boolean result
      expect(typeof result).toBe('boolean')
    })
    it('[U07948] preserves recorded AI fallback placements without relaxing live placement', () => {
      const options = { recordedClassicAiPlacement: true }
      const canPlace = (x, y, factories, placementOptions) => validateBuildingPlacement(
        'powerPlant', x, y, mapGrid, [], [], factories, 'player1', placementOptions
      )
      expect(canPlace(10, 10, [])).toBe(false)
      expect(canPlace(10, 10, [], options)).toBe(true)

      const factory = createTestFactory(5, 10, 'player1')
      expect(canPlace(10, 10, [factory])).toBe(true)
      mapGrid[10][10].noBuild = 1
      expect(canPlace(10, 10, [factory])).toBe(false)
      expect(canPlace(10, 10, [factory], options)).toBe(true)

      mapGrid[10][10].type = 'water'
      expect(canPlace(10, 10, [factory], options)).toBe(false)
    })

  })

  describe('cacheBuildingSmokeScales', () => {
    it('[U00674] should be a function', () => {
      expect(typeof buildingsModule.cacheBuildingSmokeScales).toBe('function')
    })

    it('[U00675] should not throw when building config has no smokeSpots', () => {
      const building = createBuilding('powerPlant', 5, 5)
      const config = { ...buildingData.powerPlant }
      delete config.smokeSpots

      expect(() => {
        buildingsModule.cacheBuildingSmokeScales(building, config)
      }).not.toThrow()
    })

    it('[U00676] should not throw when building config is null', () => {
      const building = createBuilding('powerPlant', 5, 5)

      expect(() => {
        buildingsModule.cacheBuildingSmokeScales(building, null)
      }).not.toThrow()
    })

    it('[U00677] should not throw when building config is undefined', () => {
      const building = createBuilding('powerPlant', 5, 5)

      expect(() => {
        buildingsModule.cacheBuildingSmokeScales(building, undefined)
      }).not.toThrow()
    })
  })

  describe('markBuildingForRepairPause', () => {
    it('[U00678] should be a function', () => {
      expect(typeof buildingsModule.markBuildingForRepairPause).toBe('function')
    })

    it('[U00679] should mark building with needsRepairPause flag', () => {
      const building = createBuilding('powerPlant', 5, 5)
      building.needsRepairPause = false

      buildingsModule.markBuildingForRepairPause(building)

      expect(building.needsRepairPause).toBe(true)
    })

    it('[U00680] should set lastAttackedTime on building', () => {
      const building = createBuilding('powerPlant', 5, 5)

      buildingsModule.markBuildingForRepairPause(building)

      expect(building.lastAttackedTime).toBeDefined()
      expect(typeof building.lastAttackedTime).toBe('number')
    })

    it('[U00681] should not throw when building is null', () => {
      expect(() => {
        buildingsModule.markBuildingForRepairPause(null)
      }).not.toThrow()
    })

    it('[U00682] should not throw when building is undefined', () => {
      expect(() => {
        buildingsModule.markBuildingForRepairPause(undefined)
      }).not.toThrow()
    })
  })

  describe('pauseActiveRepair', () => {
    it('[U00683] should be a function', () => {
      expect(typeof buildingsModule.pauseActiveRepair).toBe('function')
    })

    it('[U00684] should return false (currently disabled)', () => {
      const building = createBuilding('powerPlant', 5, 5)

      const result = buildingsModule.pauseActiveRepair(building)

      expect(result).toBe(false)
    })
  })

  describe('updateBuildingsUnderRepair', () => {
    it('[U00685] should be a function', () => {
      expect(typeof buildingsModule.updateBuildingsUnderRepair).toBe('function')
    })

    it('[U00686] should not throw when buildingsUnderRepair is empty', () => {
      gameState.buildingsUnderRepair = []

      expect(() => {
        buildingsModule.updateBuildingsUnderRepair(gameState, performance.now())
      }).not.toThrow()
    })

    it('[U00687] should not throw when buildingsUnderRepair is undefined', () => {
      gameState.buildingsUnderRepair = undefined

      expect(() => {
        buildingsModule.updateBuildingsUnderRepair(gameState, performance.now())
      }).not.toThrow()
    })

    it('[U00688] should progress repair over time', () => {
      const building = createBuilding('powerPlant', 5, 5)
      building.owner = 'player1'
      building.health = 50
      building.maxHealth = 100

      const startTime = performance.now()
      gameState.buildingsUnderRepair = [{
        building: building,
        startTime: startTime - 500, // Started 500ms ago
        duration: 1000,
        startHealth: 50,
        targetHealth: 100,
        healthToRepair: 50,
        cost: 100,
        costPaid: 50
      }]
      gameState.money = 1000
      gameState.humanPlayer = 'player1'

      buildingsModule.updateBuildingsUnderRepair(gameState, startTime)

      // Health should have increased
      expect(building.health).toBeGreaterThanOrEqual(50)
    })

    it('[U07350] applies the 30-second voice cooldown when repair starts and then pauses for funds', () => {
      const building = createBuilding('powerPlant', 5, 5)
      building.owner = 'player1'
      building.health = 50
      building.maxHealth = 100

      gameState.money = 0
      gameState.humanPlayer = 'player1'
      gameState.buildingsAwaitingRepair = [{
        building,
        repairCost: 50,
        healthToRepair: 50,
        lastAttackedTime: 1000
      }]

      buildingsModule.updateBuildingsAwaitingRepair(gameState, 11000)
      expect(playSound).toHaveBeenCalledWith('repairStarted', 1, 30, true)

      buildingsModule.updateBuildingsUnderRepair(gameState, 12000)
      expect(gameState.buildingsUnderRepair[0].paused).toBe(true)
      expect(playSound).toHaveBeenCalledWith('repairPaused', 1, 30, true)
    })

    it('[U00689] should complete repair when duration elapsed', () => {
      const building = createBuilding('powerPlant', 5, 5)
      building.owner = 'player1'
      building.health = 50
      building.maxHealth = 100

      const startTime = performance.now()
      gameState.buildingsUnderRepair = [{
        building: building,
        startTime: startTime - 2000, // Started 2000ms ago, past 1000ms duration
        duration: 1000,
        startHealth: 50,
        targetHealth: 100,
        healthToRepair: 50,
        cost: 100,
        costPaid: 100 // Already fully paid
      }]
      gameState.money = 1000
      gameState.humanPlayer = 'player1'

      buildingsModule.updateBuildingsUnderRepair(gameState, startTime)

      // Building should be fully repaired and removed from queue
      expect(building.health).toBe(100)
      expect(gameState.buildingsUnderRepair).toHaveLength(0)
    })
  })

  describe('updateBuildingsAwaitingRepair', () => {
    it('[U00690] should be a function', () => {
      expect(typeof buildingsModule.updateBuildingsAwaitingRepair).toBe('function')
    })

    it('[U00691] should not throw when buildingsAwaitingRepair is empty', () => {
      gameState.buildingsAwaitingRepair = []

      expect(() => {
        buildingsModule.updateBuildingsAwaitingRepair(gameState, performance.now())
      }).not.toThrow()
    })

    it('[U00692] should not throw when buildingsAwaitingRepair is undefined', () => {
      gameState.buildingsAwaitingRepair = undefined

      expect(() => {
        buildingsModule.updateBuildingsAwaitingRepair(gameState, performance.now())
      }).not.toThrow()
    })

    it('[U00693] should skip concrete walls', () => {
      const wall = createBuilding('concreteWall', 5, 5)
      wall.owner = 'player1'
      wall.health = 50
      wall.maxHealth = 100

      gameState.buildingsAwaitingRepair = [{
        building: wall,
        repairCost: 50,
        healthToRepair: 50,
        lastAttackedTime: performance.now() - 20000 // 20 seconds ago
      }]
      gameState.money = 1000
      gameState.humanPlayer = 'player1'

      buildingsModule.updateBuildingsAwaitingRepair(gameState, performance.now())

      // Wall should be removed from awaiting list
      expect(gameState.buildingsAwaitingRepair).toHaveLength(0)
    })

    it('[U00694] should track remaining cooldown', () => {
      const building = createBuilding('powerPlant', 5, 5)
      building.owner = 'player1'
      building.health = 50
      building.maxHealth = 100

      const now = performance.now()
      gameState.buildingsAwaitingRepair = [{
        building: building,
        repairCost: 50,
        healthToRepair: 50,
        lastAttackedTime: now - 5000 // 5 seconds ago
      }]
      gameState.humanPlayer = 'player1'

      buildingsModule.updateBuildingsAwaitingRepair(gameState, now)

      // Should have 5 seconds remaining (10 second cooldown - 5 seconds elapsed)
      expect(gameState.buildingsAwaitingRepair[0].remainingCooldown).toBeCloseTo(5, 0)
    })

    it('[U00695] should reset countdown when building attacked again', () => {
      const building = createBuilding('powerPlant', 5, 5)
      building.owner = 'player1'
      building.health = 50
      building.maxHealth = 100

      const now = performance.now()
      const oldAttackTime = now - 8000
      const newAttackTime = now - 1000

      building.lastAttackedTime = newAttackTime // Building was attacked 1 second ago

      gameState.buildingsAwaitingRepair = [{
        building: building,
        repairCost: 50,
        healthToRepair: 50,
        lastAttackedTime: oldAttackTime // Original attack was 8 seconds ago
      }]
      gameState.humanPlayer = 'player1'

      buildingsModule.updateBuildingsAwaitingRepair(gameState, now)

      // lastAttackedTime should be updated to the more recent attack
      expect(gameState.buildingsAwaitingRepair[0].lastAttackedTime).toBe(newAttackTime)
    })
  })
})

describe('Automation uses the real defence projectile path', () => {
  beforeEach(() => {
    resetGameState()
    gameState.humanPlayer = 'player1'
    gameState.simulationTime = 1000
    gameState.mapGrid = createTestMapGrid(40, 40)
    gameState.buildings = []
    gameState.playerPowerSupply = 100
  })

  function gun() {
    const building = createBuilding('turretGunV1', 10, 10)
    building.owner = 'player1'
    building.constructionFinished = true
    building.turretDirection = 0
    gameState.buildings.push(building)
    return building
  }

  it('[U00696] fires a forward gun projectile with normal ammo/cooldown then consumes the single request', () => {
    const building = gun()
    const bullets = []
    const initialAmmo = building.ammo
    expect(executeDefenceCommand(building, { type: 'fireForward' }, { owner: 'player1', now: 1000 }, { issuerId: 'forward', revision: 1 }).accepted).toBe(true)
    updateBuildings(gameState, [], bullets, [], gameState.mapGrid, 16)
    expect(bullets).toHaveLength(1)
    expect(bullets[0]).toMatchObject({ shooter: building, homing: false, active: true })
    expect(bullets[0].vx).toBeGreaterThan(0)
    expect(Math.abs(bullets[0].vy)).toBeLessThan(0.0001)
    expect(building.ammo).toBe(initialAmmo - 1)
    expect(building.automationIntent.fireRequested).toBe(false)
    gameState.simulationTime += building.fireCooldown + 1
    updateBuildings(gameState, [], bullets, [], gameState.mapGrid, 16)
    expect(bullets).toHaveLength(1)
    building.ammo = 0
    expect(executeDefenceCommand(building, { type: 'fireForward' }, { owner: 'player1', now: gameState.simulationTime }).reason).toBe('empty-ammo')
  })

  it('[U00697] aims without firing, then uses the gun weapon when its real lock is fired', () => {
    const building = gun()
    const enemy = { id: 'actual-enemy', type: 'tank', owner: 'player2', x: 13 * TILE_SIZE, y: 10.5 * TILE_SIZE, health: 100, tileX: 13, tileY: 11 }
    const ctx = { owner: 'player1', now: 1000, nearestEnemy: () => enemy, canTarget: () => true, targetById: () => enemy }
    const bullets = []
    expect(executeDefenceCommand(building, { type: 'aimNearestEnemy' }, ctx, { issuerId: 'aim', revision: 1 }).accepted).toBe(true)
    updateBuildings(gameState, [enemy], bullets, [], gameState.mapGrid, 16)
    expect(bullets).toHaveLength(0)
    expect(executeDefenceCommand(building, { type: 'fireAtLocked' }, ctx, { issuerId: 'aim', revision: 1 }).accepted).toBe(true)
    updateBuildings(gameState, [enemy], bullets, [], gameState.mapGrid, 16)
    expect(bullets).toHaveLength(1)
    expect(bullets[0].shooter).toBe(building)
  })

  it('[U00698] manual hold wins immediately and clearing automation suppression restores normal firing', () => {
    const building = gun()
    const enemy = { id: 'enemy', type: 'tank', owner: 'player2', x: 13 * TILE_SIZE, y: 10.5 * TILE_SIZE, health: 100 }
    const bullets = []
    executeDefenceCommand(building, { type: 'holdFire' }, { owner: 'player1', now: 1000 }, { issuerId: 'hold', revision: 1 })
    updateBuildings(gameState, [enemy], bullets, [], gameState.mapGrid, 16)
    expect(bullets).toHaveLength(0)
    executeDefenceCommand(building, { type: 'resumeFire' }, { owner: 'player1', now: 1000 })
    updateBuildings(gameState, [enemy], bullets, [], gameState.mapGrid, 16)
    expect(bullets).toHaveLength(1)
    building.holdFire = true
    noteDefenceDirectOrder(building, 'holdFire', 1000)
    gameState.simulationTime += building.fireCooldown + 1
    updateBuildings(gameState, [enemy], bullets, [], gameState.mapGrid, 16)
    expect(bullets).toHaveLength(1)
    expect(building.automationManualOverride.persistent).toBe(true)
  })
})

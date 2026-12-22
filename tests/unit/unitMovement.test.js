import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import '../setup.js'
import {
  updateUnitMovement,
  updateUnitPathfinding,
  updateSpawnExit
} from '../../src/game/unitMovement.js'
import { gameState } from '../../src/gameState.js'
import { TILE_SIZE, TANK_FIRE_RANGE } from '../../src/config.js'
import { selectedUnits as _selectedUnits, cleanupDestroyedSelectedUnits } from '../../src/inputHandler.js'
import { findPath } from '../../src/units.js'
import { getCachedPath } from '../../src/game/pathfinding.js'
import { initializeUnitMovement, updateUnitPosition } from '../../src/game/unifiedMovement.js'
import { updateRetreatBehavior, shouldExitRetreat, cancelRetreat } from '../../src/behaviours/retreat.js'
import * as logic from '../../src/logic.js'
import { getHowitzerMinRange } from '../../src/game/unitCombat/combatHelpers.js'

// Mock dependencies
vi.mock('../../src/gameState.js', () => ({
  gameState: {
    humanPlayer: 'player1',
    occupancyMap: [],
    buildings: [],
    units: [],
    mapGrid: []
  }
}))

vi.mock('../../src/inputHandler.js', () => ({
  selectedUnits: [],
  cleanupDestroyedSelectedUnits: vi.fn()
}))

vi.mock('../../src/units.js', () => ({
  findPath: vi.fn(() => []),
  removeUnitOccupancy: vi.fn()
}))

vi.mock('../../src/game/pathfinding.js', () => ({
  getCachedPath: vi.fn(() => [])
}))

vi.mock('../../src/logic.js', () => ({
  angleDiff: vi.fn((a, b) => {
    let diff = b - a
    while (diff > Math.PI) diff -= 2 * Math.PI
    while (diff < -Math.PI) diff += 2 * Math.PI
    return diff
  }),
  smoothRotateTowardsAngle: vi.fn((current, target, _speed) => {
    const diff = target - current
    if (Math.abs(diff) < _speed) return target
    return current + Math.sign(diff) * _speed
  }),
  findAdjacentTile: vi.fn(() => ({ x: 1, y: 1 }))
}))

vi.mock('../../src/game/unifiedMovement.js', () => ({
  updateUnitPosition: vi.fn(),
  initializeUnitMovement: vi.fn()
}))

vi.mock('../../src/game/howitzerGunController.js', () => ({
  updateHowitzerGunState: vi.fn()
}))

vi.mock('../../src/behaviours/retreat.js', () => ({
  updateRetreatBehavior: vi.fn(),
  shouldExitRetreat: vi.fn(() => false),
  cancelRetreat: vi.fn()
}))

vi.mock('../../src/performanceUtils.js', () => ({
  logPerformance: (fn) => fn
}))

describe('unitMovement.js', () => {
  let mockMapGrid
  let mockOccupancyMap
  let mockGameState

  beforeEach(() => {
    vi.clearAllMocks()

    mockMapGrid = Array(10).fill(null).map(() =>
      Array(10).fill(null).map(() => ({ type: 'grass' }))
    )

    mockOccupancyMap = Array(10).fill(null).map(() =>
      Array(10).fill(0)
    )

    _selectedUnits.length = 0

    mockGameState = {
      humanPlayer: 'player1',
      occupancyMap: mockOccupancyMap,
      buildings: [],
      units: [],
      mapGrid: mockMapGrid
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('updateUnitMovement', () => {
    it('[U07540] keeps its bow forward to reverse toward a waypoint in a narrow channel', () => {
      const map = Array.from({ length: 20 }, (_, y) => Array.from({ length: 30 }, () => ({ type: y >= 8 && y <= 10 ? 'water' : 'land' })))
      const unit = { type: 'battleship', isNaval: true, owner: 'player1', health: 100,
        x: 15 * TILE_SIZE, y: 9 * TILE_SIZE, tileX: 15, tileY: 9, direction: 0,
        path: [{ x: 10, y: 9 }], movement: { rotation: 0, targetRotation: 0 } }
      updateUnitMovement([unit], map, null, mockGameState, 10000)
      expect(unit.navalReverse).toBe(true)
      expect(Math.abs(unit.direction)).toBeLessThan(0.01)

      for (const row of map) for (const tile of row) tile.type = 'water'
      updateUnitMovement([unit], map, null, mockGameState, 10016)
      expect(unit.navalReverse).toBe(false)
      expect(Math.abs(unit.direction)).toBeGreaterThan(0.01)
    })

    it('[U07356] pursues a rocket tank target only while it is beyond the extended firing range', () => {
      const extendRow = () => Array.from({ length: 30 }, () => ({ type: 'land' }))
      const map = Array.from({ length: 10 }, extendRow)
      const target = { tileX: 20, tileY: 2, x: 20 * TILE_SIZE, y: 2 * TILE_SIZE, owner: 'player2', health: 100 }
      const unit = { type: 'rocketTank', owner: 'player1', tileX: 2, tileY: 2, x: 2 * TILE_SIZE, y: target.y, health: 100, target, path: [] }
      getCachedPath.mockImplementationOnce((start, end) => [start, end]).mockImplementationOnce((start, end) => [start, end])

      updateUnitMovement([unit], map, null, mockGameState, 10000)
      expect(unit.moveTarget).toEqual({ x: target.tileX, y: target.tileY })

      unit.x = target.x - TANK_FIRE_RANGE * 1.7 * TILE_SIZE
      unit.tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
      updateUnitMovement([unit], map, null, mockGameState, 10500)
      expect(unit.moveTarget).toBeNull()
      expect(unit.path).toEqual([])

      target.x += 4 * TILE_SIZE
      target.tileX += 4
      updateUnitMovement([unit], map, null, mockGameState, 11000)
      expect(unit.moveTarget).toEqual({ x: target.tileX, y: target.tileY })
    })

    it('[U04755] should clean up destroyed units', () => {
      const units = [{ health: 100, x: 32, y: 32, tileX: 1, tileY: 1 }]
      updateUnitMovement(units, mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(cleanupDestroyedSelectedUnits).toHaveBeenCalled()
    })

    it('[U04756] should skip units with health <= 0 and leave cleanup to cleanupDestroyedUnits', () => {
      const units = [
        { id: 1, health: 0, x: 32, y: 32, tileX: 1, tileY: 1, occupancyRemoved: false },
        { id: 2, health: 50, x: 64, y: 64, tileX: 2, tileY: 2 }
      ]
      updateUnitMovement(units, mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(units.length).toBe(2)
      expect(units[0].id).toBe(1)
      expect(units[1].id).toBe(2)
    })

    it('[U04757] should initialize movement system for all units', () => {
      const units = [{ health: 100, x: 32, y: 32, tileX: 1, tileY: 1 }]
      updateUnitMovement(units, mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(initializeUnitMovement).toHaveBeenCalledWith(units[0])
    })

    it('[U04758] should clear destroyed targets from units', () => {
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1,
        target: { health: 0 }
      }
      const units = [unit]
      updateUnitMovement(units, mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(unit.target).toBeNull()
    })

    it('[U04759] should update unit position through unified movement system', () => {
      const units = [{ health: 100, x: 32, y: 32, tileX: 1, tileY: 1 }]
      updateUnitMovement(units, mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(updateUnitPosition).toHaveBeenCalled()
    })

    it('[U04760] should clear local avoidance state after dodge completion', () => {
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1,
        isDodging: true,
        path: [],
        localAvoidanceRemainingSteps: 0
      }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(unit.isDodging).toBe(false)
      expect(unit.path).toEqual([])
      expect(unit.localAvoidanceRemainingSteps).toBe(0)
    })

    it('[U07086] discards an expired detour and preserves the original destination route', () => {
      const mainRoute = [{ x: 6, y: 5 }, { x: 8, y: 5 }]
      const unit = {
        health: 100, owner: 'player1', x: 32, y: 32, tileX: 1, tileY: 1,
        isDodging: true, dodgeEndTime: 10, localAvoidanceRemainingSteps: 2,
        path: [{ x: 1, y: 2 }, { x: 2, y: 2 }, ...mainRoute]
      }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, 20)
      expect(unit.path).toEqual(mainRoute)
      expect(unit.isDodging).toBe(false)
      expect(unit.localAvoidanceRemainingSteps).toBe(0)
    })

    it('[U04761] should clamp tile indices to map bounds', () => {
      const unit = {
        health: 100,
        x: -100,
        y: -100,
        tileX: -5,
        tileY: -5
      }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(unit.tileX).toBe(0)
      expect(unit.tileY).toBe(0)
    })


    it('[U04762] suppresses attack auto-chase for 5s while recently remote-controlled unit remains selected', () => {
      const now = 10_000
      const target = { id: 'enemy-1', x: 400, y: 400, tileX: 12, tileY: 12, health: 100 }
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1,
        type: 'tank_v1',
        target,
        lastRemoteControlTime: now - 2_000,
        path: [],
        moveTarget: null
      }
      _selectedUnits.push(unit)

      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, now)

      expect(getCachedPath).not.toHaveBeenCalled()
      expect(unit.path).toEqual([])
      expect(unit.moveTarget).toBeNull()
    })

    it('[U04763] allows attack auto-chase after deselection even within the 5s suppression window', () => {
      const now = 10_000
      const target = { id: 'enemy-1', x: 400, y: 400, tileX: 12, tileY: 12, health: 100 }
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1,
        type: 'tank_v1',
        target,
        lastRemoteControlTime: now - 2_000,
        path: [],
        moveTarget: null
      }
      vi.mocked(getCachedPath).mockReturnValue([{ x: 1, y: 1 }, { x: 5, y: 5 }])

      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, now)

      expect(getCachedPath).toHaveBeenCalled()
      expect(unit.path).toEqual([{ x: 5, y: 5 }])
      expect(unit.moveTarget).toEqual({ x: 12, y: 12 })
    })

    it('[U04764] keeps the empty path stable while holding a target in firing range', () => {
      const unit = {
        id: 'stationary-shooter', owner: 'player1', health: 100, type: 'tank_v1',
        x: 32, y: 32, tileX: 1, tileY: 1, path: [{ x: 2, y: 1 }],
        moveTarget: { x: 2, y: 1 },
        target: { id: 'near-target', health: 100, x: 64, y: 32, tileX: 2, tileY: 1 }
      }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, 10000)
      expect(unit.path).toEqual([])
      expect(unit.moveTarget).toBeNull()
      const stoppedPath = unit.path
      for (let tick = 0; tick < 100; tick++) {
        updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, 10016 + tick * 16)
        expect(unit.path).toBe(stoppedPath)
      }
    })

    it('[U08931] preserves an AI piece correction path until it enters its allowed distance interval', () => {
      const minDistance = getHowitzerMinRange()
      const target = { id: 'target', health: 100, x: TILE_SIZE, y: TILE_SIZE, tileX: 1, tileY: 1 }
      const path = [{ x: 4, y: 1 }]
      const unit = { id: 'piece', type: 'howitzer', owner: 'player2', health: 100,
        x: target.x + 1, y: target.y, tileX: 1, tileY: 1, target, path, moveTarget: path[0] }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, 10000)
      expect(unit.path).toBe(path)
      expect(unit.moveTarget).toBe(path[0])

      unit.x = target.x + minDistance
      unit.tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, 10016)
      expect(unit.path).toEqual([])
      expect(unit.moveTarget).toBeNull()
    })

    it('[U04765] sets an attack move path when target is out of range', () => {
      const target = { id: 'enemy-1', x: 400, y: 400, tileX: 12, tileY: 12, health: 100 }
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1,
        type: 'tank_v1',
        target
      }
      vi.mocked(getCachedPath).mockReturnValue([{ x: 1, y: 1 }, { x: 5, y: 5 }])

      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())

      expect(getCachedPath).toHaveBeenCalled()
      expect(unit.path).toEqual([{ x: 5, y: 5 }])
      expect(unit.moveTarget).toBeTruthy()
    })

    it('[U04766] recovers a missing attack path for AI-controlled units with a live target', () => {
      const target = { id: 'enemy-1', x: 400, y: 400, tileX: 12, tileY: 12, health: 100 }
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1,
        type: 'tank_v1',
        owner: 'player2',
        target,
        path: [],
        moveTarget: null
      }
      vi.mocked(getCachedPath).mockReturnValue([{ x: 1, y: 1 }, { x: 5, y: 5 }])

      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())

      expect(getCachedPath).toHaveBeenCalled()
      expect(unit.path).toEqual([{ x: 5, y: 5 }])
      expect(unit.moveTarget).toEqual({ x: 12, y: 12 })
    })

    it('[U04767] clears moveTarget when close enough and no path remains', () => {
      const unit = {
        health: 100,
        x: 64,
        y: 64,
        tileX: 2,
        tileY: 2,
        moveTarget: { x: 2, y: 2 },
        path: []
      }

      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())

      expect(unit.moveTarget).toBeNull()
    })

    it('[U04768] should apply speed modifiers', () => {
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1,
        speedModifier: 1.5
      }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(unit.speedModifier).toBe(1.5)
    })

    it('[U04769] should set default speedModifier if not defined', () => {
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1
      }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(unit.speedModifier).toBe(1)
    })

    it('[U04770] should handle retreat behavior', () => {
      vi.mocked(shouldExitRetreat).mockReturnValueOnce(true)
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1,
        isRetreating: true
      }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(cancelRetreat).toHaveBeenCalled()
      expect(updateRetreatBehavior).toHaveBeenCalled()
    })

    it('[U04771] should defer cheatSystem destroyed-unit tracking cleanup to cleanupDestroyedUnits', () => {
      const mockRemoveUnit = vi.fn()
      window.cheatSystem = { removeUnitFromTracking: mockRemoveUnit }
      const unit = { id: 'test-id', health: 0, x: 32, y: 32, tileX: 1, tileY: 1, occupancyRemoved: false }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(mockRemoveUnit).not.toHaveBeenCalled()
      delete window.cheatSystem
    })
  })

  describe('updateUnitPathfinding', () => {
    beforeEach(() => {
      vi.mocked(findPath).mockReturnValue([{ x: 1, y: 1 }, { x: 2, y: 2 }])
    })

    it('[U04772] should calculate paths for units with moveTarget', () => {
      const unit = {
        tileX: 1,
        tileY: 1,
        moveTarget: { x: 5, y: 5 },
        lastPathCalcTime: 0,
        owner: 'player1'
      }
      const localGameState = { ...mockGameState, occupancyMap: mockOccupancyMap }
      updateUnitPathfinding([unit], mockMapGrid, localGameState)
      expect(findPath).toHaveBeenCalled()
    })

    it('[U04773] should not recalculate path if cooldown not passed', () => {
      const unit = {
        tileX: 1,
        tileY: 1,
        moveTarget: { x: 5, y: 5 },
        lastPathCalcTime: performance.now(),
        owner: 'player1'
      }
      const localGameState = { ...mockGameState, occupancyMap: mockOccupancyMap }
      updateUnitPathfinding([unit], mockMapGrid, localGameState)
      expect(findPath).not.toHaveBeenCalled()
    })

    it('[U04774] should skip units without moveTarget', () => {
      const unit = {
        tileX: 1,
        tileY: 1,
        moveTarget: null,
        owner: 'player1'
      }
      const localGameState = { ...mockGameState, occupancyMap: mockOccupancyMap }
      updateUnitPathfinding([unit], mockMapGrid, localGameState)
      expect(findPath).not.toHaveBeenCalled()
    })

    it('[U04775] should handle formation offsets', () => {
      const unit = {
        tileX: 1,
        tileY: 1,
        moveTarget: { x: 10, y: 10 },
        formationOffset: { x: 32, y: 16 },
        lastPathCalcTime: 0,
        owner: 'player1'
      }
      const localGameState = { ...mockGameState, occupancyMap: mockOccupancyMap }
      updateUnitPathfinding([unit], mockMapGrid, localGameState)
      expect(findPath).toHaveBeenCalled()
    })

    it('[U04776] should skip sweepingOverrideMovement units', () => {
      const unit = {
        tileX: 1,
        tileY: 1,
        moveTarget: { x: 5, y: 5 },
        sweepingOverrideMovement: true,
        lastPathCalcTime: 0,
        owner: 'player1'
      }
      const localGameState = { ...mockGameState, occupancyMap: mockOccupancyMap }
      updateUnitPathfinding([unit], mockMapGrid, localGameState)
      expect(findPath).not.toHaveBeenCalled()
    })

    it('[U04777] should set path excluding start position', () => {
      vi.mocked(findPath).mockReturnValue([{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }])
      const unit = {
        tileX: 1,
        tileY: 1,
        moveTarget: { x: 5, y: 5 },
        lastPathCalcTime: 0,
        owner: 'player1'
      }
      const localGameState = { ...mockGameState, occupancyMap: mockOccupancyMap }
      updateUnitPathfinding([unit], mockMapGrid, localGameState)
      expect(unit.path).toEqual([{ x: 2, y: 2 }, { x: 3, y: 3 }])
    })

    it('[U04778] clears moveTarget when already at destination', () => {
      vi.mocked(findPath).mockReturnValue([{ x: 1, y: 1 }])
      const unit = {
        tileX: 1,
        tileY: 1,
        moveTarget: { x: 1, y: 1 },
        lastPathCalcTime: 0,
        owner: 'player1'
      }
      const localGameState = { ...mockGameState, occupancyMap: mockOccupancyMap }
      updateUnitPathfinding([unit], mockMapGrid, localGameState)
      expect(unit.moveTarget).toBeNull()
    })

    it('[U04779] skips attack mode units (handled by updateUnitMovement main loop instead)', () => {
      const unit = {
        tileX: 1,
        tileY: 1,
        moveTarget: { x: 5, y: 5 },
        lastPathCalcTime: 0,
        owner: 'player1',
        target: { health: 100 }
      }
      const localGameState = { ...mockGameState, occupancyMap: mockOccupancyMap }
      updateUnitPathfinding([unit], mockMapGrid, localGameState)
      // Attack mode units are skipped - they are handled by updateUnitMovement main loop
      expect(findPath).not.toHaveBeenCalled()
    })
  })

  describe('updateSpawnExit', () => {
    it('[U04780] should find exit path for units spawned in factory', () => {
      vi.mocked(logic.findAdjacentTile).mockReturnValue({ x: 3, y: 3 })
      vi.mocked(findPath).mockReturnValue([{ x: 2, y: 2 }, { x: 3, y: 3 }])

      const factory = {
        id: 'player1',
        owner: 'player1',
        x: 2,
        y: 2,
        width: 2,
        height: 2
      }
      const unit = {
        owner: 'player1',
        spawnedInFactory: true,
        tileX: 2,
        tileY: 2,
        x: 64,
        y: 64
      }
      gameState.humanPlayer = 'player1'

      updateSpawnExit([unit], [factory], mockMapGrid, mockOccupancyMap)
      expect(findPath).toHaveBeenCalled()
    })

    it('[U04781] should clear spawnedInFactory flag when unit leaves factory', () => {
      const factory = {
        id: 'player1',
        owner: 'player1',
        x: 2,
        y: 2,
        width: 2,
        height: 2
      }
      const unit = {
        owner: 'player1',
        spawnedInFactory: true,
        tileX: 10, // Outside factory
        tileY: 10,
        x: 320,
        y: 320
      }
      gameState.humanPlayer = 'player1'

      updateSpawnExit([unit], [factory], mockMapGrid, mockOccupancyMap)
      expect(unit.spawnedInFactory).toBe(false)
    })

    it('[U04782] should respect holdInFactory for AI units', () => {
      vi.mocked(findPath).mockReturnValue([{ x: 2, y: 2 }, { x: 3, y: 3 }])

      const factory = {
        id: 'ai',
        owner: 'ai',
        x: 2,
        y: 2,
        width: 2,
        height: 2
      }
      const unit = {
        owner: 'ai',
        spawnedInFactory: true,
        holdInFactory: true,
        factoryBuildEndTime: performance.now() + 10000, // Still building
        tileX: 2,
        tileY: 2,
        x: 64,
        y: 64
      }
      gameState.humanPlayer = 'player1'
      updateSpawnExit([unit], [factory], mockMapGrid, mockOccupancyMap)
      // Unit should not exit while holdInFactory is true
      expect(unit.spawnedInFactory).toBe(true)
    })
  })

  describe('rotation behavior', () => {
    it('[U04783] should initialize rotation properties if missing', () => {
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1
      }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      expect(unit.direction).toBeDefined()
      expect(unit.turretDirection).toBeDefined()
      expect(unit.rotationSpeed).toBeDefined()
    })

    it('[U04784] should update unit rotation when path exists', () => {
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1,
        direction: 0,
        path: [{ x: 5, y: 5 }],
        rotationSpeed: 0.1
      }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      // Direction should be calculated based on path target
      expect(unit.direction).toBeDefined()
    })

    it('[U04785] settles naval rotation at a negative target heading and clears angular velocity after movement', () => {
      const unit = {
        id: 'destroyer-rotation',
        type: 'destroyer',
        isNaval: true,
        health: 100,
        x: 5 * 32,
        y: 5 * 32,
        tileX: 5,
        tileY: 5,
        direction: 0,
        path: [{ x: 5, y: 1 }],
        rotationSpeed: 0.1,
        movement: {}
      }

      for (let frame = 0; frame < 80; frame++) {
        updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, frame * 16)
      }

      expect(unit.direction).toBeCloseTo(-Math.PI / 2, 2)
      expect(unit.navalAngularVelocity).toBe(0)
      expect(unit.isRotating).toBe(false)

      unit.path = []
      const settledDirection = unit.direction
      unit.navalAngularVelocity = -0.02
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, 2000)

      expect(unit.direction).toBe(settledDirection)
      expect(unit.navalAngularVelocity).toBe(0)
      expect(unit.isRotating).toBe(false)
    })

    it('[U04786] aims a Destroyer gun at its assigned combat target', () => {
      const target = {
        id: 'destroyer-target',
        health: 100,
        x: 5 * 32,
        y: 9 * 32,
        tileX: 5,
        tileY: 9
      }
      const destroyer = {
        id: 'attacking-destroyer',
        type: 'destroyer',
        isNaval: true,
        health: 250,
        x: 5 * 32,
        y: 5 * 32,
        tileX: 5,
        tileY: 5,
        direction: 0,
        turretDirection: 0,
        rotationSpeed: 0.1,
        turretRotationSpeed: 0.1,
        path: [],
        movement: {},
        target
      }

      for (let frame = 0; frame < 20; frame++) {
        updateUnitMovement([destroyer], mockMapGrid, mockOccupancyMap, mockGameState, frame * 16)
      }

      expect(destroyer.turretDirection).toBeCloseTo(Math.PI / 2, 5)
    })

    it('[U04787] should handle howitzer rotation locked to body', () => {
      const unit = {
        health: 100,
        x: 32,
        y: 32,
        tileX: 1,
        tileY: 1,
        type: 'howitzer',
        direction: Math.PI / 4
      }
      updateUnitMovement([unit], mockMapGrid, mockOccupancyMap, mockGameState, performance.now())
      // Howitzer turret should follow body direction
      expect(unit.turretDirection).toBe(unit.direction)
    })
  })
})

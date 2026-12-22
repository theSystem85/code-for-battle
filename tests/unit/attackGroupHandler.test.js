/**
 * Unit tests for src/input/attackGroupHandler.js
 *
 * Tests Attack Group Focus (AGF) functionality including
 * selection detection, enemy target finding, and attack queue setup.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// Mock dependencies
vi.mock('../../src/config.js', async(importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    TILE_SIZE: 32
  }
})

vi.mock('../../src/gameState.js', () => ({
  gameState: {
    humanPlayer: 'player1',
    buildings: [],
    buildingPlacementMode: false,
    repairMode: false,
    sellMode: false,
    attackGroupMode: false,
    attackGroupStart: { x: 0, y: 0 },
    attackGroupEnd: { x: 0, y: 0 },
    disableAGFRendering: false,
    selectionActive: false,
    selectionStart: { x: 0, y: 0 },
    selectionEnd: { x: 0, y: 0 },
    attackGroupTargets: [],
    altKeyDown: false
  }
}))

vi.mock('../../src/game/waypointSounds.js', () => ({
  markWaypointsAdded: vi.fn()
}))

vi.mock('../../src/input/mouseCommands.js', () => ({
  activateGroupGuard: vi.fn(() => true)
}))

vi.mock('../../src/game/navalFleetSystem.js', () => ({
  requestTransportLoadGroup: vi.fn((transport, targets) => {
    transport.pendingLoadUnitIds = targets.map(target => target.id)
    return true
  })
}))

vi.mock('../../src/replaySystem.js', () => ({
  createReplayEntityReference: vi.fn(target => target ? { id: target.id || null } : null),
  createReplayUnitReferences: vi.fn(unitIds => (Array.isArray(unitIds) ? unitIds.map(id => ({ id })) : [])),
  recordReplayCommand: vi.fn()
}))

import { AttackGroupHandler } from '../../src/input/attackGroupHandler.js'
import { gameState } from '../../src/gameState.js'
import { markWaypointsAdded } from '../../src/game/waypointSounds.js'
import { recordReplayCommand } from '../../src/replaySystem.js'
import { activateGroupGuard } from '../../src/input/mouseCommands.js'
import { requestTransportLoadGroup } from '../../src/game/navalFleetSystem.js'

describe('AttackGroupHandler', () => {
  let handler
  let selectedUnits
  let unitCommands
  let mapGrid

  beforeEach(() => {
    vi.clearAllMocks()

    handler = new AttackGroupHandler()

    // Reset gameState
    gameState.humanPlayer = 'player1'
    gameState.buildings = []
    gameState.buildingPlacementMode = false
    gameState.repairMode = false
    gameState.sellMode = false
    gameState.attackGroupMode = false
    gameState.attackGroupStart = { x: 0, y: 0 }
    gameState.attackGroupEnd = { x: 0, y: 0 }
    gameState.disableAGFRendering = false
    gameState.selectionActive = false
    gameState.selectionStart = { x: 0, y: 0 }
    gameState.selectionEnd = { x: 0, y: 0 }
    gameState.attackGroupTargets = []
    gameState.altKeyDown = false

    selectedUnits = [
      { id: 'tank-1', type: 'tank', owner: 'player1', health: 100, isBuilding: false, commandQueue: [] }
    ]

    unitCommands = {
      isAttackGroupOperation: false,
      handleAttackCommand: vi.fn()
    }

    mapGrid = []
  })

  describe('constructor', () => {
    it('[U00206] should initialize with default values', () => {
      const newHandler = new AttackGroupHandler()

      expect(newHandler.isAttackGroupSelecting).toBe(false)
      expect(newHandler.attackGroupStartWorld).toEqual({ x: 0, y: 0 })
      expect(newHandler.attackGroupWasDragging).toBe(false)
      expect(newHandler.potentialAttackGroupStart).toEqual({ x: 0, y: 0 })
      expect(newHandler.hasSelectedCombatUnits).toBe(false)
      expect(newHandler.disableAGFRendering).toBe(false)
    })
  })

  describe('shouldStartAttackGroupMode()', () => {
    it('[U08982] does not redirect a mixed selection of game service providers to the combat selection mode', () => {
      const helpers = ['rescueHelicopter', 'ambulance', 'tankerTruck', 'recoveryTank', 'ammunitionTruck', 'fireEngine']
        .map((type, i) => ({ id: 'service-' + i, owner: gameState.humanPlayer, type }))
      expect(handler.shouldStartAttackGroupMode(helpers)).toBe(false)
    })

    it('[U00207] should return true for selected combat units', () => {
      const result = handler.shouldStartAttackGroupMode(selectedUnits)

      expect(result).toBe(true)
    })

    it('[U00208] should return false for empty selection', () => {
      const result = handler.shouldStartAttackGroupMode([])

      expect(result).toBe(false)
    })

    it('[U00209] should return false for null selection', () => {
      const result = handler.shouldStartAttackGroupMode(null)

      expect(result).toBeFalsy()
    })

    it('[U00210] should return false for harvesters', () => {
      const harvesters = [
        { id: 'harvester-1', type: 'harvester', owner: 'player1', health: 100, isBuilding: false }
      ]

      const result = handler.shouldStartAttackGroupMode(harvesters)

      expect(result).toBe(false)
    })

    it('[U00211] should return false for ambulances (service vehicles)', () => {
      const ambulances = [
        { id: 'amb-1', type: 'ambulance', owner: 'player1', health: 100, isBuilding: false }
      ]

      const result = handler.shouldStartAttackGroupMode(ambulances)

      expect(result).toBe(false)
    })

    it('[U00212] should return false for tanker trucks (service vehicles)', () => {
      const tankers = [
        { id: 'tanker-1', type: 'tankerTruck', owner: 'player1', health: 100, isBuilding: false }
      ]

      const result = handler.shouldStartAttackGroupMode(tankers)

      expect(result).toBe(false)
    })

    it('[U00213] should return true for a selected naval transport bulk-load drag', () => {
      const transports = [
        { id: 'ferry-1', type: 'vehicleFerry', owner: 'player1', health: 100, isNaval: true }
      ]

      expect(handler.shouldStartAttackGroupMode(transports)).toBe(true)
    })

    it('[U00214] should return false for recovery tanks (service vehicles)', () => {
      const recoveryTanks = [
        { id: 'rt-1', type: 'recoveryTank', owner: 'player1', health: 100, isBuilding: false }
      ]

      const result = handler.shouldStartAttackGroupMode(recoveryTanks)

      expect(result).toBe(false)
    })

    it('[U00215] should return false for mine sweepers (service vehicles)', () => {
      const sweepers = [
        { id: 'ms-1', type: 'mineSweeper', owner: 'player1', health: 100, isBuilding: false }
      ]

      const result = handler.shouldStartAttackGroupMode(sweepers)

      expect(result).toBe(false)
    })

    it('[U00216] should return false for mine layers (service vehicles)', () => {
      const layers = [
        { id: 'ml-1', type: 'mineLayer', owner: 'player1', health: 100, isBuilding: false }
      ]

      const result = handler.shouldStartAttackGroupMode(layers)

      expect(result).toBe(false)
    })

    it('[U00217] should return false when factory is selected', () => {
      const unitsWithFactory = [
        { id: 'tank-1', type: 'tank', owner: 'player1', health: 100, isBuilding: false },
        { type: 'vehicleFactory', isBuilding: true }
      ]

      const result = handler.shouldStartAttackGroupMode(unitsWithFactory)

      expect(result).toBe(false)
    })

    it('[U00218] should return false in building placement mode', () => {
      gameState.buildingPlacementMode = true

      const result = handler.shouldStartAttackGroupMode(selectedUnits)

      expect(result).toBe(false)
    })

    it('[U00219] should return false in repair mode', () => {
      gameState.repairMode = true

      const result = handler.shouldStartAttackGroupMode(selectedUnits)

      expect(result).toBe(false)
    })

    it('[U00220] should return false in sell mode', () => {
      gameState.sellMode = true

      const result = handler.shouldStartAttackGroupMode(selectedUnits)

      expect(result).toBe(false)
    })

    it('[U00221] should return false when already in attack group mode', () => {
      gameState.attackGroupMode = true

      const result = handler.shouldStartAttackGroupMode(selectedUnits)

      expect(result).toBe(false)
    })

    it('[U00222] should return false for enemy units', () => {
      const enemyUnits = [
        { id: 'enemy-tank', type: 'tank', owner: 'enemy', health: 100, isBuilding: false }
      ]

      const result = handler.shouldStartAttackGroupMode(enemyUnits)

      expect(result).toBe(false)
    })

    it('[U00223] should return true if at least one combat unit among service vehicles', () => {
      const mixedUnits = [
        { id: 'harvester-1', type: 'harvester', owner: 'player1', health: 100, isBuilding: false },
        { id: 'tank-1', type: 'tank', owner: 'player1', health: 100, isBuilding: false },
        { id: 'ambulance-1', type: 'ambulance', owner: 'player1', health: 100, isBuilding: false }
      ]

      const result = handler.shouldStartAttackGroupMode(mixedUnits)

      expect(result).toBe(true)
    })

    it('[U00224] should return true for selected defensive buildings', () => {
      const defensiveBuildings = [
        { id: 'turret-1', type: 'rocketTurret', owner: 'player1', health: 100, isBuilding: true }
      ]

      const result = handler.shouldStartAttackGroupMode(defensiveBuildings)

      expect(result).toBe(true)
    })
  })

  describe('handleMouseUp()', () => {
    it('[U00225] should reset attack group state after handling', () => {
      handler.isAttackGroupSelecting = true
      handler.attackGroupWasDragging = false

      handler.handleMouseUp(100, 100, [], selectedUnits, unitCommands, mapGrid, null)

      expect(handler.isAttackGroupSelecting).toBe(false)
      expect(gameState.attackGroupMode).toBe(false)
    })

    it('[U00226] should call standard command function when not dragging', () => {
      handler.attackGroupWasDragging = false
      const standardCommandFn = vi.fn()

      handler.handleMouseUp(100, 100, [], selectedUnits, unitCommands, mapGrid, standardCommandFn)

      expect(standardCommandFn).toHaveBeenCalledWith(
        100, 100, selectedUnits, unitCommands, mapGrid, gameState.altKeyDown
      )
    })

    it('[U00227] should find and attack enemies in attack group area when dragging', () => {
      handler.attackGroupWasDragging = true
      gameState.attackGroupStart = { x: 0, y: 0 }
      gameState.attackGroupEnd = { x: 100, y: 100 }

      const enemies = [
        { id: 'enemy-1', owner: 'enemy', health: 100, x: 16, y: 16 }
      ]

      handler.handleMouseUp(100, 100, enemies, selectedUnits, unitCommands, mapGrid, null)

      expect(unitCommands.handleAttackCommand).toHaveBeenCalled()
    })

    it('[U07974] routes the recovery tank through AGF without consuming the combat selection', () => {
      handler.attackGroupWasDragging = true
      gameState.attackGroupStart = { x: 0, y: 0 }
      gameState.attackGroupEnd = { x: 100, y: 100 }
      gameState.altKeyDown = false
      const recovery = { id: 'recovery', type: 'recoveryTank', owner: 'player1', health: 100, x: 200, y: 200 }
      const drone = { id: 'drone', type: 'scoutQuadcopter', flightState: 'grounded', owner: 'player1', health: 10, x: 16, y: 16 }
      const enemy = { id: 'foe', owner: 'enemy', health: 100, x: 24, y: 24 }
      const units = [drone, enemy, recovery]
      const recoverGroup = vi.fn(() => true)
      handler.handleMouseUp(100, 100, units, [...selectedUnits, recovery], unitCommands, mapGrid, null, recoverGroup)

      expect(recoverGroup).toHaveBeenCalledExactlyOnceWith([recovery], [drone], units, mapGrid)
      expect(unitCommands.handleAttackCommand).toHaveBeenCalled()
      expect(recovery.attackQueue).toBeUndefined()
    })

    it('[U00228] should queue AGF command with alt key pressed', () => {
      handler.attackGroupWasDragging = true
      gameState.attackGroupStart = { x: 0, y: 0 }
      gameState.attackGroupEnd = { x: 100, y: 100 }
      gameState.altKeyDown = true

      const enemies = [
        { id: 'enemy-1', owner: 'enemy', health: 100, x: 16, y: 16 }
      ]

      handler.handleMouseUp(100, 100, enemies, selectedUnits, unitCommands, mapGrid, null)

      expect(selectedUnits[0].commandQueue.length).toBe(1)
      expect(selectedUnits[0].commandQueue[0].type).toBe('agf')
      expect(markWaypointsAdded).toHaveBeenCalled()
    })

    it('[U00229] should disable AGF rendering temporarily', () => {
      vi.useFakeTimers()

      handler.handleMouseUp(100, 100, [], selectedUnits, unitCommands, mapGrid, null)

      expect(gameState.disableAGFRendering).toBe(true)

      vi.advanceTimersByTime(60)

      expect(gameState.disableAGFRendering).toBe(false)

      vi.useRealTimers()
    })

    it('[U00230] records AGF guard commands when friendlies are boxed', () => {
      handler.attackGroupWasDragging = true
      gameState.attackGroupStart = { x: 0, y: 0 }
      gameState.attackGroupEnd = { x: 100, y: 100 }

      const friendlyTarget = { id: 'ally-1', owner: 'player1', health: 100, x: 16, y: 16 }
      const enemies = [
        friendlyTarget,
        { id: 'enemy-1', owner: 'enemy', health: 100, x: 24, y: 24 }
      ]

      handler.handleMouseUp(100, 100, enemies, selectedUnits, unitCommands, mapGrid, null)

      expect(recordReplayCommand).toHaveBeenCalledWith(expect.objectContaining({
        type: 'unit_command',
        owner: 'player1',
        command: 'guard',
        unitIds: ['tank-1'],
        guardTargetRefs: [{ id: 'ally-1' }]
      }), { source: 'human' })
    })

    it('[U00231] loads boxed ground units into a selected hovercraft without activating guard mode', () => {
      handler.attackGroupWasDragging = true
      gameState.attackGroupStart = { x: 0, y: 0 }
      gameState.attackGroupEnd = { x: 160, y: 160 }
      selectedUnits = [{
        id: 'hovercraft-1',
        type: 'hovercraft',
        owner: 'player1',
        health: 100,
        isNaval: true,
        transportCapacity: 4,
        embarkedUnitIds: []
      }]
      const tank = { id: 'tank-1', type: 'tank_v1', owner: 'player1', health: 100, x: 32, y: 32 }
      const ambulance = { id: 'ambulance-1', type: 'ambulance', owner: 'player1', health: 100, x: 64, y: 64 }
      const apache = { id: 'apache-1', type: 'apache', owner: 'player1', health: 100, isAirUnit: true, x: 96, y: 96 }

      handler.handleMouseUp(160, 160, [selectedUnits[0], tank, ambulance, apache], selectedUnits, unitCommands, mapGrid, null)

      expect(requestTransportLoadGroup).toHaveBeenCalledWith(
        selectedUnits[0],
        [tank, ambulance],
        mapGrid,
        undefined,
        [selectedUnits[0], tank, ambulance, apache]
      )
      expect(activateGroupGuard).not.toHaveBeenCalled()
      expect(selectedUnits[0].guardMode).not.toBe(true)
    })
  })

  describe('resetAttackGroupState()', () => {
    it('[U00232] should reset all attack group state properties', () => {
      handler.isAttackGroupSelecting = true
      handler.attackGroupWasDragging = true
      handler.hasSelectedCombatUnits = true
      handler.potentialAttackGroupStart = { x: 50, y: 50 }
      handler.attackGroupStartWorld = { x: 100, y: 100 }
      gameState.selectionActive = true
      gameState.selectionStart = { x: 10, y: 10 }
      gameState.selectionEnd = { x: 20, y: 20 }

      handler.resetAttackGroupState()

      expect(handler.isAttackGroupSelecting).toBe(false)
      expect(handler.attackGroupWasDragging).toBe(false)
      expect(handler.hasSelectedCombatUnits).toBe(false)
      expect(handler.potentialAttackGroupStart).toEqual({ x: 0, y: 0 })
      expect(handler.attackGroupStartWorld).toEqual({ x: 0, y: 0 })
      expect(gameState.selectionActive).toBe(false)
      expect(gameState.selectionStart).toEqual({ x: 0, y: 0 })
      expect(gameState.selectionEnd).toEqual({ x: 0, y: 0 })
    })
  })

  describe('findEnemyUnitsInAttackGroup()', () => {
    it('[U00233] should find enemy units within attack group bounds', () => {
      gameState.attackGroupStart = { x: 0, y: 0 }
      gameState.attackGroupEnd = { x: 100, y: 100 }

      const units = [
        { id: 'enemy-1', owner: 'enemy', health: 100, x: 16, y: 16 },
        { id: 'enemy-2', owner: 'enemy', health: 100, x: 200, y: 200 }
      ]

      const enemies = handler.findEnemyUnitsInAttackGroup(units)

      expect(enemies.length).toBe(1)
      expect(enemies[0].id).toBe('enemy-1')
    })

    it('[U00234] should not include player units', () => {
      gameState.attackGroupStart = { x: 0, y: 0 }
      gameState.attackGroupEnd = { x: 100, y: 100 }

      const units = [
        { id: 'tank-1', owner: 'player1', health: 100, x: 16, y: 16 },
        { id: 'enemy-1', owner: 'enemy', health: 100, x: 16, y: 16 }
      ]

      const enemies = handler.findEnemyUnitsInAttackGroup(units)

      expect(enemies.length).toBe(1)
      expect(enemies[0].owner).toBe('enemy')
    })

    it('[U00235] should not include dead units', () => {
      gameState.attackGroupStart = { x: 0, y: 0 }
      gameState.attackGroupEnd = { x: 100, y: 100 }

      const units = [
        { id: 'enemy-1', owner: 'enemy', health: 0, x: 16, y: 16 }
      ]

      const enemies = handler.findEnemyUnitsInAttackGroup(units)

      expect(enemies.length).toBe(0)
    })

    it('[U00236] should include enemy buildings within bounds', () => {
      gameState.attackGroupStart = { x: 0, y: 0 }
      gameState.attackGroupEnd = { x: 200, y: 200 }
      gameState.buildings = [
        { id: 'enemy-building', owner: 'enemy', health: 500, x: 2, y: 2, width: 2, height: 2 }
      ]

      const enemies = handler.findEnemyUnitsInAttackGroup([])

      expect(enemies.length).toBe(1)
      expect(enemies[0].id).toBe('enemy-building')
    })

    it('[U00237] should handle inverted attack group bounds', () => {
      gameState.attackGroupStart = { x: 100, y: 100 }
      gameState.attackGroupEnd = { x: 0, y: 0 }

      const units = [
        { id: 'enemy-1', owner: 'enemy', health: 100, x: 16, y: 16 }
      ]

      const enemies = handler.findEnemyUnitsInAttackGroup(units)

      expect(enemies.length).toBe(1)
    })

    it('[U00238] should handle "player" owner as human player', () => {
      gameState.humanPlayer = 'player1'
      gameState.attackGroupStart = { x: 0, y: 0 }
      gameState.attackGroupEnd = { x: 100, y: 100 }

      const units = [
        { id: 'unit-1', owner: 'player', health: 100, x: 16, y: 16 },
        { id: 'enemy-1', owner: 'enemy', health: 100, x: 16, y: 16 }
      ]

      const enemies = handler.findEnemyUnitsInAttackGroup(units)

      expect(enemies.length).toBe(1)
      expect(enemies[0].owner).toBe('enemy')
    })
  })

  describe('setupAttackQueue()', () => {
    it('[U00239] should set up attack queue for combat units', () => {
      const enemyTargets = [
        { id: 'enemy-1', owner: 'enemy', health: 100 },
        { id: 'enemy-2', owner: 'enemy', health: 100 }
      ]

      handler.setupAttackQueue(selectedUnits, enemyTargets, unitCommands, mapGrid)

      expect(selectedUnits[0].attackQueue.length).toBe(2)
      expect(selectedUnits[0].target).toBe(enemyTargets[0])
    })

    it('[U00240] should filter out harvesters from combat units', () => {
      const mixedUnits = [
        { id: 'harvester-1', type: 'harvester', owner: 'player1', attackQueue: [] },
        { id: 'tank-1', type: 'tank', owner: 'player1', attackQueue: [] }
      ]
      const enemyTargets = [
        { id: 'enemy-1', owner: 'enemy', health: 100 }
      ]

      handler.setupAttackQueue(mixedUnits, enemyTargets, unitCommands, mapGrid)

      expect(mixedUnits[0].attackQueue.length).toBe(0) // Harvester unchanged
      expect(mixedUnits[1].attackQueue.length).toBe(1) // Tank has attack queue
    })

    it('[U00241] should clear previous target before setting new attack queue', () => {
      selectedUnits[0].target = { id: 'old-target' }
      const enemyTargets = [
        { id: 'enemy-1', owner: 'enemy', health: 100 }
      ]

      handler.setupAttackQueue(selectedUnits, enemyTargets, unitCommands, mapGrid)

      expect(selectedUnits[0].target).toBe(enemyTargets[0])
    })

    it('[U00242] should call handleAttackCommand with first target', () => {
      const enemyTargets = [
        { id: 'enemy-1', owner: 'enemy', health: 100 }
      ]

      handler.setupAttackQueue(selectedUnits, enemyTargets, unitCommands, mapGrid)

      expect(unitCommands.handleAttackCommand).toHaveBeenCalledWith(
        expect.any(Array),
        enemyTargets[0],
        mapGrid,
        false
      )
    })

    it('[U00243] should set attackGroupTargets in gameState', () => {
      const enemyTargets = [
        { id: 'enemy-1', owner: 'enemy', health: 100 }
      ]

      handler.setupAttackQueue(selectedUnits, enemyTargets, unitCommands, mapGrid)

      expect(gameState.attackGroupTargets).toEqual(enemyTargets)
    })

    it('[U00244] should set and reset isAttackGroupOperation flag', () => {
      const enemyTargets = [
        { id: 'enemy-1', owner: 'enemy', health: 100 }
      ]

      handler.setupAttackQueue(selectedUnits, enemyTargets, unitCommands, mapGrid)

      // After setupAttackQueue completes, flag should be reset
      expect(unitCommands.isAttackGroupOperation).toBe(false)
    })

    it('[U00245] queues AGF targets for selected defensive buildings with newest queued target first', () => {
      const turret = {
        id: 'turret-1',
        type: 'rocketTurret',
        owner: 'player1',
        isBuilding: true,
        holdFire: true,
        forcedAttackTarget: null,
        forcedAttackQueue: []
      }
      const targets = [
        { id: 'enemy-1', owner: 'enemy', health: 100 },
        { id: 'enemy-2', owner: 'enemy', health: 100 }
      ]

      handler.setupAttackQueue([turret], targets, unitCommands, mapGrid)

      expect(turret.holdFire).toBe(false)
      expect(turret.forcedAttack).toBe(true)
      expect(turret.forcedAttackTarget).toBe(targets[1])
      expect(turret.forcedAttackQueue).toEqual([targets[0]])
    })

  })

  it('[U00246] prepends newly queued AGF targets ahead of existing building forced queue entries', () => {
    const turret = {
      id: 'turret-2',
      type: 'rocketTurret',
      owner: 'player1',
      isBuilding: true,
      holdFire: false,
      forcedAttackTarget: { id: 'enemy-active', owner: 'enemy', health: 100 },
      forcedAttackQueue: [
        { id: 'enemy-old-1', owner: 'enemy', health: 100 },
        { id: 'enemy-old-2', owner: 'enemy', health: 100 }
      ]
    }
    const targets = [
      { id: 'enemy-new-1', owner: 'enemy', health: 100 },
      { id: 'enemy-new-2', owner: 'enemy', health: 100 }
    ]

    handler.setupAttackQueue([turret], targets, unitCommands, mapGrid)

    expect(turret.forcedAttackTarget.id).toBe('enemy-new-2')
    expect(turret.forcedAttackQueue.map(target => target.id)).toEqual([
      'enemy-new-1',
      'enemy-active',
      'enemy-old-1',
      'enemy-old-2'
    ])
  })


  describe('shouldDisableAGFRendering()', () => {
    it('[U00247] should return the disableAGFRendering flag', () => {
      handler.disableAGFRendering = true
      expect(handler.shouldDisableAGFRendering()).toBe(true)

      handler.disableAGFRendering = false
      expect(handler.shouldDisableAGFRendering()).toBe(false)
    })
  })

  describe('updateAGFCapability()', () => {
    it('[U00248] should update hasSelectedCombatUnits based on selection', () => {
      handler.hasSelectedCombatUnits = false

      handler.updateAGFCapability(selectedUnits)

      expect(handler.hasSelectedCombatUnits).toBe(true)
    })

    it('[U00249] should set false when no combat units selected', () => {
      handler.hasSelectedCombatUnits = true
      const nonCombatUnits = [
        { type: 'harvester', owner: 'player1', isBuilding: false }
      ]

      handler.updateAGFCapability(nonCombatUnits)

      expect(handler.hasSelectedCombatUnits).toBe(false)
    })
  })
})

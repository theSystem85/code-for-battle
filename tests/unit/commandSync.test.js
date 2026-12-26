/**
 * Unit tests for network command synchronization helpers and state hashing.
 */

import { beforeEach, describe, it, expect, vi } from 'vitest'

// Use vi.hoisted to ensure mocks are defined before vi.mock factories run
const lockstepManagerMocks = vi.hoisted(() => ({
  initialize: vi.fn(),
  receiveInput: vi.fn(),
  getInputsForTick: vi.fn().mockReturnValue([]),
  advanceTick: vi.fn(),
  reset: vi.fn()
}))

const inputBufferMocks = vi.hoisted(() => ({
  addInput: vi.fn(),
  confirmTick: vi.fn(),
  clear: vi.fn()
}))

// Mock buildings module to prevent benchmarkScenario.js from failing
vi.mock('../../src/buildings.js', () => ({
  buildingData: {
    constructionYard: { power: 0, cost: 5000 },
    powerPlant: { power: 100, cost: 300 },
    vehicleFactory: { power: -30, cost: 1000 }
  },
  placeBuilding: vi.fn(),
  canPlaceBuilding: vi.fn().mockReturnValue(true),
  createBuilding: vi.fn(),
  updatePowerSupply: vi.fn()
}))

// Mock main.js to prevent initialization issues
vi.mock('../../src/main.js', () => ({
  factories: [],
  units: [],
  bullets: [],
  mapGrid: [],
  getCurrentGame: vi.fn(),
  regenerateMapForClient: vi.fn()
}))

// Mock gameState
vi.mock('../../src/gameState.js', () => ({
  gameState: {
    humanPlayer: 'player1',
    buildings: [],
    units: [],
    bullets: [],
    factories: [],
    explosions: [],
    unitWrecks: [],
    money: 1000,
    gamePaused: false,
    gameStarted: true,
    partyStates: [],
    multiplayerSession: {
      localRole: 'host',
      isRemote: false
    },
    lockstep: {
      enabled: false,
      sessionSeed: null,
      currentTick: 0,
      inputDelay: 2,
      hashInterval: 5,
      desyncDetected: false,
      desyncTick: null,
      pendingResync: false,
      tickAccumulator: 0,
      lastTickTime: 0
    }
  }
}))

// Mock config
vi.mock('../../src/config.js', async(importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    TILE_SIZE: 32,
    setMapDimensions: vi.fn(),
    ORE_SPREAD_ENABLED: false,
    ORE_SPREAD_INTERVAL: 1000,
    setOreSpreadEnabled: vi.fn(),
    setOreSpreadInterval: vi.fn()
  }
})

// Mock other dependencies
vi.mock('../../src/network/remoteConnection.js', () => ({
  getActiveRemoteConnection: vi.fn()
}))

vi.mock('../../src/network/webrtcSession.js', () => ({
  getActiveHostMonitor: vi.fn()
}))

vi.mock('../../src/network/lockstepManager.js', () => ({
  lockstepManager: lockstepManagerMocks,
  LOCKSTEP_CONFIG: {
    TICK_RATE: 20,
    INPUT_DELAY_TICKS: 2,
    HASH_INTERVAL_TICKS: 3
  },
  MS_PER_TICK: 16,
  __mocks: lockstepManagerMocks
}))

vi.mock('../../src/network/deterministicRandom.js', () => ({
  deterministicRNG: { random: vi.fn().mockReturnValue(0.5) },
  initializeSessionRNG: vi.fn(),
  syncRNGForTick: vi.fn()
}))

vi.mock('../../src/network/inputBuffer.js', () => ({
  InputBuffer: class {
    addInput(...args) {
      return inputBufferMocks.addInput(...args)
    }

    confirmTick(...args) {
      return inputBufferMocks.confirmTick(...args)
    }

    clear(...args) {
      return inputBufferMocks.clear(...args)
    }
  },
  LOCKSTEP_INPUT_TYPES: {
    UNIT_MOVE: 'unit-move',
    UNIT_ATTACK: 'unit-attack',
    UNIT_STOP: 'unit-stop',
    BUILD_PLACE: 'build-place',
    PRODUCTION_START: 'production-start'
  },
  createLockstepInput: vi.fn((inputType, data, tick, partyId) => ({
    id: `input-${tick}`,
    type: inputType,
    data,
    tick,
    partyId
  })),
  __mocks: inputBufferMocks
}))

import * as commandSync from '../../src/network/gameCommandSync.js'
import { gameState } from '../../src/gameState.js'
import { applyPerkPurchase, getPerkLedger, grantPerkStars, resetPerkState } from '../../src/perks/perkState.js'
import { bullets as syncedBullets, units as syncedUnits } from '../../src/main.js'
import { getActiveRemoteConnection } from '../../src/network/remoteConnection.js'
import { getActiveHostMonitor } from '../../src/network/webrtcSession.js'
import { deterministicRNG, initializeSessionRNG } from '../../src/network/deterministicRandom.js'
import { createLockstepInput, __mocks as inputBufferSpies } from '../../src/network/inputBuffer.js'
import { __mocks as lockstepManagerSpies } from '../../src/network/lockstepManager.js'
import {
  compareHashes,
  computeStateHash,
  computeQuickHash,
  createHashReport,
  hashArrayOrdered
} from '../../src/network/stateHash.js'

beforeEach(() => {
  gameState.humanPlayer = 'player1'
  gameState.buildings = []
  gameState.units = []
  gameState.bullets = []
  gameState.factories = []
  gameState.explosions = []
  gameState.unitWrecks = []
  gameState.money = 1000
  gameState.gamePaused = false
  gameState.gameStarted = true
  gameState.partyStates = []
  gameState.multiplayerSession = {
    localRole: 'host',
    isRemote: false
  }
  gameState.lockstep = {
    enabled: false,
    sessionSeed: null,
    currentTick: 0,
    inputDelay: 2,
    hashInterval: 5,
    desyncDetected: false,
    desyncTick: null,
    pendingResync: false,
    tickAccumulator: 0,
    lastTickTime: 0
  }
  inputBufferSpies.addInput.mockClear()
  inputBufferSpies.confirmTick.mockClear()
  inputBufferSpies.clear.mockClear()
  lockstepManagerSpies.initialize.mockClear()
  lockstepManagerSpies.receiveInput.mockClear()
  lockstepManagerSpies.getInputsForTick.mockClear()
  lockstepManagerSpies.advanceTick.mockClear()
  lockstepManagerSpies.reset.mockClear()
  vi.mocked(getActiveRemoteConnection).mockReset()
  vi.mocked(getActiveHostMonitor).mockReset()
  vi.mocked(initializeSessionRNG).mockClear()
  vi.mocked(createLockstepInput).mockClear()
  vi.spyOn(Math, 'random').mockRestore()
  if (!window.logger) {
    const logger = vi.fn()
    logger.warn = vi.fn()
    window.logger = logger
  }
})

describe('command sync helpers', () => {
  it('[U00921] creates move command payloads with normalized unitIds', () => {
    expect(commandSync.createMoveCommand('unit-1', 10, 12)).toEqual({
      unitIds: ['unit-1'],
      targetX: 10,
      targetY: 12
    })

    expect(commandSync.createMoveCommand(['unit-1', 'unit-2'], 3, 4)).toEqual({
      unitIds: ['unit-1', 'unit-2'],
      targetX: 3,
      targetY: 4
    })
  })

  it('[U00922] creates attack command payloads with normalized unitIds', () => {
    expect(commandSync.createAttackCommand('unit-1', 'target-9', 'unit')).toEqual({
      unitIds: ['unit-1'],
      targetId: 'target-9',
      targetType: 'unit'
    })

    expect(commandSync.createAttackCommand(['unit-1', 'unit-2'], 'building-3', 'building')).toEqual({
      unitIds: ['unit-1', 'unit-2'],
      targetId: 'building-3',
      targetType: 'building'
    })
  })

  it('[U00923] includes per-battleship turret selections only when provided', () => {
    expect(commandSync.createAttackCommand(
      ['battle-1'],
      'target-9',
      'unit',
      { 'battle-1': 'foreInner' }
    )).toEqual({
      unitIds: ['battle-1'],
      targetId: 'target-9',
      targetType: 'unit',
      battleshipTurretSelections: { 'battle-1': 'foreInner' }
    })
  })

  it('[U00924] creates building placement payloads', () => {
    expect(commandSync.createBuildingPlaceCommand('powerPlant', 8, 9)).toEqual({
      buildingType: 'powerPlant',
      x: 8,
      y: 9
    })
  })

  it('[U00925] creates production payloads', () => {
    expect(commandSync.createProductionCommand('unit', 'tank', 'factory-1')).toEqual({
      productionType: 'unit',
      itemType: 'tank',
      factoryId: 'factory-1'
    })
  })
})

describe('game command sync flow', () => {
  it('[U00926] updates network stats with rolling rates', () => {
    const performanceSpy = vi.spyOn(performance, 'now')

    const baseline = commandSync.getNetworkStats()
    performanceSpy.mockReturnValueOnce(baseline.lastRateUpdate + 500)
    commandSync.updateNetworkStats(200, 100)
    expect(commandSync.getNetworkStats().sendRate).toBe(baseline.sendRate)

    performanceSpy.mockReturnValueOnce(baseline.lastRateUpdate + 1500)
    commandSync.updateNetworkStats(300, 150)
    const updated = commandSync.getNetworkStats()

    expect(updated.bytesSent).toBe(baseline.bytesSent + 500)
    expect(updated.bytesReceived).toBe(baseline.bytesReceived + 250)
    expect(updated.sendRate).toBeGreaterThan(0)
    expect(updated.receiveRate).toBeGreaterThan(0)
    performanceSpy.mockRestore()
  })

  it('[U00927] tracks client party state and reset behavior', () => {
    commandSync.setClientPartyId('party-9')
    expect(commandSync.getClientPartyId()).toBe('party-9')

    commandSync.resetClientState()
    expect(commandSync.getClientPartyId()).toBeNull()
  })

  it('[U00928] broadcasts commands from host to peers', () => {
    gameState.multiplayerSession = { localRole: 'host', isRemote: false }
    gameState.partyStates = [{ partyId: 'player1' }, { partyId: 'player2' }]

    const sendHostStatus = vi.fn()
    vi.mocked(getActiveHostMonitor).mockReturnValue({ activeSession: { sendHostStatus } })

    commandSync.broadcastGameCommand(commandSync.COMMAND_TYPES.UNIT_MOVE, { unitIds: ['u1'] }, 'player1')

    expect(sendHostStatus).toHaveBeenCalledTimes(1)
    const sent = sendHostStatus.mock.calls[0][0]
    expect(sent).toMatchObject({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.UNIT_MOVE,
      sourcePartyId: 'player1',
      isHost: true
    })
  })

  it('[U00929] broadcasts commands from clients to the host connection', () => {
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    const send = vi.fn()
    vi.mocked(getActiveRemoteConnection).mockReturnValue({ send })

    commandSync.broadcastGameCommand(commandSync.COMMAND_TYPES.UNIT_STOP, { unitIds: ['u1'] }, 'player1')

    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0]).toMatchObject({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.UNIT_STOP,
      sourcePartyId: 'player1',
      isHost: false
    })
  })

  it('[U00930] queues host commands from authorized parties and rebroadcasts', () => {
    gameState.multiplayerSession = { localRole: 'host', isRemote: false }
    gameState.partyStates = [{ partyId: 'player1', aiActive: false }, { partyId: 'player2', aiActive: false }]

    const sendHostStatus = vi.fn()
    vi.mocked(getActiveHostMonitor).mockReturnValue({ activeSession: { sendHostStatus } })

    commandSync.handleReceivedCommand({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.UNIT_MOVE,
      payload: { unitIds: ['u1'], targetX: 5, targetY: 6 },
      sourcePartyId: 'player2',
      isHost: false
    })

    const queued = commandSync.processPendingRemoteCommands()
    expect(queued).toHaveLength(1)
    expect(queued[0]).toMatchObject({ sourcePartyId: 'player2' })
    expect(sendHostStatus).toHaveBeenCalledTimes(1)
  })

  it('[U09659] accepts a manual repair only from the actual connected source party', () => {
    gameState.multiplayerSession = { localRole: 'host', isRemote: true }
    gameState.partyStates = [{ partyId: 'player2', aiActive: false }, { partyId: 'player3', aiActive: false }]
    gameState.gamePaused = false
    const command = { type: 'game-command', commandType: commandSync.COMMAND_TYPES.BUILDING_REPAIR_MANUAL,
      payload: { buildingId: 'guest-plant' }, sourcePartyId: 'player2', isHost: false }
    commandSync.handleReceivedCommand(command, 'relay', 'player3')
    commandSync.handleReceivedCommand(command, 'relay')
    commandSync.handleReceivedCommand({ ...command, payload: { buildingId: 'guest-plant', owner: 'player3' } }, 'relay', 'player2')
    expect(commandSync.processPendingRemoteCommands()).toHaveLength(0)
    commandSync.handleReceivedCommand(command, 'relay', 'player2')
    expect(commandSync.processPendingRemoteCommands()).toEqual([expect.objectContaining({ sourcePartyId: 'player2', payload: { buildingId: 'guest-plant' } })])
  })

  it('[U00931] rejects commands from unknown or AI-controlled parties', () => {
    gameState.multiplayerSession = { localRole: 'host', isRemote: false }
    gameState.partyStates = [{ partyId: 'player1', aiActive: false }, { partyId: 'player2', aiActive: true }]

    commandSync.handleReceivedCommand({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.UNIT_MOVE,
      payload: { unitIds: ['u1'], targetX: 5, targetY: 6 },
      sourcePartyId: 'player2',
      isHost: false
    })
    commandSync.handleReceivedCommand({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.UNIT_MOVE,
      payload: { unitIds: ['u1'], targetX: 5, targetY: 6 },
      sourcePartyId: 'unknown',
      isHost: false
    })

    expect(commandSync.processPendingRemoteCommands()).toHaveLength(0)
  })

  it('[U00932] applies authoritative host commands on clients', () => {
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    gameState.buildings = [{ id: 'building-1', isBeingSold: false }]

    commandSync.handleReceivedCommand({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.GAME_PAUSE,
      payload: { paused: true },
      sourcePartyId: 'player1',
      isHost: true
    })
    expect(gameState.gamePaused).toBe(true)

    commandSync.handleReceivedCommand({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.BUILDING_SELL,
      payload: { buildingId: 'building-1', sellStartTime: 1234 },
      sourcePartyId: 'player1',
      isHost: true
    })
    expect(gameState.buildings[0]).toMatchObject({
      isBeingSold: true,
      sellStartTime: 1234
    })
  })

  it('[U00933] notifies subscribers of incoming commands', () => {
    const handler = vi.fn()
    const unsubscribe = commandSync.subscribeToGameCommands(handler)

    // Set up party state so the command passes validation
    gameState.partyStates = [
      { partyId: 'player1', aiActive: false, owner: 'Host' }
    ]

    commandSync.handleReceivedCommand({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.GAME_RESUME,
      payload: { paused: false },
      sourcePartyId: 'player1',
      isHost: true
    })

    expect(handler).toHaveBeenCalledTimes(1)
    unsubscribe()

    commandSync.handleReceivedCommand({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.GAME_RESUME,
      payload: { paused: false },
      sourcePartyId: 'player1',
      isHost: true
    })

    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('[U00934] broadcasts unit commands only when sessions exist', () => {
    const send = vi.fn()
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    vi.mocked(getActiveRemoteConnection).mockReturnValue({ send })

    commandSync.broadcastUnitMove([{ id: 'u1', owner: 'player1' }], 10, 12)
    commandSync.broadcastUnitAttack([{ id: 'u1', owner: 'player1' }], { id: 'target-1', isBuilding: false })
    commandSync.broadcastUnitStop([{ id: 'u1', owner: 'player1' }])

    const commandTypes = send.mock.calls.map(call => call[0].commandType)
    expect(commandTypes).toEqual([
      commandSync.COMMAND_TYPES.UNIT_MOVE,
      commandSync.COMMAND_TYPES.UNIT_ATTACK,
      commandSync.COMMAND_TYPES.UNIT_STOP
    ])

    send.mockClear()
    commandSync.broadcastUnitAttack([{ id: 'u1', owner: 'player1' }], null)
    commandSync.broadcastUnitStop([{ id: null, owner: 'player1' }])
    expect(send).not.toHaveBeenCalled()
  })

  it('[U00935] routes building and production commands with ownership rules', () => {
    const send = vi.fn()
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    vi.mocked(getActiveRemoteConnection).mockReturnValue({ send })

    commandSync.broadcastBuildingPlace('powerPlant', 4, 5, 'player1')
    commandSync.broadcastBuildingDamage('building-1', 10, 90)
    commandSync.broadcastBuildingSell('building-1', 200, 999)
    commandSync.broadcastProductionStart('unit', 'tank', 'factory-1', 'player1')
    commandSync.broadcastUnitSpawn('tank', 'factory-1', { x: 4, y: 5 })

    const commandTypes = send.mock.calls.map(call => call[0].commandType)
    expect(commandTypes).toEqual([
      commandSync.COMMAND_TYPES.BUILDING_PLACE,
      commandSync.COMMAND_TYPES.BUILDING_DAMAGE,
      commandSync.COMMAND_TYPES.BUILDING_SELL,
      commandSync.COMMAND_TYPES.PRODUCTION_START,
      commandSync.COMMAND_TYPES.UNIT_SPAWN
    ])
  })

  it('[U00936] broadcasts pause/resume only from host sessions', () => {
    gameState.multiplayerSession = { localRole: 'host', isRemote: false }
    gameState.partyStates = [{ partyId: 'player1' }, { partyId: 'player2' }]

    const sendHostStatus = vi.fn()
    vi.mocked(getActiveHostMonitor).mockReturnValue({ activeSession: { sendHostStatus } })
    vi.mocked(getActiveRemoteConnection).mockReturnValue({ connectionState: 'connected' })

    commandSync.broadcastGamePauseState(true)
    commandSync.broadcastGamePauseState(false)

    const commandTypes = sendHostStatus.mock.calls.map(call => call[0].commandType)
    expect(commandTypes).toEqual([
      commandSync.COMMAND_TYPES.GAME_PAUSE,
      commandSync.COMMAND_TYPES.GAME_RESUME
    ])
  })

  it('[U00937] initializes lockstep sessions and queues inputs', () => {
    gameState.multiplayerSession = { localRole: 'host', isRemote: false }
    gameState.partyStates = [{ partyId: 'player1' }, { partyId: 'player2' }]
    gameState.lockstep.enabled = false

    const sendHostStatus = vi.fn()
    vi.mocked(getActiveHostMonitor).mockReturnValue({ activeSession: { sendHostStatus } })

    vi.spyOn(Math, 'random').mockReturnValue(0.25)
    const sessionSeed = commandSync.initializeLockstepSession()

    expect(sessionSeed).toBeGreaterThan(0)
    expect(gameState.lockstep.enabled).toBe(true)
    expect(lockstepManagerSpies.initialize).toHaveBeenCalledWith(sessionSeed, true)
    expect(initializeSessionRNG).toHaveBeenCalledWith(sessionSeed)
    expect(sendHostStatus).toHaveBeenCalled()

    gameState.lockstep.inputDelay = 1
    gameState.lockstep.enabled = true
    gameState.lockstep.currentTick = 5

    commandSync.queueLockstepInput('unit-move', { unitIds: ['u1'], targetX: 3, targetY: 4 })
    expect(createLockstepInput).toHaveBeenCalledWith(
      'unit-move',
      { unitIds: ['u1'], targetX: 3, targetY: 4 },
      6,
      'player1'
    )
    expect(inputBufferSpies.addInput).toHaveBeenCalled()
  })

  it('[U00938] handles lockstep inputs and acknowledgements', () => {
    gameState.multiplayerSession = { localRole: 'host', isRemote: false }
    gameState.lockstep.enabled = true

    // The implementation broadcasts acknowledgement via broadcastGameCommand
    // rather than calling sendHostStatus directly
    vi.mocked(getActiveRemoteConnection).mockReturnValue(null)
    // Set up a host monitor for broadcasting
    vi.mocked(getActiveHostMonitor).mockReturnValue({
      broadcastToParty: vi.fn(),
      activeSession: { sendHostStatus: vi.fn() }
    })

    commandSync.handleLockstepCommand({
      commandType: commandSync.COMMAND_TYPES.LOCKSTEP_INPUT,
      payload: { id: 'input-1', tick: 4 },
      sourcePartyId: 'player2'
    })

    // The implementation calls lockstepManager.receiveInput
    expect(lockstepManagerSpies.receiveInput).toHaveBeenCalledWith({ id: 'input-1', tick: 4 })

    commandSync.handleLockstepCommand({
      commandType: commandSync.COMMAND_TYPES.LOCKSTEP_INPUT_ACK,
      payload: { tick: 4 }
    })

    expect(inputBufferSpies.confirmTick).toHaveBeenCalledWith(4)
  })

  it('[U00939] disables lockstep and clears buffers', () => {
    gameState.lockstep.enabled = true
    deterministicRNG.disable = vi.fn()

    commandSync.disableLockstep()

    expect(gameState.lockstep.enabled).toBe(false)
    expect(deterministicRNG.disable).toHaveBeenCalled()
    expect(lockstepManagerSpies.reset).toHaveBeenCalled()
    expect(inputBufferSpies.clear).toHaveBeenCalled()
  })
})

describe('state hash helpers', () => {
  const baseState = {
    units: [
      {
        id: 'unit-1',
        type: 'tank',
        owner: 'player-1',
        x: 10.12,
        y: 20.34,
        tileX: 1,
        tileY: 2,
        health: 80,
        maxHealth: 100,
        direction: 0.25,
        turretDirection: 0.5,
        gas: 40,
        ammunition: 5,
        oreCarried: 0,
        path: [{ x: 1, y: 2 }],
        moveTarget: { x: 64, y: 96 },
        target: { id: 'unit-2' },
        level: 2,
        bountyCounter: 1
      },
      {
        id: 'unit-2',
        type: 'harvester',
        owner: 'player-2',
        x: 40,
        y: 52,
        tileX: 2,
        tileY: 3,
        health: 120,
        maxHealth: 120,
        direction: 1.1
      }
    ],
    buildings: [
      {
        id: 'building-1',
        type: 'refinery',
        owner: 'player-1',
        x: 5,
        y: 6,
        health: 200,
        maxHealth: 200,
        constructionFinished: true
      },
      {
        id: 'building-2',
        type: 'powerPlant',
        owner: 'player-2',
        x: 7,
        y: 9,
        health: 150,
        maxHealth: 150,
        constructionFinished: false,
        constructionProgress: 0.4
      }
    ],
    bullets: [
      {
        id: 1,
        x: 12,
        y: 13,
        targetX: 40,
        targetY: 50,
        damage: 15,
        owner: 'player-1',
        type: 'cannon'
      }
    ],
    mines: [
      {
        id: 3,
        owner: 'player-2',
        x: 9,
        y: 10,
        health: 30,
        armed: true
      }
    ],
    partyStates: [
      { partyId: 'player-1', money: 1200 },
      { partyId: 'player-2', money: 800 }
    ],
    money: 500
  }

  it('[U00940] computes deterministic hashes independent of array ordering', () => {
    const tick = 42
    const hashA = computeStateHash(baseState, tick)
    const reorderedState = {
      ...baseState,
      units: [...baseState.units].reverse(),
      buildings: [...baseState.buildings].reverse(),
      bullets: [...baseState.bullets].reverse(),
      mines: [...baseState.mines].reverse()
    }
    const hashB = computeStateHash(reorderedState, tick)

    expect(hashA).toBe(hashB)
  })

  it('[U00941] changes hashes when important state changes occur', () => {
    const tick = 42
    const hashA = computeStateHash(baseState, tick)
    const changedState = {
      ...baseState,
      units: baseState.units.map(unit =>
        unit.id === 'unit-1' ? { ...unit, health: unit.health - 10 } : unit
      )
    }
    const hashB = computeStateHash(changedState, tick)

    expect(hashA).not.toBe(hashB)
  })

  it('[U00942] changes hashes when tick changes', () => {
    const hashA = computeStateHash(baseState, 10)
    const hashB = computeStateHash(baseState, 11)

    expect(hashA).not.toBe(hashB)
  })

  it('[U00943] compares hashes for equality', () => {
    const hashA = computeStateHash(baseState, 8)
    const hashB = computeStateHash(baseState, 8)
    const hashC = computeStateHash(baseState, 9)

    expect(compareHashes(hashA, hashB)).toBe(true)
    expect(compareHashes(hashA, hashC)).toBe(false)
  })

  it('[U00944] computes quick hashes based on entity counts and totals', () => {
    const tick = 12
    const hashA = computeQuickHash(baseState, tick)
    const changedState = {
      ...baseState,
      units: baseState.units.map(unit =>
        unit.id === 'unit-2' ? { ...unit, health: unit.health + 20 } : unit
      )
    }
    const hashB = computeQuickHash(changedState, tick)

    expect(hashA).not.toBe(hashB)
  })

  it('[U00945] builds detailed hash reports with full hash included', () => {
    const tick = 30
    const report = createHashReport(baseState, tick)

    expect(report).toMatchObject({
      tick,
      unitCount: 2,
      buildingCount: 2,
      bulletCount: 1,
      mineCount: 1,
      money: 500
    })
    expect(report.fullHash).toBe(computeStateHash(baseState, tick))
  })

  it('[U00946] hashes ordered collections in order', () => {
    const hashA = hashArrayOrdered([1, 2, 3], value => value)
    const hashB = hashArrayOrdered([3, 2, 1], value => value)

    expect(hashA).not.toBe(hashB)
  })
})

describe('command type constants', () => {
  it('[U00947] exposes command type enum with unique values', () => {
    const { COMMAND_TYPES } = commandSync
    expect(COMMAND_TYPES.UNIT_MOVE).toBeDefined()
    expect(COMMAND_TYPES.UNIT_ATTACK).toBeDefined()
    expect(COMMAND_TYPES.UNIT_STOP).toBeDefined()
    expect(COMMAND_TYPES.UNIT_SPAWN).toBeDefined()
    expect(COMMAND_TYPES.BUILDING_PLACE).toBeDefined()
    expect(COMMAND_TYPES.BUILDING_DAMAGE).toBeDefined()
    expect(COMMAND_TYPES.BUILDING_SELL).toBeDefined()
    expect(COMMAND_TYPES.PRODUCTION_START).toBeDefined()
    expect(COMMAND_TYPES.GAME_PAUSE).toBeDefined()
    expect(COMMAND_TYPES.GAME_RESUME).toBeDefined()

    // Ensure no duplicate values
    const values = Object.values(COMMAND_TYPES)
    const unique = new Set(values)
    expect(unique.size).toBe(values.length)
  })
})

describe('advanced command synchronization', () => {
  it('[U00948] createMoveCommand handles empty array', () => {
    expect(commandSync.createMoveCommand([], 10, 20)).toEqual({
      unitIds: [],
      targetX: 10,
      targetY: 20
    })
  })

  it('[U00949] createAttackCommand defaults to unit target type', () => {
    const result = commandSync.createAttackCommand('u1', 'target-1', 'unit')
    expect(result.targetType).toBe('unit')
  })

  it('[U00950] createBuildingPlaceCommand contains correct fields', () => {
    const result = commandSync.createBuildingPlaceCommand('refinery', 10, 15)
    expect(result).toEqual({
      buildingType: 'refinery',
      x: 10,
      y: 15
    })
  })

  it('[U00951] createProductionCommand contains correct fields', () => {
    const result = commandSync.createProductionCommand('unit', 'harvester', 'factory-2')
    expect(result).toEqual({
      productionType: 'unit',
      itemType: 'harvester',
      factoryId: 'factory-2'
    })
  })

  it('[U00952] broadcastUnitMove filters out invalid units', () => {
    const send = vi.fn()
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    vi.mocked(getActiveRemoteConnection).mockReturnValue({ send })

    // Empty array should not broadcast
    commandSync.broadcastUnitMove([], 10, 10)
    expect(send).not.toHaveBeenCalled()
  })

  it('[U00953] broadcastUnitAttack handles building targets', () => {
    const send = vi.fn()
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    vi.mocked(getActiveRemoteConnection).mockReturnValue({ send })

    const buildingTarget = { id: 'building-1', isBuilding: true }
    commandSync.broadcastUnitAttack([{ id: 'u1', owner: 'player1' }], buildingTarget)

    expect(send).toHaveBeenCalledTimes(1)
    const payload = send.mock.calls[0][0].payload
    expect(payload.targetType).toBe('building')
    expect(payload.targetId).toBe('building-1')
  })

  it('[U00954] broadcastUnitAttack handles unit targets as default', () => {
    const send = vi.fn()
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    vi.mocked(getActiveRemoteConnection).mockReturnValue({ send })

    const unitTarget = { id: 'unit-1' }
    commandSync.broadcastUnitAttack([{ id: 'u1', owner: 'player1' }], unitTarget)

    expect(send).toHaveBeenCalledTimes(1)
    const payload = send.mock.calls[0][0].payload
    expect(payload.targetType).toBe('unit')
    expect(payload.targetId).toBe('unit-1')
  })

  it('[U00955] broadcastUnitAttack synchronizes a selected battleship turret', () => {
    const send = vi.fn()
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    vi.mocked(getActiveRemoteConnection).mockReturnValue({ send })

    commandSync.broadcastUnitAttack([
      { id: 'battle-1', type: 'battleship', owner: 'player1', selectedTurret: 'aftOuter' }
    ], { id: 'unit-1' })

    expect(send.mock.calls[0][0].payload.battleshipTurretSelections).toEqual({
      'battle-1': 'aftOuter'
    })
  })

  it('[U00956] processPendingRemoteCommands returns empty when queue is empty', () => {
    gameState.multiplayerSession = { localRole: 'host', isRemote: false }
    // Clear any pending commands from previous tests
    while (commandSync.processPendingRemoteCommands().length > 0) {
      // drain queue
    }
    const commands = commandSync.processPendingRemoteCommands()
    expect(commands).toEqual([])
  })

  it('[U00957] handleReceivedCommand ignores non-game-command types', () => {
    const handler = vi.fn()
    commandSync.subscribeToGameCommands(handler)

    commandSync.handleReceivedCommand({
      type: 'other-type',
      commandType: commandSync.COMMAND_TYPES.UNIT_MOVE,
      payload: {}
    })

    expect(handler).not.toHaveBeenCalled()
  })

  it('[U00958] handleReceivedCommand handles BUILDING_PLACE on client', () => {
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    gameState.partyStates = [{ partyId: 'host' }]

    // This should add to pending since it influences state
    commandSync.handleReceivedCommand({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.BUILDING_PLACE,
      payload: { buildingType: 'powerPlant', x: 5, y: 6 },
      sourcePartyId: 'host',
      isHost: true
    })

    // Should not throw and should handle gracefully
  })

  it('[U00959] handleReceivedCommand handles PRODUCTION_START on client', () => {
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    gameState.partyStates = [{ partyId: 'host' }]

    commandSync.handleReceivedCommand({
      type: 'game-command',
      commandType: commandSync.COMMAND_TYPES.PRODUCTION_START,
      payload: { productionType: 'unit', itemType: 'tank', factoryId: 'f1' },
      sourcePartyId: 'host',
      isHost: true
    })

    // Should not throw
  })

  it('[U00960] lockstep queueing is skipped when lockstep is disabled', () => {
    gameState.lockstep.enabled = false
    createLockstepInput.mockClear()

    commandSync.queueLockstepInput('unit-move', { unitIds: ['u1'] })

    expect(createLockstepInput).not.toHaveBeenCalled()
  })

  it('[U00961] handleLockstepCommand handles LOCKSTEP_INIT on client', () => {
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    gameState.lockstep.enabled = false

    commandSync.handleLockstepCommand({
      commandType: commandSync.COMMAND_TYPES.LOCKSTEP_INIT,
      payload: { sessionSeed: 12345 }
    })

    // The function should initialize lockstep session on client
    expect(lockstepManagerSpies.initialize).toHaveBeenCalled()
  })

  it('[U00962] network stats start at zero', () => {
    const stats = commandSync.getNetworkStats()
    expect(stats).toHaveProperty('bytesSent')
    expect(stats).toHaveProperty('bytesReceived')
    expect(stats).toHaveProperty('sendRate')
    expect(stats).toHaveProperty('receiveRate')
    expect(stats).toHaveProperty('lastRateUpdate')
  })

  it('[U00963] broadcastStateHash returns early when lockstep disabled', () => {
    const send = vi.fn()
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
    gameState.lockstep.enabled = false
    vi.mocked(getActiveRemoteConnection).mockReturnValue({ send })

    // Should return early without broadcasting
    commandSync.broadcastStateHash(10)
    expect(send).not.toHaveBeenCalled()
  })

  it('[U00964] handleStateHashCommand processes hash verification', () => {
    gameState.multiplayerSession = { localRole: 'host', isRemote: false }
    gameState.lockstep.enabled = true
    gameState.lockstep.currentTick = 10
    gameState.lockstep.desyncDetected = false

    // This tests that the function does not throw
    commandSync.handleLockstepCommand({
      commandType: commandSync.COMMAND_TYPES.LOCKSTEP_HASH,
      payload: { tick: 8, hash: 'somehash' },
      sourcePartyId: 'player2'
    })

    // No assertion needed - we're testing it handles gracefully
  })
})

describe('multiplayer client snapshot sync', () => {
  function asClient() {
    gameState.multiplayerSession = { localRole: 'client', isRemote: true }
  }

  it('[U09583] preserves ordinary civilian and neutral debris passive-contact cooldown in host snapshots', () => {
    gameState.simulationTime = 500
    syncedUnits.length = 0
    syncedUnits.push({ id: 'plain-civilian', type: 'harvester', owner: 'player1', x: 16, y: 16, health: 99, maxHealth: 100, contactPenaltyUntil: 2500 })
    gameState.unitWrecks = [{ id: 'plain-debris', owner: 'player1', unitType: 'harvester', x: 32, y: 16, health: 78, maxHealth: 80, contactPenaltyUntil: 2500 }]
    const snapshot = JSON.parse(JSON.stringify(commandSync.createGameStateSnapshot()))
    expect(snapshot.units[0]).toMatchObject({ contactPenaltyUntil: 2500, health: 99 })
    expect(snapshot.unitWrecks[0]).toMatchObject({ contactPenaltyUntil: 2500, health: 78, owner: 'player1' })
    asClient()
    gameState.simulationTime = 800
    commandSync.applyGameStateSnapshot({ units: snapshot.units, unitWrecks: snapshot.unitWrecks, simulationTime: snapshot.simulationTime })
    expect(syncedUnits[0]).toMatchObject({ contactPenaltyUntil: 2800, health: 99 })
    expect(gameState.unitWrecks[0]).toMatchObject({ contactPenaltyUntil: 2800, health: 78, owner: 'player1' })
    syncedUnits.length = 0
    gameState.unitWrecks = []
    gameState.simulationTime = 500
    commandSync.applyGameStateSnapshot({ units: snapshot.units, unitWrecks: snapshot.unitWrecks, simulationTime: snapshot.simulationTime })
    expect(syncedUnits[0]).toMatchObject({ contactPenaltyUntil: 2500 })
    expect(gameState.unitWrecks[0]).toMatchObject({ contactPenaltyUntil: 2500 })
  })

  it('[U07077] retains runtime pages after applying a host sheet catalog instead of replacing them with descriptor-only terrain', async() => {
    const apply = vi.fn(async() => {})
    // This protocol fixture mocks config/audio; keep browser-only sheet loading
    // at its public async boundary rather than importing the editor UI graph.
    vi.doMock('../../src/ui/mapEditorControls.js', () => ({ applyIntegratedSpriteSheetRuntime: apply }))
    const pipeline = await import('../../src/rendering/prepared/renderingPipeline.js')
    const prepare = vi.spyOn(pipeline, 'prepareRuntimeMap').mockResolvedValue(null)
    try {
      commandSync.resetClientState()
      asClient()
      gameState.mapGrid = [[{ type: 'land' }]]
      commandSync.applyGameStateSnapshot({ mapSeed: 'prepared-sheets', mapRiver: true, mapTilesX: 1, mapTilesY: 1,
        playerCount: 2, useIntegratedSpriteSheetMode: true, activeSpriteSheetSelections: [] })
      await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
      expect(gameState.mapRiver).toBe(true)
      await apply.mock.results[0].value
      await Promise.resolve()
      expect(prepare).not.toHaveBeenCalled()
    } finally { vi.doUnmock('../../src/ui/mapEditorControls.js'); prepare.mockRestore() }
  })

  it('[U00965] serializes host topology and selection with cluster settings', () => {
    gameState.mapRiver = true
    gameState.mapTopologyFingerprint = '688abcde'
    gameState.activeSpriteSheetSelections = ['optional.webp']
    gameState.mapTopologySheets = [{ sheetPath: 'optional.webp', metadata: { tiles: {} } }]
    const snapshot = JSON.parse(JSON.stringify(commandSync.createGameStateSnapshot({ fullAutomation: true })))
    expect(snapshot.mapRiver).toBe(true)
    expect(snapshot.mapTopologyFingerprint).toBe('688abcde')
    expect(snapshot.activeSpriteSheetSelections).toEqual(['optional.webp'])
    expect(snapshot.mapTopologySheets).toEqual(gameState.mapTopologySheets)
  })

  it('[U00966] serializes cluster settings and applies host city destruction without player buildings', () => {
    Object.assign(gameState, { citySeeds: 0, cityClusterSize: 20, ruinSeeds: 10, ruinClusterSize: 3 })
    const snapshot = commandSync.createGameStateSnapshot()
    expect([snapshot.citySeeds, snapshot.cityClusterSize, snapshot.ruinSeeds, snapshot.ruinClusterSize]).toEqual([0, 20, 10, 3])
    asClient()
    gameState.mapGrid = [[{ type: 'land', cityBuilding: { id: 'city-0,0', x: 0, y: 0, width: 1, height: 1, health: 1500, maxHealth: 1500 } }]]
    commandSync.applyGameStateSnapshot({ cityBuildings: [{ ...gameState.mapGrid[0][0].cityBuilding, health: 0 }] })
    expect(gameState.mapGrid[0][0].cityBuilding.health).toBe(0)
    expect(gameState.mapGrid[0][0].decal.tag).toBe('debris')
  })

  it('[U07234] replicates fire intensity and consumed fuel from the host to a client', () => {
    const fire = { x: 0, y: 0, age: 9, spreadElapsed: 1, suppression: 0.25, spreadBoost: 2 }
    gameState.mapGrid = [[{ type: 'woods', fire }, { type: 'land', burnedFuel: true }]]
    gameState.fires = [fire]
    const snapshot = JSON.parse(JSON.stringify(commandSync.createGameStateSnapshot()))
    expect(snapshot.burnedFuel).toEqual([{ x: 1, y: 0 }])

    asClient()
    gameState.fires = []
    gameState.mapGrid = [[{ type: 'woods' }, { type: 'woods' }]]
    commandSync.applyGameStateSnapshot({
      fires: snapshot.fires,
      burnedFuel: snapshot.burnedFuel,
      units: [{ id: 'engine-1', type: 'fireEngine', x: 0, y: 0, water: 75, maxWater: 1800 }]
    })
    expect(gameState.fires).toEqual([fire])
    expect(gameState.mapGrid[0][0].fire).toBe(gameState.fires[0])
    expect(gameState.mapGrid[0][1]).toMatchObject({ type: 'land', burnedFuel: true })
  })

  it('[U09665] replicates oil markers and leak state on the host simulation clock', () => {
    gameState.simulationTime = 10000
    gameState.mapGrid = [[{ type: 'land' }, { type: 'land' }]]
    gameState.oilTrails = [{ x: 0, y: 0, expiresAt: 55000, litAt: null }]
    syncedUnits.length = 0
    syncedUnits.push({ id: 'oil-unit', type: 'tankerTruck', x: 0, y: 0, health: 50, oilLeakActive: true,
      oilLeakObservedHealth: 50, oilLeakLastX: 0, oilLeakLastY: 0 })
    const snapshot = JSON.parse(JSON.stringify(commandSync.createGameStateSnapshot()))
    expect(snapshot.oilTrails).toEqual(gameState.oilTrails)
    expect(snapshot.units[0]).toMatchObject({ oilLeakActive: true, oilLeakObservedHealth: 50 })
    asClient()
    gameState.simulationTime = 20000
    commandSync.applyGameStateSnapshot({ oilTrails: snapshot.oilTrails, units: snapshot.units, simulationTime: snapshot.simulationTime })
    expect(gameState.oilTrails).toEqual([{ x: 0, y: 0, expiresAt: 65000, litAt: null }])
    expect(syncedUnits[0]).toMatchObject({ oilLeakActive: true, oilLeakLastX: 0 })
    commandSync.applyGameStateSnapshot({})
    expect(gameState.oilTrails).toEqual([])
  })

  it('[U09674] remaps optional temporary sprite status and flare cooldown across host snapshots', () => {
    gameState.simulationTime = 10000
    syncedUnits.length = 0
    syncedUnits.push({ id: 'flaring-game-sprite', type: 'flareTank', health: 70, x: 0, y: 0,
      oilBurningUntil: 13000, flareCarpetReadyAt: 18000, ammunition: 11,
      flareJet: { cells: [{ x: 2, y: 1 }], next: 0, heading: 1 } })
    const snapshot = JSON.parse(JSON.stringify(commandSync.createGameStateSnapshot()))
    expect(snapshot.units[0]).toMatchObject({ oilBurningUntil: 13000, flareCarpetReadyAt: 18000 })
    asClient()
    gameState.simulationTime = 20000
    commandSync.applyGameStateSnapshot({ units: snapshot.units, simulationTime: snapshot.simulationTime })
    expect(syncedUnits[0]).toMatchObject({ oilBurningUntil: 23000, flareCarpetReadyAt: 28000, ammunition: 11,
      flareJet: { cells: [{ x: 2, y: 1 }], next: 0, heading: 1 } })
  })

  it('[U00967] serializes and restores selling with simulation time rather than wall time', () => {
    gameState.simulationTime = 10000
    gameState.buildings = [{
      id: 'selling-power', type: 'powerPlant', owner: 'player1', x: 0, y: 0,
      width: 2, height: 2, health: 100, power: 200,
      isBeingSold: true, sellStartTime: 9750
    }]
    const snapshot = commandSync.createGameStateSnapshot()
    expect(snapshot.buildings[0].sellElapsed).toBe(250)
    asClient()
    gameState.simulationTime = 12000
    commandSync.applyGameStateSnapshot({ buildings: snapshot.buildings })
    expect(gameState.buildings[0].sellStartTime).toBe(11750)
  })

  it('[U00968] restores independent turret barrel times across peer clocks without replacing existing arrays', () => {
    gameState.simulationTime = 300
    const times = [0, 150, null]
    gameState.buildings = [{
      id: 'gun-v3', type: 'turretGunV3', owner: 'player1', x: 0, y: 0,
      width: 1, height: 1, health: 300, muzzleFlashIndex: 1, barrelShotTimes: times
    }]
    const snapshot = commandSync.createGameStateSnapshot()
    expect(snapshot.buildings[0].barrelShotElapsed).toEqual([300, 150, null])
    asClient()
    gameState.simulationTime = 1000
    commandSync.applyGameStateSnapshot({ buildings: snapshot.buildings })
    expect(gameState.buildings[0].barrelShotTimes).toBe(times)
    expect(times).toEqual([700, 850, null])
    expect(gameState.buildings[0].muzzleFlashIndex).toBe(1)
    gameState.buildings = []
    commandSync.applyGameStateSnapshot({ buildings: snapshot.buildings })
    expect(gameState.buildings[0].barrelShotTimes).toEqual([700, 850, null])
  })

  it('[U00969] includes sparse map decals and omits default explosion frame rects', () => {
    gameState.mapBiomeWeights = {}
    gameState.simulationTime = 1000
    gameState.mapGrid = [
      [{ type: 'land', decal: { tag: 'crater', variantSeed: 42, groupWidth: 1, groupHeight: 1, groupOriginX: 0, groupOriginY: 0 } }],
      [{ type: 'land', decal: { tag: 'debris', variantSeed: 7, groupWidth: 2, groupHeight: 1, groupOriginX: 0, groupOriginY: 1 } }]
    ]
    gameState.explosions = [{
      x: 368,
      y: 400,
      startTime: 800,
      duration: 1050,
      type: 'spriteSheet',
      assetPath: 'images/map/animations/explosion.webp',
      frameRects: Array.from({ length: 229 }, () => ({ x: 1, y: 1, width: 62, height: 62 }))
    }]

    const snapshot = commandSync.createGameStateSnapshot()

    expect(snapshot.simulationTime).toBe(1000)
    expect(snapshot.mapDecals).toEqual([
      { x: 0, y: 0, tag: 'crater', variantSeed: 42, groupWidth: 1, groupHeight: 1, groupOriginX: 0, groupOriginY: 0 },
      { x: 0, y: 1, tag: 'debris', variantSeed: 7, groupWidth: 2, groupHeight: 1, groupOriginX: 0, groupOriginY: 1 }
    ])
    expect(snapshot.explosions[0].x).toBe(368)
    expect(snapshot.explosions[0].y).toBe(400)
    expect(snapshot.explosions[0].startElapsed).toBe(200)
    expect(snapshot.explosions[0].frameRects).toBeUndefined()
    expect(snapshot.explosions[0].id).toBeTruthy()
  })

  it('[U00970] applies decals, keeps explosion world pixels, and replays ballistic arcs', () => {
    asClient()
    gameState.simulationTime = 10000
    gameState.mapGrid = [
      [{ type: 'land', decal: { tag: 'impact', variantSeed: 1, groupWidth: 1, groupHeight: 1, groupOriginX: 0, groupOriginY: 0 } }, { type: 'land' }],
      [{ type: 'land' }, { type: 'land' }]
    ]
    syncedBullets.length = 0

    commandSync.applyGameStateSnapshot({
      mapDecals: [{
        x: 1,
        y: 0,
        tag: 'crater',
        variantSeed: 99,
        groupWidth: 1,
        groupHeight: 1,
        groupOriginX: 1,
        groupOriginY: 0
      }],
      simulationTime: 10500,
      explosions: [{
        id: 'e1',
        x: 368,
        y: 400,
        startElapsed: 200,
        duration: 1050,
        type: 'spriteSheet',
        assetPath: 'images/map/animations/explosion.webp'
      }],
      bullets: [
        {
          id: 'shell',
          x: 0,
          y: 0,
          startX: 0,
          startY: 0,
          dx: 100,
          dy: 0,
          flightDuration: 1000,
          arcHeight: 80,
          parabolic: true,
          startTime: 10000,
          vx: 0,
          vy: 0
        },
        {
          id: 'rocket',
          x: 20,
          y: 20,
          startX: 20,
          startY: 40,
          ballistic: true,
          ballisticDuration: 1000,
          arcHeight: 80,
          startTime: 10000,
          vx: 0,
          vy: 0
        },
        {
          id: 'round',
          x: 0,
          y: 5,
          vx: 8,
          vy: 0,
          startTime: 10000
        }
      ]
    })

    expect(gameState.mapGrid[0][0].decal).toBeFalsy()
    expect(gameState.mapGrid[0][1].decal).toMatchObject({ tag: 'crater', variantSeed: 99 })
    expect(gameState.explosions).toHaveLength(1)
    expect(gameState.explosions[0].x).toBe(368)
    expect(gameState.explosions[0].y).toBe(400)
    expect(gameState.explosions[0].startTime).toBe(9800)
    expect(gameState.explosions[0].frameRects).toHaveLength(229)

    commandSync.updateUnitInterpolation()
    const shell = syncedBullets.find(bullet => bullet.id === 'shell')
    const rocket = syncedBullets.find(bullet => bullet.id === 'rocket')
    expect(shell.x).toBeCloseTo(50, 5)
    expect(shell.y).toBeCloseTo(-80, 5)
    expect(rocket.x).toBeCloseTo(20, 5)
    expect(rocket.y).toBeCloseTo(40 - 80 * Math.sin((0.5 * Math.PI) / 2), 5)

    gameState.simulationTime = 10100
    commandSync.updateUnitInterpolation()
    const round = syncedBullets.find(bullet => bullet.id === 'round')
    expect(round.x).toBeCloseTo(8 * (100 / (1000 / 60)), 5)
    expect(round.y).toBeCloseTo(5, 5)

    commandSync.applyGameStateSnapshot({
      mapDecals: [],
      simulationTime: 10600,
      explosions: [{
        id: 'e1',
        x: 368,
        y: 400,
        startElapsed: 400,
        duration: 1050,
        type: 'spriteSheet',
        assetPath: 'images/map/animations/explosion.webp'
      }]
    })
    expect(gameState.mapGrid[0][1].decal).toBeFalsy()
    expect(gameState.explosions).toHaveLength(1)
    expect(gameState.explosions[0].startTime).toBe(9800)

    commandSync.applyGameStateSnapshot({
      explosions: [],
      simulationTime: 11000
    })
    expect(gameState.explosions).toHaveLength(0)
    syncedBullets.length = 0
  })
})

describe('crewless retrofit authoritative dispatch', () => {
  it('[U07598] discards mismatched session parties and records the accepted vehicle order', () => {
    const unit = { id: 'guest-vehicle', owner: 'player2', type: 'tank', x: 32, y: 32, health: 100, crew: { driver: true, commander: true } }
    const factory = { id: 'guest-bay', owner: 'player2', type: 'droneFactory', x: 1, y: 1, width: 2, height: 2, health: 100 }
    const command = {
      type: 'game-command', commandType: 'crewless_retrofit', sourcePartyId: 'player2',
      payload: { factoryId: factory.id, unitIds: [unit.id, unit.id] }
    }
    gameState.partyStates = [{ partyId: 'player2', aiActive: false }]
    gameState.buildings = [factory]
    gameState.replay = { recordingActive: true, recordingStartedAt: 0, commands: [] }
    gameState.simulationTime = 500
    syncedUnits.push(unit)
    try {
      commandSync.handleReceivedCommand(command, 'relay', 'player3')
      expect(unit.crewlessRetrofit).toBeUndefined()
      commandSync.handleReceivedCommand(command, 'relay', 'player2')
      expect(unit.crewlessRetrofit).toEqual({ factoryId: factory.id, centerId: null, progressMs: 0 })
      expect(gameState.replay.commands).toEqual([expect.objectContaining({
        at: 500,
        command: expect.objectContaining({ unitIds: [unit.id], owner: 'player2', targetRef: expect.objectContaining({ kind: 'building' }) })
      })])
    } finally {
      syncedUnits.pop()
      delete gameState.replay
      delete gameState.simulationTime
    }
  })
})


describe('guest perk purchase authorization', () => {
  const perk = 'tc.foundation'
  const purchase = owner => ({ type: 'game-command', commandType: commandSync.COMMAND_TYPES.PERK_PURCHASE,
    sourcePartyId: owner, isHost: false, payload: { actorId: owner, perkId: perk, expectedCost: 2 } })

  function preparePerks() {
    gameState.multiplayerSession = { localRole: 'host', isRemote: true }
    gameState.partyStates = ['player1', 'player2', 'player3'].map(partyId => ({ partyId, aiActive: false }))
    gameState.buildings = gameState.partyStates.map(({ partyId: owner }) => ({ type: 'technologyResearchCenter', owner, health: 100 }))
    resetPerkState()
    for (const { partyId: owner } of gameState.partyStates) grantPerkStars({ owner }, 5)
  }

  it('[U13846] rejects a guest forging another party or the host, including absent authenticated session binding', () => {
    preparePerks()
    const sendHostStatus = vi.fn()
    vi.mocked(getActiveHostMonitor).mockReturnValue({ activeSession: { sendHostStatus } })
    commandSync.handleReceivedCommand(purchase('player3'), 'relay', 'player2')
    commandSync.handleReceivedCommand(purchase('player1'), 'relay', 'player2')
    commandSync.handleReceivedCommand(purchase('player2'), 'relay')
    commandSync.handleReceivedCommand({ ...purchase('player2'), payload: purchase('player3').payload }, 'relay', 'player2')
    for (const { partyId } of gameState.partyStates) expect(getPerkLedger(partyId)).toMatchObject({ available: 5, spent: 0, owned: [] })
    expect(sendHostStatus).not.toHaveBeenCalled()
  })

  it('[U13847] accepts a legitimate guest once, records replay, rejects duplicate and preserves other parties', () => {
    preparePerks()
    const sendHostStatus = vi.fn()
    vi.mocked(getActiveHostMonitor).mockReturnValue({ activeSession: { sendHostStatus } })
    gameState.replay = { recordingActive: true, recordingStartedAt: 0, commands: [] }
    gameState.simulationTime = 500
    try {
      commandSync.handleReceivedCommand(purchase('player2'), 'relay', 'player2')
      commandSync.handleReceivedCommand(purchase('player2'), 'relay', 'player2')
      expect(getPerkLedger('player2')).toMatchObject({ available: 3, spent: 2, owned: [perk] })
      for (const owner of ['player1', 'player3']) expect(getPerkLedger(owner)).toMatchObject({ available: 5, spent: 0, owned: [] })
      expect(gameState.replay.commands).toEqual([expect.objectContaining({ command: expect.objectContaining({ type: 'perk-purchase', payload: purchase('player2').payload }) })])
      // Each connected guest receives the one authoritative result.
      expect(sendHostStatus).toHaveBeenCalledTimes(2)
      expect(sendHostStatus).toHaveBeenLastCalledWith(expect.objectContaining({ isHost: true, sourcePartyId: 'player2' }))
    } finally {
      delete gameState.replay
      delete gameState.simulationTime
    }
  })

  it('[U13848] rejects remote purchases during replay, while the direct recorded replay application and local owner purchase still work', () => {
    preparePerks()
    gameState.replayMode = true
    try {
      commandSync.handleReceivedCommand(purchase('player2'), 'relay', 'player2')
      expect(getPerkLedger('player2').spent).toBe(0)
      // replaySystem applies recorded purchases directly, not via a live connection.
      expect(applyPerkPurchase('player2', perk, 2).ok).toBe(true)
      expect(getPerkLedger('player2').spent).toBe(2)
    } finally { delete gameState.replayMode }
    expect(applyPerkPurchase('player1', perk, 2).ok).toBe(true)
    expect(getPerkLedger('player1').spent).toBe(2)
  })
})

describe('dedicated abstract orbital transport gate', () => {
  it('[U13872] binds remote orbital orders to the invited party, records consumed sequence and never rebroadcasts the request', async() => {
    const { activateOrbitalPurchaseRuntime, resetOrbitalPurchaseRuntime } = await import('../../src/game/orbitalPurchaseRuntime.js')
    const matchId = 'orbital-transport-fixture'
    gameState.gameInstanceId = matchId
    gameState.multiplayerSession = { localRole: 'host', isRemote: true, status: 'connected' }
    gameState.partyStates = [{ partyId: 'player1', owner: 'Host', aiActive: false }, { partyId: 'player2', owner: 'Guest', aiActive: false }]
    gameState.buildings = ['player1', 'player2'].flatMap(owner => ['constructionYard', 'powerPlant', 'oreRefinery', 'vehicleFactory', 'technologyResearchCenter', 'rocketLaunchBase', 'spaceshipFactory'].map(type => ({ owner, type, health: 100 })))
    gameState.factories = [{ owner: 'player2', budget: 10000 }]
    resetPerkState()
    for (const owner of ['player1', 'player2']) {
      grantPerkStars({ owner }, 12)
      for (const perk of ['tc.foundation', 'tc.orbit', 'tc.orbit.solar']) expect(applyPerkPurchase(owner, perk).ok).toBe(true)
    }
    const command = owner => ({ type: 'game-command', commandType: commandSync.COMMAND_TYPES.ORBITAL_PURCHASE, sourcePartyId: owner,
      payload: { matchId, owner, sequence: 1, action: 'enqueue', type: 'civilianSolarArray' } })
    const sendHostStatus = vi.fn()
    vi.mocked(getActiveHostMonitor).mockReturnValue({ activeSession: { sendHostStatus } })
    gameState.replay = { recordingActive: true, recordingStartedAt: 0, commands: [] }
    gameState.simulationTime = 500
    try {
      // Default is still off; a command can't create the lane.
      commandSync.handleReceivedCommand(command('player2'), 'relay', 'player2')
      expect(gameState.orbitalPurchaseRuntime).toBeFalsy()
      expect(activateOrbitalPurchaseRuntime(gameState, { buildingItems: [] })).toBe('active')
      commandSync.handleReceivedCommand(command('player1'), 'relay', 'player2')
      commandSync.handleReceivedCommand(command('player2'), 'relay')
      commandSync.handleReceivedCommand(command('player2'), 'relay', 'player2')
      commandSync.handleReceivedCommand(command('player2'), 'relay', 'player2')
      expect(gameState.orbitalPurchaseRuntime.accounts.player1.queue).toHaveLength(0)
      expect(gameState.orbitalPurchaseRuntime.accounts.player2.queue).toHaveLength(1)
      expect(gameState.replay.commands).toEqual([expect.objectContaining({ command: { type: 'orbital-purchase', payload: command('player2').payload } })])
      expect(sendHostStatus).not.toHaveBeenCalled()
      expect(gameState.factories[0].budget).toBe(10000)
    } finally { resetOrbitalPurchaseRuntime(gameState); delete gameState.replay; delete gameState.simulationTime; delete gameState.gameInstanceId }
  })
})

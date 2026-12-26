import { beforeEach, describe, expect, it, vi } from 'vitest'

const loadGameFromStateMock = vi.hoisted(() => vi.fn())
const showNotificationMock = vi.hoisted(() => vi.fn())
const terminateAllSoundsMock = vi.hoisted(() => vi.fn())

const applyRecordedOrbitalOrderMock = vi.hoisted(() => vi.fn())
const applyRecordedOrbitalLanePromotionMock = vi.hoisted(() => vi.fn())
const restoreOrbitalPurchaseRuntimeMock = vi.hoisted(() => vi.fn())
vi.mock('../../src/game/orbitalPurchaseRuntime.js', () => ({
  applyRecordedOrbitalOrder: applyRecordedOrbitalOrderMock,
  restoreOrbitalPurchaseRuntime: restoreOrbitalPurchaseRuntimeMock,
  hasLegacyOrbitalOrders: vi.fn(() => false),
  hasPristineNpcOnlyHumanAccount: vi.fn(() => true),
  applyRecordedOrbitalLanePromotion: applyRecordedOrbitalLanePromotionMock
}))

vi.mock('../../src/game/combatStances.js', () => ({ setCombatStance: vi.fn() }))
vi.mock('../../src/buildingSellHandler.js', () => ({ sellOwnedBuilding: vi.fn() }))

vi.mock('../../src/gameState.js', () => ({
  gameState: {
    replayMode: false,
    replay: null,
    gamePaused: false
  }
}))

vi.mock('../../src/config.js', () => ({ TILE_SIZE: 32 }))
vi.mock('../../src/saveGame.js', () => ({
  saveGame: vi.fn(),
  loadGameFromState: loadGameFromStateMock,
  updateSaveGamesList: vi.fn()
}))
vi.mock('../../src/ui/notifications.js', () => ({ showNotification: showNotificationMock }))
vi.mock('../../src/ai-api/applier.js', () => ({ applyGameTickOutput: vi.fn() }))
vi.mock('../../src/productionQueue.js', () => ({ productionQueue: [] }))
vi.mock('../../src/input/cheatSystem.js', () => ({ CheatSystem: class {} }))
vi.mock('../../src/input/unitCommands.js', () => ({ UnitCommandsHandler: class {} }))
vi.mock('../../src/buildings.js', () => ({
  createBuilding: vi.fn(),
  startAutomationBuildingRepair: vi.fn(),
  canPlaceBuilding: vi.fn(() => true),
  placeBuilding: vi.fn(),
  updatePowerSupply: vi.fn()
}))
vi.mock('../../src/validation/buildingPlacement.js', () => ({ canPlaceBuilding: vi.fn() }))
vi.mock('../../src/units.js', () => ({ spawnUnit: vi.fn() }))
vi.mock('../../src/utils.js', () => ({ getBuildingIdentifier: vi.fn() }))
vi.mock('../../src/game/sellUnitAtWorkshop.js', () => ({ sellUnitAtWorkshop: vi.fn() }))
vi.mock('../../src/game/unitWreckManager.js', () => ({ getWreckById: vi.fn() }))
vi.mock('../../src/behaviours/retreat.js', () => ({ initiateRetreat: vi.fn() }))
vi.mock('../../src/game/dangerZoneMap.js', () => ({ updateDangerZoneMaps: vi.fn() }))
vi.mock('../../src/ai/enemySpawner.js', () => ({ spawnEnemyUnit: vi.fn() }))
vi.mock('../../src/network/deterministicRandom.js', () => ({ initializeSessionRNG: vi.fn() }))
vi.mock('../../src/sound.js', () => ({ terminateAllSounds: terminateAllSoundsMock }))

import { gameState } from '../../src/gameState.js'
import { canPlaceBuilding as livePlacement, createBuilding } from '../../src/buildings.js'
import { canPlaceBuilding as replayPlacement } from '../../src/validation/buildingPlacement.js'
import { flushDeferredReplayPlayback, loadReplay, updateReplayPlayback } from '../../src/replaySystem.js'

describe('replaySystem.loadReplay', () => {
  beforeEach(() => {
    loadGameFromStateMock.mockReset()
    showNotificationMock.mockReset()
    terminateAllSoundsMock.mockReset()
    localStorage.clear()
  })

  it('[U03755] terminates previous session sounds before loading replay baseline state', () => {
    localStorage.setItem(
      'rts_replay_test',
      JSON.stringify({
        label: 'Test Replay',
        baselineState: JSON.stringify({ units: [] }),
        commands: []
      })
    )

    loadReplay('rts_replay_test')

    expect(terminateAllSoundsMock).toHaveBeenCalledTimes(1)
    expect(loadGameFromStateMock).toHaveBeenCalledTimes(1)
    expect(terminateAllSoundsMock.mock.invocationCallOrder[0]).toBeLessThan(
      loadGameFromStateMock.mock.invocationCallOrder[0]
    )
  })
})

it('[U07379] waits for the first planned route leg before replaying queued legs', () => {
  const unit = { id: 'route-unit', owner: 'player1', health: 100, x: 32, y: 32, commandQueue: [] }
  const previousHandler = window.unitCommandsHandler
  window.unitCommandsHandler = { handleMovementCommand: vi.fn() }
  Object.assign(gameState, { simulationTime: 100, gamePaused: false, replayMode: true, units: [unit], mapGrid: [], replay: {
    playbackActive: true, playbackStartedAt: 0, playbackCursor: 0,
    playbackCommands: [
      { at: 0, command: { type: 'unit_command', command: 'move', owner: 'player1', unitIds: [unit.id], targetPos: { space: 'world', x: 100, y: 100 }, plannedRouteStart: true } },
      { at: 0, command: { type: 'unit_command', command: 'move', owner: 'player1', unitIds: [unit.id], targetPos: { space: 'world', x: 200, y: 100 }, queueAppend: true } }
    ]
  } })
  try {
    updateReplayPlayback()
    expect(window.unitCommandsHandler.handleMovementCommand).toHaveBeenCalledOnce()
    expect(unit.currentCommand).toEqual({ type: 'move', x: 100, y: 100 })
    expect(unit.commandQueue).toEqual([{ type: 'move', x: 200, y: 100 }])
  } finally { window.unitCommandsHandler = previousHandler }
})

it('[U07392] replays a patrol command with its full route and deterministic departure time', () => {
  const units = [{ id: 'patrol-replay', type: 'tank_v1', owner: 'player1', health: 100, x: 32, y: 32 }]
  const previous = window.unitCommandsHandler
  window.unitCommandsHandler = { handleMovementCommand: vi.fn() }
  Object.assign(gameState, { simulationTime: 2000, gamePaused: false, replayMode: true, units,
    mapGrid: Array.from({ length: 12 }, () => Array.from({ length: 12 }, () => ({ type: 'land' }))),
    replay: { playbackActive: true, playbackStartedAt: 0, playbackCursor: 0, playbackCommands: [
      { at: 0, command: { type: 'unit_command', command: 'patrol', owner: 'player1', unitIds: [units[0].id], points: [{ x: 144, y: 144 }, { x: 240, y: 144 }] } }
    ] }
  })
  try {
    updateReplayPlayback()
    expect(units[0].patrol).toMatchObject({ index: 0, startAt: 2000, points: [{ x: 144, y: 144 }, { x: 240, y: 144 }] })
  } finally { window.unitCommandsHandler = previous }
})

it('[U09672] replays the fictional board-marker stroke at recorded simulation time', () => {
  const units = [{ id: 'flare-replay', type: 'flareTank', ammunition: 12, owner: 'player1', health: 80, x: 32, y: 32 }]
  Object.assign(gameState, { simulationTime: 2000, gamePaused: false, replayMode: true, units, oilTrails: [],
    mapGrid: Array.from({ length: 12 }, () => Array.from({ length: 12 }, () => ({ type: 'land' }))),
    replay: { playbackActive: true, playbackStartedAt: 0, playbackCursor: 0, playbackCommands: [
      { at: 0, command: { type: 'unit_command', command: 'flame_carpet', owner: 'player1', unitIds: [units[0].id], points: [{ x: 80, y: 48 }, { x: 112, y: 48 }] } }
    ] }
  })
  updateReplayPlayback()
  expect(gameState.oilTrails).toEqual([])
  expect(units[0].flareJet.cells).toEqual([{ x: 2, y: 1 }, { x: 3, y: 1 }])
  expect(units[0].flareCarpetReadyAt).toBe(10000)
})
it('[U07949] uses fallback placement validation only for recorded classic AI builds', () => {
  const commands = ['classic-ai', 'remote-human'].map((source, x) => ({
    at: 0,
    metadata: { source },
    command: { type: 'build_place', buildingType: 'powerPlant', owner: 'player2', tilePosition: { x, y: 1 } }
  }))
  Object.assign(gameState, {
    simulationTime: 50, gamePaused: false, replayMode: true, units: [], buildings: [], factories: [], mapGrid: [],
    replay: {
      playbackActive: true, playbackStartedAt: 0, playbackCursor: 0, playbackCommands: commands, deferredPlaybackEntries: []
    }
  })
  replayPlacement.mockReturnValue(false)
  livePlacement.mockReturnValueOnce(false)
  createBuilding.mockClear()
  updateReplayPlayback()
  flushDeferredReplayPlayback()
  expect(livePlacement).toHaveBeenLastCalledWith('powerPlant', 1, 1, [], [], [], [], 'player2')
  expect(replayPlacement).toHaveBeenCalledExactlyOnceWith(
    'powerPlant', 0, 1, [], [], [], [], 'player2', { recordedClassicAiPlacement: true }
  )
  expect(createBuilding).not.toHaveBeenCalled()
})


it('[U13873] restores recorded orbital lane activation and dispatches recorded purchases only through the trusted replay adapter', () => {
  const runtime = { scope: 'orbitalPurchaseRuntimeV1', matchId: 'recorded-match', accounts: { player1: {} } }
  const payload = { matchId: 'recorded-match', owner: 'player2', action: 'enqueue', sequence: 1, type: 'civilianSolarArray' }
  restoreOrbitalPurchaseRuntimeMock.mockReturnValueOnce(runtime)
  applyRecordedOrbitalOrderMock.mockClear()
  Object.assign(gameState, { humanPlayer: 'player1', orbitalPurchaseRuntime: null, simulationTime: 50, gamePaused: false, replayMode: true,
    factories: [], units: [], buildings: [], mapGrid: [], replay: { playbackActive: true, playbackStartedAt: 0, playbackCursor: 0,
      playbackCommands: [{ at: 0, command: { type: 'orbital-purchase-lane-init', runtime } }, { at: 1, command: { type: 'orbital-purchase', payload } }], deferredPlaybackEntries: [] } })
  try {
    updateReplayPlayback()
    expect(gameState.orbitalPurchaseRuntime).toBe(runtime)
    expect(applyRecordedOrbitalOrderMock).toHaveBeenCalledExactlyOnceWith(gameState, gameState.factories, payload)
  } finally { gameState.orbitalPurchaseRuntime = null }
})


it('[U13885] dispatches the recorded NPC-only to shared lane promotion through its trusted replay adapter', () => {
  const runtime = { scope: 'orbitalPurchaseRuntimeV1', matchId: 'recorded-match', accounts: { player1: {}, player2: {} } }
  applyRecordedOrbitalLanePromotionMock.mockClear()
  Object.assign(gameState, { humanPlayer: 'player1', orbitalPurchaseRuntime: { ...runtime, npcOnly: true }, simulationTime: 50, gamePaused: false, replayMode: true,
    factories: [], units: [], buildings: [], mapGrid: [], replay: { playbackActive: true, playbackStartedAt: 0, playbackCursor: 0,
      playbackCommands: [{ at: 1, command: { type: 'orbital-purchase-lane-promote', runtime } }], deferredPlaybackEntries: [] } })
  try {
    updateReplayPlayback()
    expect(applyRecordedOrbitalLanePromotionMock).toHaveBeenCalledExactlyOnceWith(gameState, expect.anything(), runtime)
  } finally { gameState.orbitalPurchaseRuntime = null }
})

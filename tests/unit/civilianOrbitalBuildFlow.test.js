/**
 * FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405) and
 * FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406):
 * civilian orbital payloads build through the ordinary Buildings production
 * queue with real timing and completion. They never become map buildings,
 * never enter placement mode, price through the generic volume helper and
 * emit exactly one presentation-only completion event per purchase.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gameState } from '../../src/gameState.js'
import { resetGameState } from '../testUtils.js'

// Mock external dependencies (same contract as productionQueue.test.js).
vi.mock('../../src/units.js', () => ({
  spawnUnit: vi.fn(() => ({ id: 'test-unit', type: 'tank_v1', x: 0, y: 0, health: 100 })),
  findPath: vi.fn(() => []),
  unitCosts: { tank_v1: 800 }
}))
vi.mock('../../src/logic.js', () => ({ findClosestOre: vi.fn(() => null) }))
vi.mock('../../src/main.js', () => ({
  buildingCosts: {
    civilianSolarArray: 2000,
    civilianComputeStation: 2000,
    civilianEarthObservation: 10000,
    civilianBroadbandRelay: 2000,
    powerPlant: 500,
    constructionYard: 5000,
    technologyResearchCenter: 3000,
    rocketLaunchBase: 4000,
    spaceshipFactory: 6000
  },
  factories: [],
  units: []
}))
vi.mock('../../src/ui/notifications.js', () => ({ showNotification: vi.fn() }))
vi.mock('../../src/buildings.js', () => ({
  buildingData: {
    civilianSolarArray: { width: 1, height: 1, cost: 2000, power: 0, health: 100, displayName: 'Icarus Solar Satellite' },
    civilianComputeStation: { width: 1, height: 1, cost: 2000, power: 0, health: 100, displayName: 'Orbital Compute Station' },
    civilianEarthObservation: { width: 1, height: 1, cost: 10000, power: 0, health: 100, displayName: 'Reconnaissance Satellite' },
    civilianBroadbandRelay: { width: 1, height: 1, cost: 2000, power: 0, health: 100, displayName: 'Orbital Broadband Relay' },
    powerPlant: { width: 2, height: 2, cost: 500, power: 200, health: 200, displayName: 'Power Plant' },
    constructionYard: { width: 3, height: 3, cost: 5000, power: 50, health: 400, displayName: 'Construction Yard' },
    technologyResearchCenter: { width: 3, height: 3, cost: 3000, power: -100, health: 250, displayName: 'Technology Research Center' },
    rocketLaunchBase: { width: 3, height: 3, cost: 4000, power: -150, health: 300, displayName: 'Rocket Launch Base' },
    spaceshipFactory: { width: 4, height: 4, cost: 6000, power: -200, health: 350, displayName: 'Spaceship Factory' }
  },
  createBuilding: vi.fn(),
  placeBuilding: vi.fn(),
  canPlaceBuilding: vi.fn(() => true),
  updatePowerSupply: vi.fn(),
  isNearExistingBuilding: vi.fn(() => true)
}))
vi.mock('../../src/sound.js', () => ({ playSound: vi.fn() }))
vi.mock('../../src/audio/fireAudio.js', () => ({ playZippoReady: vi.fn(), playFireEngineReady: vi.fn() }))
vi.mock('../../src/game/harvesterLogic.js', () => ({ assignHarvesterToOptimalRefinery: vi.fn() }))
vi.mock('../../src/game/dangerZoneMap.js', () => ({ updateDangerZoneMaps: vi.fn() }))
vi.mock('../../src/network/gameCommandSync.js', () => ({
  broadcastBuildingPlace: vi.fn(),
  broadcastUnitSpawn: vi.fn(),
  isHost: vi.fn(() => true)
}))
vi.mock('../../src/utils/gameRandom.js', () => ({ gameRandom: vi.fn(() => 0.5) }))
vi.mock('../../src/ui/milestoneMediaCache.js', () => ({
  clearMilestoneMediaPreload: vi.fn(),
  isMilestoneMediaPreloaded: vi.fn(() => false),
  claimFirstProductionNarration: vi.fn(() => false),
  preloadMilestoneForProduction: vi.fn(),
  setFirstProductionNarrationClaim: vi.fn(),
  setMilestoneAchievedCheck: vi.fn()
}))

import { productionQueue } from '../../src/productionQueue.js'
import { showNotification } from '../../src/ui/notifications.js'
import { applyPerkPurchase, grantPerkStars, resetPerkState } from '../../src/perks/perkState.js'
import {
  createCivilianOrbitalHoldings,
  getCivilianOrbitalOwnedCounts,
  serializeCivilianOrbitalHoldings,
  restoreCivilianOrbitalHoldings
} from '../../src/game/civilianOrbitalPayloads.js'
import {
  getCivilianOrbitalRecentPayloadCompletions,
  resetCivilianOrbitalPayloadCompletionEvents
} from '../../src/game/civilianOrbitalCompletionEvents.js'

const OWNER = 'player1'
const building = (type, properties = {}) => ({
  id: `${type}-1`, type, owner: OWNER, health: 300, x: 10, y: 10, width: 3, height: 3, ...properties
})

let mockButton

function resetQueueState() {
  productionQueue.unitItems = []
  productionQueue.buildingItems = []
  productionQueue.currentUnit = null
  productionQueue.currentBuilding = null
  productionQueue.pausedUnit = false
  productionQueue.pausedBuilding = false
  productionQueue.orbitalReturnBuildingWaiting = false
  productionQueue.completedBuildings = []
  productionQueue.unitPaid = 0
  productionQueue.buildingPaid = 0
  productionQueue.productionController = null
  ;['naval', 'air'].forEach(laneName => {
    const lane = productionQueue.unitQueues[laneName]
    lane.unitItems = []
    lane.currentUnit = null
    lane.pausedUnit = false
    lane.unitPaid = 0
  })
}

function unlockCivilianPerks(...payloadPerks) {
  grantPerkStars({ owner: OWNER }, 12)
  expect(applyPerkPurchase(OWNER, 'tc.foundation').ok).toBe(true)
  expect(applyPerkPurchase(OWNER, 'tc.orbit').ok).toBe(true)
  for (const perk of payloadPerks) {
    expect(applyPerkPurchase(OWNER, perk).ok).toBe(true)
  }
}

function prepareOrdinaryLocalGame() {
  resetGameState()
  gameState.gameStarted = true
  gameState.gamePaused = false
  gameState.money = 50000
  gameState.humanPlayer = OWNER
  gameState.playerPowerSupply = 100
  gameState.playerBuildSpeedModifier = 1.0
  gameState.speedMultiplier = 1.0
  gameState.simulationTime = 0
  gameState.buildings = [
    building('constructionYard'),
    building('technologyResearchCenter'),
    building('rocketLaunchBase'),
    building('spaceshipFactory')
  ]
  gameState.partyStates = [
    { partyId: OWNER, aiActive: false, owner: 'Human' },
    { partyId: 'player2', aiActive: true, owner: 'AI' }
  ]
  gameState.replayMode = false
  gameState.replay = null
  gameState.multiplayerSession = null
  gameState.isSpectator = false
  gameState.localPlayerDefeated = false
  gameState.civilianOrbitalHoldings = createCivilianOrbitalHoldings(OWNER)
  resetPerkState()
  resetCivilianOrbitalPayloadCompletionEvents()
  resetQueueState()
}

/** Drive the real queue until the current building finishes. */
function runToCompletion(expectLaunch = true) {
  const duration = productionQueue.currentBuilding?.duration
  expect(Number.isFinite(duration) && duration > 0).toBe(true)
  const before = getCivilianOrbitalRecentPayloadCompletions().length
  productionQueue.updateProgress(gameState.simulationTime + duration - 1)
  expect(getCivilianOrbitalRecentPayloadCompletions()).toHaveLength(before)
  productionQueue.updateProgress(gameState.simulationTime + duration + 1)
  expect(getCivilianOrbitalRecentPayloadCompletions()).toHaveLength(before + (expectLaunch ? 1 : 0))
}

beforeEach(() => {
  prepareOrdinaryLocalGame()
  mockButton = {
    classList: { add: vi.fn(), remove: vi.fn(), contains: vi.fn(() => false) },
    querySelector: vi.fn(() => ({ style: { width: '0%', display: 'none' }, textContent: '' }))
  }
})

describe('civilian orbital payload prerequisites', () => {
  it('[U13007] keeps both entries locked until their own perk is researched', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar')
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    expect(productionQueue.buildingItems).toHaveLength(1)
    productionQueue.addItem('civilianComputeStation', mockButton, true)
    expect(productionQueue.buildingItems).toHaveLength(1)
    expect(showNotification).toHaveBeenCalledWith('Research Orbital Compute Station')
  })

  it('[U13008] requires the ordinary Spacecraft/Spaceship Factory and Rocket Launch Base', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar')
    gameState.buildings = gameState.buildings.filter(b => b.type !== 'rocketLaunchBase')
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    expect(productionQueue.buildingItems).toHaveLength(0)
    expect(showNotification).toHaveBeenCalledWith(expect.stringContaining('Rocket Launch Base'))
    gameState.buildings = gameState.buildings.filter(b => b.type !== 'spaceshipFactory')
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    expect(showNotification).toHaveBeenCalledWith(expect.stringContaining('Spaceship Factory'))
  })

  it('[U13009] is explicitly gated when another human is connected', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar', 'tc.orbit.compute')
    gameState.multiplayerSession = { localRole: 'host', isRemote: true, status: 'connected' }
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    expect(productionQueue.buildingItems).toHaveLength(0)
    expect(showNotification).toHaveBeenCalledWith(expect.stringContaining('single-player'))
  })

  it('[U13010] stays gated in replay mode without the explicit replay flag', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar')
    gameState.replayMode = true
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    expect(productionQueue.buildingItems).toHaveLength(0)
    expect(showNotification).toHaveBeenCalledWith(expect.stringContaining('Replay mode'))
  })
})

describe('civilian orbital payload production and completion', () => {
  it('[U13011] builds through the ordinary queue, prices the volume quote and never places a building', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar')
    const moneyBefore = gameState.money
    productionQueue.addItem('civilianSolarArray', mockButton, true)

    expect(productionQueue.buildingItems).toHaveLength(1)
    expect(productionQueue.currentBuilding.type).toBe('civilianSolarArray')
    expect(productionQueue.currentBuilding.civilianPrice).toBe(2000)
    expect(typeof productionQueue.currentBuilding.civilianPurchaseKey).toBe('string')

    runToCompletion()

    expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(1)
    expect(getCivilianOrbitalRecentPayloadCompletions()).toHaveLength(1)
    const event = getCivilianOrbitalRecentPayloadCompletions()[0]
    expect(event).toMatchObject({ kind: 'civilian-orbital-payload-completed', type: 'civilianSolarArray', owner: OWNER })
    expect(event.launchBase).toMatchObject({ id: 'rocketLaunchBase-1' })
    // No map building, no placement mode, no ready-for-placement state.
    expect(gameState.buildings.filter(b => b.type === 'civilianSolarArray')).toHaveLength(0)
    expect(gameState.buildingPlacementMode).toBeFalsy()
    expect(gameState.currentBuildingType).toBeFalsy()
    expect(productionQueue.currentBuilding).toBeNull()
    expect(productionQueue.buildingItems).toHaveLength(0)
    expect(gameState.money).toBe(moneyBefore - 2000)
    expect(showNotification).toHaveBeenCalledWith('Icarus Solar Satellite orbital payload completed.')
  })

  it('[U13012] prices each additional purchase with the generic volume discount', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar')
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    runToCompletion()
    expect(productionQueue.currentBuilding).toBeNull()
    finishReturn()

    productionQueue.addItem('civilianSolarArray', mockButton, true)
    expect(productionQueue.currentBuilding.civilianPrice).toBe(1600)
    runToCompletion()
    expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(2)

    // Two queued purchases commit the third quote before it starts.
    finishReturn()
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    expect(productionQueue.currentBuilding.civilianPrice).toBe(1280)
    runToCompletion(false)
    expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(2)
    expect(productionQueue.currentBuilding.civilianPrice).toBe(1024)
    runToCompletion()
    expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(4)
  })

  it('[U13124] charges queued same-type purchases in actual completion order without pricing future items early', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar')
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    expect(productionQueue.currentBuilding.civilianPrice).toBe(2000)
    runToCompletion(false)
    expect(productionQueue.currentBuilding.civilianPrice).toBe(1600)
    runToCompletion(false)
    expect(productionQueue.currentBuilding.civilianPrice).toBe(1280)
    runToCompletion()
    expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(3)
  })

  it('[U13013] keeps solar and compute purchases independently priced', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar', 'tc.orbit.compute')
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    runToCompletion()
    finishReturn()
    productionQueue.addItem('civilianComputeStation', mockButton, true)
    expect(productionQueue.currentBuilding.civilianPrice).toBe(2000)
    runToCompletion()
    expect(getCivilianOrbitalOwnedCounts(gameState)).toEqual({ solar: 1, compute: 1, observation: 0, broadband: 0 })
    expect(getCivilianOrbitalRecentPayloadCompletions()).toHaveLength(2)
  })

  it('[U13014] emits exactly one event across a pause/resume cycle', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar')
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    const duration = productionQueue.currentBuilding.duration
    productionQueue.updateProgress(gameState.simulationTime + duration * 0.5)
    productionQueue.setBuildingPaused(true)
    gameState.simulationTime += duration * 2
    productionQueue.updateProgress(gameState.simulationTime + duration * 2)
    expect(getCivilianOrbitalRecentPayloadCompletions()).toHaveLength(0)
    productionQueue.setBuildingPaused(false)
    productionQueue.tryResumeProduction()
    productionQueue.updateProgress(gameState.simulationTime + duration * 3)
    expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(1)
    expect(getCivilianOrbitalRecentPayloadCompletions()).toHaveLength(1)
  })

  it('[U13128] freezes an in-flight civilian purchase while an actual guest is connected', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar')
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    const duration = productionQueue.currentBuilding.duration
    const start = gameState.simulationTime
    productionQueue.updateProgress(start + duration * 0.4)
    const paid = gameState.money
    const guest = gameState.partyStates[1]
    Object.assign(guest, { owner: 'Guest', aiActive: false, lastConnectedAt: 1 })
    productionQueue.updateProgress(start + duration * 3)
    expect(gameState.money).toBe(paid)
    expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(0)
    Object.assign(guest, { owner: 'AI', aiActive: true, lastConnectedAt: null })
    productionQueue.updateProgress(start + duration * 3)
    expect(gameState.money).toBe(paid)
    productionQueue.updateProgress(start + duration * 4)
    expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(1)
  })

  it('[U13015] round-trips the interrupted purchase through the serializable queue state', () => {
    prepareOrdinaryLocalGame()
    unlockCivilianPerks('tc.orbit.solar')
    productionQueue.addItem('civilianSolarArray', mockButton, true)
    const duration = productionQueue.currentBuilding.duration
    productionQueue.updateProgress(gameState.simulationTime + duration * 0.4)
    // Advance the simulation clock so the serialized progress reflects it.
    gameState.simulationTime += duration * 0.4
    const serialized = productionQueue.getSerializableState()
    expect(serialized.currentBuilding).toMatchObject({
      type: 'civilianSolarArray',
      civilianPrice: 2000
    })
    expect(typeof serialized.currentBuilding.civilianPurchaseKey).toBe('string')
    const purchaseKey = serialized.currentBuilding.civilianPurchaseKey

    resetQueueState()
    // Restore resolves buttons through the controller map (or the DOM).
    productionQueue.productionController = { buildingButtons: new Map([['civilianSolarArray', mockButton]]) }
    productionQueue.restoreFromSerializableState(serialized)
    expect(productionQueue.currentBuilding.civilianPrice).toBe(2000)
    expect(productionQueue.currentBuilding.civilianPurchaseKey).toBe(purchaseKey)
    // The restored item resumes at its stored progress.
    productionQueue.updateProgress(gameState.simulationTime + duration * 0.5)
    expect(getCivilianOrbitalRecentPayloadCompletions()).toHaveLength(0)
    productionQueue.updateProgress(gameState.simulationTime + duration * 1.5)
    expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(1)
    expect(getCivilianOrbitalRecentPayloadCompletions()).toHaveLength(1)
    productionQueue.productionController = null
  })
})

it('[U13350] builds the two independently unlocked civilian entries and emits one completion each', () => {
  unlockCivilianPerks('tc.orbit.observation')
  productionQueue.addItem('civilianBroadbandRelay', mockButton, true)
  expect(productionQueue.currentBuilding).toBeNull()
  const before = gameState.money
  productionQueue.addItem('civilianEarthObservation', mockButton, true)
  expect(productionQueue.currentBuilding.civilianPrice).toBe(10000)
  runToCompletion()
  expect(gameState.money).toBe(before - 10000)
  expect(applyPerkPurchase(OWNER, 'tc.orbit.broadband').ok).toBe(true)
  finishReturn()
  productionQueue.addItem('civilianBroadbandRelay', mockButton, true)
  expect(productionQueue.currentBuilding.civilianPrice).toBe(2000)
  runToCompletion()
  expect(gameState.money).toBe(before - 12000)
  expect(getCivilianOrbitalOwnedCounts(gameState)).toMatchObject({ observation: 1, broadband: 1 })
  expect(getCivilianOrbitalRecentPayloadCompletions().map(event => [event.type, event.launchBase?.id])).toEqual([
    ['civilianEarthObservation', 'rocketLaunchBase-1'], ['civilianBroadbandRelay', 'rocketLaunchBase-1']
  ])
  expect(gameState.buildings.some(b => ['civilianEarthObservation','civilianBroadbandRelay'].includes(b.type))).toBe(false)
  expect(gameState.buildingPlacementMode).toBeFalsy()
})

function finishReturn() {
  gameState.simulationTime = gameState.civilianOrbitalHoldings.returnReadyAt
  productionQueue.updateProgress(gameState.simulationTime)
}

it('[U15264] does not block ordinary structures behind earlier nominal orbital orders waiting for their return', () => {
  unlockCivilianPerks('tc.orbit.solar')
  for (let i = 0; i < 11; i++) productionQueue.addItem('civilianSolarArray', mockButton, true)
  for (let i = 0; i < 9; i++) runToCompletion(false)
  runToCompletion()
  expect(productionQueue.currentBuilding).toBeNull()
  expect(productionQueue.buildingItems).toHaveLength(1)
  productionQueue.addItem('civilianSolarArray', mockButton, true)
  expect(productionQueue.buildingItems).toHaveLength(1)
  productionQueue.addItem('powerPlant', mockButton, true)
  expect(productionQueue.currentBuilding.type).toBe('powerPlant')
  expect(productionQueue.buildingItems.map(item => item.type)).toEqual(['powerPlant', 'civilianSolarArray'])
})

it('[U98400] retains mixed paid cargo through save restore and dispatches once the final item finishes', () => {
  unlockCivilianPerks('tc.orbit.solar', 'tc.orbit.compute')
  productionQueue.addItem('civilianSolarArray', mockButton, true)
  productionQueue.addItem('civilianComputeStation', mockButton, true)
  runToCompletion(false)
  expect(gameState.civilianOrbitalHoldings.pendingCargo).toEqual(['civilianSolarArray'])
  const saved = JSON.parse(JSON.stringify(serializeCivilianOrbitalHoldings(gameState)))
  gameState.civilianOrbitalHoldings = restoreCivilianOrbitalHoldings(saved)
  expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(0)
  runToCompletion()
  expect(getCivilianOrbitalRecentPayloadCompletions()[0].cargo).toEqual(['civilianSolarArray', 'civilianComputeStation'])
  expect(getCivilianOrbitalOwnedCounts(gameState)).toMatchObject({ solar: 1, compute: 1 })
})

it('[U98401] cancellation releases already paid cargo instead of losing it or waiting indefinitely', () => {
  unlockCivilianPerks('tc.orbit.solar')
  productionQueue.addItem('civilianSolarArray', mockButton, true)
  productionQueue.addItem('civilianSolarArray', mockButton, true)
  runToCompletion(false)
  productionQueue.cancelBuildingProduction()
  productionQueue.updateProgress(gameState.simulationTime)
  expect(gameState.civilianOrbitalHoldings.pendingCargo).toEqual([])
  expect(getCivilianOrbitalOwnedCounts(gameState).solar).toBe(1)
  expect(getCivilianOrbitalRecentPayloadCompletions()).toHaveLength(1)
  expect(gameState.money).toBe(48000)
})

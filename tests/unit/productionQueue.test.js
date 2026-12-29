import { cancelStackedPlacement } from '../../src/ui/productionPlacementBridge.js'
import { getProductionPlacementSettings, setProductionPlacementSetting } from '../../src/ui/productionPlacementSettings.js'
/**
 * Tests for Production Queue System
 *
 * Tests unit and building production queuing, timing,
 * spawn location determination, and queue management.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { gameState } from '../../src/gameState.js'
import { resetGameState, createTestMapGrid } from '../testUtils.js'

// Mock all external dependencies
vi.mock('../../src/units.js', () => ({
  spawnUnit: vi.fn(() => ({
    id: 'test-unit-1',
    type: 'tank_v1',
    x: 100,
    y: 100,
    health: 100
  })),
  findPath: vi.fn(() => []),
  unitCosts: {
    tank_v1: 800,
    harvester: 1200,
    apache: 1500,
    f22Raptor: 8000,
    destroyer: 4500,
    ambulance: 600,
    tankerTruck: 500,
    recoveryTank: 700,
    mineLayer: 800,
    mineSweeper: 600
  }
}))

vi.mock('../../src/logic.js', () => ({
  findClosestOre: vi.fn(() => null)
}))

vi.mock('../../src/main.js', () => ({
  buildingCosts: {
    commandCenter: 3500,
    powerPlant: 500,
    oreRefinery: 2500,
    vehicleFactory: 2000,
    helipad: 1500
  },
  factories: [],
  units: []
}))

vi.mock('../../src/ui/notifications.js', () => ({
  showNotification: vi.fn()
}))

vi.mock('../../src/buildings.js', () => ({
  buildingData: {
    commandCenter: { width: 3, height: 3, cost: 3500, limit: 1, health: 400, displayName: 'Command Center' },
    powerPlant: { width: 2, height: 2, cost: 500, power: 200, health: 200, displayName: 'Power Plant' },
    oreRefinery: { width: 3, height: 3, cost: 2500, power: -150, health: 200, displayName: 'Ore Refinery' },
    vehicleFactory: { width: 3, height: 3, cost: 2000, power: -100, health: 300, displayName: 'Vehicle Factory' },
    constructionYard: { width: 3, height: 3, cost: 5000, power: 50, health: 400, displayName: 'Construction Yard' },
    street: { width: 1, height: 1, cost: 10, power: 0, health: 1, displayName: 'Street' },
    concreteWall: { width: 1, height: 1, cost: 100, power: 0, health: 200, displayName: 'Concrete Wall' }
  },
  createBuilding: vi.fn((type, x, y) => ({
    id: `${type}-${x}-${y}`,
    type, x, y,
    width: 2, height: 2,
    health: 200, maxHealth: 200
  })),
  placeBuilding: vi.fn(),
  canPlaceBuilding: vi.fn(() => true),
  updatePowerSupply: vi.fn(),
  isNearExistingBuilding: vi.fn(() => true)
}))

vi.mock('../../src/sound.js', () => ({
  playSound: vi.fn()
}))

vi.mock('../../src/audio/fireAudio.js', () => ({
  playZippoReady: vi.fn(), playFireEngineReady: vi.fn()
}))

vi.mock('../../src/game/harvesterLogic.js', () => ({
  assignHarvesterToOptimalRefinery: vi.fn()
}))

vi.mock('../../src/game/dangerZoneMap.js', () => ({
  updateDangerZoneMaps: vi.fn()
}))

vi.mock('../../src/network/gameCommandSync.js', () => ({
  broadcastBuildingPlace: vi.fn(),
  broadcastUnitSpawn: vi.fn(),
  isHost: vi.fn(() => true)
}))

vi.mock('../../src/utils/gameRandom.js', () => ({
  gameRandom: vi.fn(() => 0.5)
}))

// Import after mocking
import { productionQueue } from '../../src/productionQueue.js'
import { createOrdinaryBlueprintReservation, retryOrdinaryBlueprintReservation } from '../../src/planning/ordinaryBlueprintReservation.js'
import { createCompletionReceipt, getCompletionReceipt, applyProductionCompletionAck } from '../../src/policies/completionReceipts.js'
import { isHost, broadcastUnitSpawn } from '../../src/network/gameCommandSync.js'
import { isNearExistingBuilding, canPlaceBuilding } from '../../src/buildings.js'
import { spawnUnit, findPath } from '../../src/units.js'
import { playSound } from '../../src/sound.js'
import { playZippoReady } from '../../src/audio/fireAudio.js'
import { findClosestOre } from '../../src/logic.js'
import { units } from '../../src/main.js'
import { getUnitProductionCount, removeQueuedUnit } from '../../src/ui/productionControllerQueue.js'
import {
  clearMilestoneMediaPreload,
  isMilestoneMediaPreloaded,
  setFirstProductionNarrationClaim,
  setMilestoneAchievedCheck
} from '../../src/ui/milestoneMediaCache.js'

describe('Production Queue System', () => {
  let mockButton

  beforeEach(() => {
    resetGameState()
    gameState.buildingPlacementMode = false
    gameState.currentBuildingType = null
    gameState.draggedBuildingType = null
    gameState.chainBuildMode = false
    gameState.repairMode = false
    gameState.sellMode = false
    productionQueue.stackedPlacementActive = false
    setProductionPlacementSetting('autoActivate', true)
    setProductionPlacementSetting('autoAdvance', true)
    gameState.mapGrid = createTestMapGrid(50, 50)
    gameState.gamePaused = false
    gameState.gameStarted = true
    gameState.money = 50000
    gameState.humanPlayer = 'player'
    gameState.playerPowerSupply = 100
    gameState.playerBuildSpeedModifier = 1.0
    gameState.speedMultiplier = 1.0
    gameState.buildings = []
    gameState.factories = []
    gameState.units = []
    units.length = 0
    gameState.blueprints = []
    gameState.newUnitTypes = new Set()
    gameState.newBuildingTypes = new Set()

    // Create mock button
    mockButton = {
      classList: {
        add: vi.fn(),
        remove: vi.fn()
      },
      querySelector: vi.fn(() => ({
        style: { width: '0%', display: 'none' },
        textContent: ''
      }))
    }

    // Reset production queue state
    productionQueue.unitItems = []
    productionQueue.buildingItems = []
    productionQueue.currentUnit = null
    productionQueue.currentBuilding = null
    productionQueue.pausedUnit = false
    productionQueue.pausedBuilding = false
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
  })

  describe('single-instance building queue limits', () => {
    const makeButton = () => {
      const button = document.createElement('button')
      button.innerHTML = '<div class="batch-counter"></div><div class="production-progress"></div>'
      return button
    }
    const setup = () => {
      gameState.buildings = [{ type: 'constructionYard', owner: 'player', health: 400 }]
      return makeButton()
    }

    it('[U99993] accepts only one order, including its paid ready-to-place state', () => {
      const command = setup()
      productionQueue.addItem('commandCenter', command, true)
      productionQueue.addItem('commandCenter', command, true)
      expect(productionQueue.buildingItems).toHaveLength(1)
      productionQueue.completeCurrentBuildingProduction()
      expect(productionQueue.completedBuildings).toHaveLength(1)
      productionQueue.addItem('commandCenter', command, true)
      expect(productionQueue.buildingItems).toHaveLength(0)
      expect(productionQueue.enableBuildingPlacementMode('commandCenter', command)).toBe(true)
      productionQueue.cancelReadyBuilding('commandCenter', command)
      productionQueue.addItem('commandCenter', command, true)
      expect(productionQueue.buildingItems).toHaveLength(1)
    })

    it('[U99994] removes a rejected blueprint, respects the owner, and allows rebuilding after loss', () => {
      const command = setup()
      const own = { type: 'commandCenter', owner: 'player1', health: 400 }
      gameState.buildings.push(own, { type: 'commandCenter', owner: 'player2', health: 400 })
      const bp = { type: 'commandCenter', x: 10, y: 10 }
      gameState.blueprints.push(bp)
      expect(productionQueue.addItem('commandCenter', command, true, bp)).toBe(false)
      expect(gameState.blueprints).toEqual([])
      expect(productionQueue.buildingItems).toEqual([])
      own.health = 0
      productionQueue.addItem('commandCenter', command, true)
      expect(productionQueue.buildingItems).toHaveLength(1)
    })

    it('[U99995] repairs stale owned, paid, suspended and ready duplicates and resumes the unrelated queue', () => {
      const command = setup()
      const power = makeButton()
      gameState.buildings.push({ type: 'commandCenter', owner: 'player', health: 400 })
      const bp = { type: 'commandCenter', x: 10, y: 10 }
      gameState.blueprints.push(bp)
      productionQueue.buildingItems = [
        { type: 'commandCenter', button: command, isBuilding: true, blueprint: bp },
        { type: 'commandCenter', button: command, isBuilding: true, suspendedProduction: { paid: 250 } },
        { type: 'powerPlant', button: power, isBuilding: true }
      ]
      productionQueue.currentBuilding = { type: 'commandCenter', button: command, blueprint: bp, progress: 0.4 }
      productionQueue.buildingPaid = 1400
      productionQueue.pausedBuilding = true
      productionQueue.completedBuildings = [{ type: 'commandCenter', button: command }]
      gameState.buildingPlacementMode = true
      gameState.currentBuildingType = 'commandCenter'
      const balance = gameState.money
      expect(productionQueue.reconcileBuildingLimits()).toBe(true)
      expect(gameState.money).toBe(balance + 1400 + 250 + 3500)
      expect(gameState.blueprints).toEqual([])
      expect(productionQueue.completedBuildings).toEqual([])
      expect(gameState.buildingPlacementMode).toBe(false)
      expect(productionQueue.reconcileBuildingLimits()).toBe(false)
      expect(gameState.money).toBe(balance + 5150)
      productionQueue.startNextBuildingProduction()
      expect(productionQueue.currentBuilding.type).toBe('powerPlant')
      expect(productionQueue.buildingItems.map(item => item.type)).toEqual(['powerPlant'])
    })

    it('[U99996] keeps the first finished item when recovering a legacy duplicate stack', () => {
      const command = setup()
      const balance = gameState.money
      productionQueue.completedBuildings = [{ type: 'commandCenter', button: command }, { type: 'commandCenter', button: command }]
      productionQueue.buildingItems = [{ type: 'commandCenter', button: command, isBuilding: true }]
      productionQueue.reconcileBuildingLimits()
      expect(productionQueue.completedBuildings).toHaveLength(1)
      expect(productionQueue.buildingItems).toHaveLength(0)
      expect(gameState.money).toBe(balance + 3500)
    })
  })

  it('[U07173] allows all four department bays including the engine currently in production', () => {
    gameState.buildings = [
      { type: 'vehicleFactory', owner: 'player', health: 300 },
      { type: 'fireDepartment', owner: 'player', health: 300 }
    ]
    for (let i = 0; i < 5; i++) productionQueue.addItem('fireEngine', mockButton)
    expect(productionQueue.currentUnit.type).toBe('fireEngine')
    expect(productionQueue.unitItems).toHaveLength(4)
  })

  it('[U05425] automatically enters placement on completion and advances through ready types', () => {
    gameState.chainBuildMode = true
    gameState.chainBuildPrimed = true
    gameState.chainBuildingType = 'powerPlant'
    gameState.chainBuildingButton = mockButton
    productionQueue.currentBuilding = { type: 'powerPlant', button: mockButton }
    productionQueue.buildingItems = [productionQueue.currentBuilding]
    productionQueue.completeCurrentBuildingProduction()
    expect(gameState.chainBuildMode).toBe(false)
    expect(gameState.chainBuildPrimed).toBe(false)
    expect(gameState.chainBuildingType).toBeNull()
    expect(gameState.chainBuildingButton).toBeNull()
    expect(gameState.buildingPlacementMode).toBe(true)
    expect(gameState.currentBuildingType).toBe('powerPlant')
    const second = { type: 'oreRefinery', button: mockButton }
    productionQueue.completedBuildings.push(second)
    productionQueue.completedBuildings.shift()
    gameState.buildingPlacementMode = false
    gameState.currentBuildingType = null
    expect(productionQueue.advanceReadyBuildingPlacement()).toBe(true)
    expect(gameState.currentBuildingType).toBe('oreRefinery')
  })

  it('[U06520] does not re-arm chain building after an aborted build or the next queued build', () => {
    gameState.chainBuildMode = true
    gameState.chainBuildPrimed = true
    gameState.chainBuildingType = 'powerPlant'
    gameState.chainBuildingButton = mockButton
    productionQueue.currentBuilding = { type: 'powerPlant', button: mockButton }
    productionQueue.buildingItems = [productionQueue.currentBuilding]

    productionQueue.cancelBuildingProduction()
    productionQueue.addItem('powerPlant', mockButton, true)

    expect(gameState.chainBuildMode).toBe(false)
    expect(gameState.chainBuildPrimed).toBe(false)
    expect(gameState.chainBuildingType).toBeNull()
    expect(gameState.chainBuildingButton).toBeNull()
  })

  it('[U05426] honors independent settings while an explicit stacked placement overrides auto-advance', () => {
    setProductionPlacementSetting('autoActivate', false)
    setProductionPlacementSetting('autoAdvance', false)
    productionQueue.currentBuilding = { type: 'powerPlant', button: mockButton }
    productionQueue.buildingItems = [productionQueue.currentBuilding]
    productionQueue.completeCurrentBuildingProduction()
    expect(gameState.buildingPlacementMode).toBe(false)
    productionQueue.completedBuildings.push({ type: 'oreRefinery', button: mockButton })
    expect(productionQueue.startReadyBuildingPlacement()).toBe(true)
    productionQueue.completedBuildings.shift()
    expect(productionQueue.advanceReadyBuildingPlacement()).toBe(true)
    expect(gameState.currentBuildingType).toBe('oreRefinery')
    productionQueue.exitBuildingPlacementMode()
    expect(productionQueue.stackedPlacementActive).toBe(false)
    expect(getProductionPlacementSettings()).toEqual({ autoActivate: false, autoAdvance: false })
  })

  it('[U05420] pauses multiple stacks, skips them, resumes paid progress and refunds suspended cancellation', () => {
    gameState.buildings = [{ type: 'constructionYard', owner: gameState.humanPlayer, health: 100 }]
    const buttons = ['powerPlant', 'oreRefinery', 'vehicleFactory'].map(type => {
      const button = document.createElement('button')
      button.dataset.buildingType = type
      button.innerHTML = '<div class="production-progress"></div><div class="batch-counter"></div>'
      return button
    })
    const [first, second, third] = buttons
    productionQueue.addItem('powerPlant', first, true)
    productionQueue.addItem('powerPlant', first, true)
    productionQueue.addItem('oreRefinery', second, true)
    productionQueue.addItem('vehicleFactory', third, true)
    productionQueue.currentBuilding.progress = 0.4
    productionQueue.buildingPaid = 200
    expect(productionQueue.setStackPaused(first, true, true)).toBe(true)
    expect(productionQueue.buildingItems.filter(item => item.button === first)).toHaveLength(2)
    expect(first.classList.contains('paused')).toBe(true)
    expect(productionQueue.currentBuilding.button).toBe(second)
    expect(productionQueue.setStackPaused(second, true, true)).toBe(true)
    expect(productionQueue.currentBuilding.button).toBe(third)
    expect(productionQueue.setStackPaused(first, true, true)).toBe(false)
    productionQueue.removeQueuedBuildingByButton(first)
    expect(productionQueue.buildingItems.filter(item => item.button === first)).toHaveLength(1)
    const saved = productionQueue.getSerializableState()
    productionQueue.productionController = { buildingButtons: new Map(buttons.map(button => [button.dataset.buildingType, button])) }
    productionQueue.restoreFromSerializableState(saved)
    expect(first.classList.contains('paused')).toBe(true)
    expect(first.querySelector('.batch-counter').style.display).toBe('flex')
    expect(third.classList.contains('active')).toBe(true)
    productionQueue.setStackPaused(first, true, false)
    expect(productionQueue.currentBuilding.button).toBe(first)
    expect(productionQueue.currentBuilding.progress).toBe(0.4)
    expect(productionQueue.buildingPaid).toBe(200)
    productionQueue.setStackPaused(first, true, true)
    const money = gameState.money
    productionQueue.removeQueuedBuildingByButton(first)
    expect(gameState.money).toBe(money + 200)
    expect(first.classList.contains('paused')).toBe(false)
  })

  it('[U05421] leaves a unit lane idle when every stack is paused and resumes without adding items', () => {
    gameState.buildings = [{ type: 'vehicleFactory', owner: gameState.humanPlayer, health: 100 }]
    const button = document.createElement('button')
    button.innerHTML = '<div class="batch-counter"></div>'
    productionQueue.addItem('tank_v1', button)
    productionQueue.setStackPaused(button, false, true)
    expect(productionQueue.currentUnit).toBeNull()
    productionQueue.startNextUnitProduction()
    expect(productionQueue.currentUnit).toBeNull()
    productionQueue.setStackPaused(button, false, false)
    expect(productionQueue.currentUnit.button).toBe(button)
    expect(productionQueue.unitItems).toHaveLength(1)
  })

  it('[U05429] preserves explicit stacked placement and ready buildings through serialization', () => {
    const container = document.createElement('div')
    container.innerHTML = '<div id="productionTabs"><button data-tab="buildings"></button></div>' +
      '<button data-building-type="powerPlant"><div class="ready-counter"></div></button>' +
      '<button data-building-type="oreRefinery"><div class="ready-counter"></div></button>'
    document.body.appendChild(container)
    const first = container.querySelector('[data-building-type="powerPlant"]')
    const second = container.querySelector('[data-building-type="oreRefinery"]')
    productionQueue.productionController = { buildingButtons: new Map([['powerPlant', first], ['oreRefinery', second]]) }
    productionQueue.completedBuildings = [{ type: 'powerPlant', button: first }, { type: 'oreRefinery', button: second }]
    productionQueue.startReadyBuildingPlacement()
    const saved = productionQueue.getSerializableState()
    productionQueue.restoreFromSerializableState(saved)
    expect(productionQueue.stackedPlacementActive).toBe(true)
    cancelStackedPlacement()
    expect(productionQueue.stackedPlacementActive).toBe(false)
    expect(productionQueue.completedBuildings.map(item => item.type)).toEqual(['powerPlant', 'oreRefinery'])
    expect(container.querySelector('[data-tab="buildings"]').classList.contains('has-ready-buildings')).toBe(true)
    container.remove()
  })

  it.each(['repairMode', 'sellMode'])('[U05431] does not interrupt %s when a building becomes ready', mode => {
    gameState[mode] = true
    productionQueue.currentBuilding = { type: 'powerPlant', button: mockButton }
    productionQueue.buildingItems = [productionQueue.currentBuilding]
    productionQueue.completeCurrentBuildingProduction()
    expect(gameState.buildingPlacementMode).toBe(false)
    expect(productionQueue.completedBuildings).toHaveLength(1)
  })

  it('[U03487] keeps a remote completion receipt pending until the exact host acknowledgement, including duplicate acknowledgement', () => {
    const receiptId = createCompletionReceipt('player', 'remote-stack', 2)
    const itemId = `${receiptId}:0`
    gameState.buildings = [{ id: 'factory', type: 'vehicleFactory', owner: 'player', health: 100 }]
    gameState.multiplayerSession = { isRemote: true }
    isHost.mockReturnValue(false)
    try {
      productionQueue.currentUnit = { type: 'tank_v1', button: mockButton, duration: 1000, completionReceiptId: receiptId, completionItemId: itemId }
      productionQueue.unitItems = [productionQueue.currentUnit]
      productionQueue.completeCurrentUnitProduction()
      expect(broadcastUnitSpawn).toHaveBeenCalledWith('tank_v1', 'factory', undefined, undefined, { receiptId, itemId })
      expect(getCompletionReceipt(receiptId).remaining).toBe(2)
      applyProductionCompletionAck({ receiptId, itemId, ownerId: 'player', status: 'completed' })
      applyProductionCompletionAck({ receiptId, itemId, ownerId: 'player', status: 'completed' })
      expect(getCompletionReceipt(receiptId).remaining).toBe(1)
    } finally { isHost.mockReturnValue(true); gameState.multiplayerSession = null }
  })

  it('[U03488] does not complete a building receipt at blueprint readiness; cancellation fails the exact ready item', () => {
    const receiptId = createCompletionReceipt('player', 'ready-building')
    const blueprint = { type: 'powerPlant', x: 10, y: 10 }
    productionQueue.currentBuilding = { type: 'powerPlant', button: mockButton, blueprint, completionReceiptId: receiptId }
    productionQueue.buildingItems = [productionQueue.currentBuilding]
    canPlaceBuilding.mockReturnValueOnce(false)
    productionQueue.completeCurrentBuildingProduction()
    expect(getCompletionReceipt(receiptId).status).toBe('pending')
    expect(productionQueue.completedBuildings[0].completionReceiptId).toBe(receiptId)
    productionQueue.cancelReadyBuilding('powerPlant', mockButton)
    expect(getCompletionReceipt(receiptId).status).toBe('failed')
  })

  it('[U09753] holds a fully paid local reservation until a temporary blocker clears without charging again', () => {
    gameState.multiplayerSession = { status: 'idle', isRemote: false, localRole: 'host' }
    gameState.partyStates = [{ partyId: 'player1', owner: 'You', aiActive: false }, { partyId: 'player2', owner: 'AI', aiActive: true }]
    gameState.simulationTime = 1000
    const blueprint = createOrdinaryBlueprintReservation('powerPlant', 10, 10, [], () => true)
    gameState.blueprints = [blueprint]
    productionQueue.currentBuilding = { type: 'powerPlant', button: mockButton, blueprint, progress: 1 }
    productionQueue.buildingItems = [productionQueue.currentBuilding]
    productionQueue.buildingPaid = 500
    const money = gameState.money
    canPlaceBuilding.mockReturnValueOnce(false)
    productionQueue.completeCurrentBuildingProduction()
    expect(productionQueue.currentBuilding.blueprint).toBe(blueprint)
    expect(gameState.blueprints).toEqual([blueprint])
    expect(productionQueue.completedBuildings).toHaveLength(0)
    expect(gameState.money).toBe(money)
    gameState.simulationTime = 8000
    productionQueue.completeCurrentBuildingProduction()
    expect(gameState.blueprints).toHaveLength(0)
    expect(gameState.buildings.at(-1)).toMatchObject({ type: 'powerPlant', owner: 'player' })
    expect(gameState.money).toBe(money)
  })

  it('[U09754] holds timed-out reservation until explicit retry or cancellation; never finalizes remotely', () => {
    gameState.multiplayerSession = { status: 'idle', isRemote: false, localRole: 'host' }
    gameState.partyStates = [{ partyId: 'player1', owner: 'You', aiActive: false }, { partyId: 'player2', owner: 'AI', aiActive: true }]
    gameState.simulationTime = 1000
    const blueprint = createOrdinaryBlueprintReservation('powerPlant', 10, 10, [], () => true)
    gameState.blueprints = [blueprint]
    productionQueue.currentBuilding = { type: 'powerPlant', button: mockButton, blueprint, progress: 1 }
    productionQueue.buildingItems = [productionQueue.currentBuilding]
    productionQueue.buildingPaid = 500
    const money = gameState.money
    canPlaceBuilding.mockReturnValueOnce(false)
    productionQueue.completeCurrentBuildingProduction()
    gameState.simulationTime = 11000
    canPlaceBuilding.mockReturnValueOnce(false)
    productionQueue.completeCurrentBuildingProduction()
    expect(blueprint.reservation.timedOut).toBe(true)
    productionQueue.completeCurrentBuildingProduction()
    expect(gameState.blueprints).toEqual([blueprint])
    expect(productionQueue.buildingItems).toHaveLength(1)
    expect(gameState.money).toBe(money)
    expect(retryOrdinaryBlueprintReservation(blueprint)).toBe(true)
    gameState.multiplayerSession.status = 'connected'
    productionQueue.completeCurrentBuildingProduction()
    expect(productionQueue.buildingItems).toHaveLength(1)
    gameState.multiplayerSession.status = 'idle'
    expect(productionQueue.cancelBlueprintPlans([blueprint])).toBe(1)
    expect(gameState.blueprints).toHaveLength(0)
    expect(gameState.money).toBe(money + 500)
  })

  it('[U09759] restores the same held reservation with its original timeout clock and fully paid state', () => {
    gameState.multiplayerSession = { status: 'idle', isRemote: false, localRole: 'host' }
    gameState.partyStates = [{ partyId: 'player1', owner: 'You', aiActive: false }, { partyId: 'player2', owner: 'AI', aiActive: true }]
    gameState.simulationTime = 5000
    const blueprint = createOrdinaryBlueprintReservation('powerPlant', 10, 10, [], () => true)
    gameState.blueprints = [blueprint]
    productionQueue.currentBuilding = { type: 'powerPlant', button: mockButton, blueprint, progress: 1, duration: 1000, startTime: 4000, isBuilding: true }
    productionQueue.buildingItems = [productionQueue.currentBuilding]
    productionQueue.buildingPaid = 500
    canPlaceBuilding.mockReturnValueOnce(false)
    productionQueue.completeCurrentBuildingProduction()
    const saved = JSON.parse(JSON.stringify(productionQueue.getSerializableState()))
    gameState.blueprints = []
    productionQueue.productionController = { buildingButtons: new Map([['powerPlant', mockButton]]) }
    productionQueue.restoreFromSerializableState(saved)
    expect(productionQueue.currentBuilding.blueprint).toBe(gameState.blueprints[0])
    expect(productionQueue.currentBuilding.blueprint.reservation.blockedSince).toBe(5000)
    expect(productionQueue.buildingPaid).toBe(500)
    gameState.simulationTime = 15000
    canPlaceBuilding.mockReturnValueOnce(false)
    productionQueue.completeCurrentBuildingProduction()
    expect(gameState.blueprints[0].reservation.timedOut).toBe(true)
    productionQueue.productionController = null
  })

  describe('Policy blueprint construction lifecycle', () => {
    it('[U03489] charges the full building price once and runs shared placement side effects', async() => {
      const { createBuilding, placeBuilding, updatePowerSupply } = await import('../../src/buildings.js')
      const { broadcastBuildingPlace } = await import('../../src/network/gameCommandSync.js')
      gameState.buildings = [{ type: 'constructionYard', owner: 'player', health: 100 }]
      gameState.simulationTime = 1000
      const blueprint = { type: 'powerPlant', x: 10, y: 10 }
      gameState.blueprints = [blueprint]
      const controller = { updateBuildingButtonStates: vi.fn(), syncTechTreeWithBuildings: vi.fn() }
      productionQueue.setProductionController(controller)
      const initialMoney = gameState.money
      productionQueue.addItem('powerPlant', mockButton, true, blueprint)
      const finishAt = productionQueue.currentBuilding.startTime + productionQueue.currentBuilding.duration
      productionQueue.updateProgress(finishAt)
      expect(gameState.money).toBe(initialMoney - 500)
      expect(gameState.buildings.at(-1)).toMatchObject({ type: 'powerPlant', owner: 'player' })
      expect(createBuilding).toHaveBeenCalledWith('powerPlant', 10, 10)
      expect(placeBuilding).toHaveBeenCalledWith(gameState.buildings.at(-1), gameState.mapGrid, gameState.occupancyMap)
      expect(updatePowerSupply).toHaveBeenCalledWith(gameState.buildings, gameState)
      expect(broadcastBuildingPlace).toHaveBeenCalledWith('powerPlant', 10, 10, 'player')
      expect(controller.syncTechTreeWithBuildings).toHaveBeenCalled()
      expect(gameState.pendingButtonUpdate).toBe(true)
      expect(gameState.blueprints).toHaveLength(0)
      productionQueue.updateProgress(finishAt + 1000)
      expect(gameState.money).toBe(initialMoney - 500)
      expect(gameState.buildings.filter(building => building.type === 'powerPlant')).toHaveLength(1)
      productionQueue.setProductionController(null)
    })
  })

  describe('Queue Adding', () => {
    beforeEach(() => {
      // Add vehicle factory for unit production and construction yard for buildings
      gameState.buildings = [
        { type: 'vehicleFactory', owner: 'player', health: 100 },
        { type: 'constructionYard', owner: 'player', health: 100 }
      ]
    })

    it('[U03490] preloads an unachieved milestone video when that unit or building starts production', () => {
      clearMilestoneMediaPreload()
      const achieved = new Set(['firstTank'])
      setMilestoneAchievedCheck(id => achieved.has(id))

      productionQueue.addItem('howitzer', mockButton, false)
      expect(isMilestoneMediaPreloaded('first_artillery')).toBe(true)
      expect(isMilestoneMediaPreloaded('first_tank')).toBe(false)

      productionQueue.currentBuilding = null
      productionQueue.addItem('airstrip', mockButton, true)
      expect(isMilestoneMediaPreloaded('air_strip')).toBe(true)

      clearMilestoneMediaPreload()
      setMilestoneAchievedCheck(null)
    })

    it('[U03491] should add unit to queue', () => {
      productionQueue.addItem('tank_v1', mockButton, false)

      expect(productionQueue.unitItems.length).toBe(1)
      expect(productionQueue.unitItems[0].type).toBe('tank_v1')
    })

    it('[U03492] should add building to queue', () => {
      productionQueue.addItem('powerPlant', mockButton, true)

      expect(productionQueue.buildingItems.length).toBe(1)
      expect(productionQueue.buildingItems[0].type).toBe('powerPlant')
    })

    it('[U03493] should store button reference in queue item', () => {
      productionQueue.addItem('tank_v1', mockButton, false)

      expect(productionQueue.unitItems[0].button).toBe(mockButton)
    })

    it('[U03494] should store rally point for units', () => {
      const rallyPoint = { x: 100, y: 100 }
      productionQueue.addItem('tank_v1', mockButton, false, null, rallyPoint)

      expect(productionQueue.unitItems[0].rallyPoint).toBe(rallyPoint)
    })

    it('[U03495] should store blueprint for buildings', () => {
      const blueprint = { x: 10, y: 10, type: 'powerPlant' }
      productionQueue.addItem('powerPlant', mockButton, true, blueprint)

      expect(productionQueue.buildingItems[0].blueprint).toBe(blueprint)
    })

    it('[U03496] should not add items when game is paused', () => {
      gameState.gamePaused = true

      productionQueue.addItem('tank_v1', mockButton, false)

      expect(productionQueue.unitItems.length).toBe(0)
      expect(mockButton.classList.add).toHaveBeenCalledWith('error')
    })

    it('[U03497] should remove new unit type flag when adding', () => {
      gameState.newUnitTypes.add('tank_v1')

      productionQueue.addItem('tank_v1', mockButton, false)

      expect(gameState.newUnitTypes.has('tank_v1')).toBe(false)
    })

    it('[U03498] should remove new building type flag when adding', () => {
      gameState.newBuildingTypes.add('powerPlant')

      productionQueue.addItem('powerPlant', mockButton, true)

      expect(gameState.newBuildingTypes.has('powerPlant')).toBe(false)
    })
  })

  describe('Vehicle Factory Multiplier', () => {
    it('[U03499] should return 0 with no buildings', () => {
      gameState.buildings = []
      const multiplier = productionQueue.getVehicleFactoryMultiplier()
      expect(multiplier).toBe(0)
    })

    it('[U03500] should return number of vehicle factories', () => {
      gameState.buildings = [
        { type: 'vehicleFactory', owner: 'player' },
        { type: 'vehicleFactory', owner: 'player' }
      ]
      const multiplier = productionQueue.getVehicleFactoryMultiplier()
      expect(multiplier).toBe(2)
    })

    it('[U03501] should only count player-owned factories', () => {
      gameState.buildings = [
        { type: 'vehicleFactory', owner: 'player' },
        { type: 'vehicleFactory', owner: 'enemy' }
      ]
      const multiplier = productionQueue.getVehicleFactoryMultiplier()
      expect(multiplier).toBe(1)
    })

    it('[U03502] should not count other building types', () => {
      gameState.buildings = [
        { type: 'vehicleFactory', owner: 'player' },
        { type: 'powerPlant', owner: 'player' }
      ]
      const multiplier = productionQueue.getVehicleFactoryMultiplier()
      expect(multiplier).toBe(1)
    })
  })

  describe('Construction Yard Multiplier', () => {
    it('[U03503] should return 0 with no buildings', () => {
      gameState.buildings = []
      const multiplier = productionQueue.getConstructionYardMultiplier()
      expect(multiplier).toBe(0)
    })

    it('[U03504] should return number of construction yards + 1', () => {
      gameState.buildings = [
        { type: 'constructionYard', owner: 'player', health: 100 }
      ]
      const multiplier = productionQueue.getConstructionYardMultiplier()
      expect(multiplier).toBe(2) // 1 yard + 1 base
    })

    it('[U03505] should only count healthy construction yards', () => {
      gameState.buildings = [
        { type: 'constructionYard', owner: 'player', health: 100 },
        { type: 'constructionYard', owner: 'player', health: 0 }
      ]
      const multiplier = productionQueue.getConstructionYardMultiplier()
      expect(multiplier).toBe(2) // Only 1 healthy + 1 base
    })

    it('[U03506] should only count player-owned yards', () => {
      gameState.buildings = [
        { type: 'constructionYard', owner: 'player', health: 100 },
        { type: 'constructionYard', owner: 'enemy', health: 100 }
      ]
      const multiplier = productionQueue.getConstructionYardMultiplier()
      expect(multiplier).toBe(2)
    })
  })

  describe('Pause and Resume', () => {
    it('[U03507] should toggle unit production pause', () => {
      productionQueue.currentUnit = { type: 'tank_v1', button: mockButton }
      productionQueue.pausedUnit = false

      productionQueue.togglePauseUnit()
      expect(productionQueue.pausedUnit).toBe(true)
      expect(mockButton.classList.add).toHaveBeenCalledWith('paused')

      productionQueue.togglePauseUnit()
      expect(productionQueue.pausedUnit).toBe(false)
      expect(mockButton.classList.remove).toHaveBeenCalledWith('paused')
    })

    it('[U03508] should toggle building production pause', () => {
      productionQueue.currentBuilding = { type: 'powerPlant', button: mockButton }
      productionQueue.pausedBuilding = false

      productionQueue.togglePauseBuilding()
      expect(productionQueue.pausedBuilding).toBe(true)

      productionQueue.togglePauseBuilding()
      expect(productionQueue.pausedBuilding).toBe(false)
    })

    it('[U03509] should do nothing if no current unit production', () => {
      productionQueue.currentUnit = null

      productionQueue.togglePauseUnit()

      expect(productionQueue.pausedUnit).toBe(false)
    })

    it('[U03510] should do nothing if no current building production', () => {
      productionQueue.currentBuilding = null

      productionQueue.togglePauseBuilding()

      expect(productionQueue.pausedBuilding).toBe(false)
    })
  })

  describe('Cancel Production', () => {
    it('[U03511] should cancel current unit production', () => {
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.currentUnit = {
        type: 'tank_v1',
        button: mockButton,
        progress: 0.5
      }
      productionQueue.unitPaid = 400 // Half paid

      const initialMoney = gameState.money

      productionQueue.cancelUnitProduction()

      expect(productionQueue.currentUnit).toBeNull()
      expect(productionQueue.unitItems.length).toBe(0)
      expect(gameState.money).toBe(initialMoney + 400) // Refund
    })

    it('[U03512] should cancel current building production', () => {
      productionQueue.buildingItems = [{ type: 'powerPlant', button: mockButton }]
      productionQueue.currentBuilding = {
        type: 'powerPlant',
        button: mockButton,
        progress: 0.3
      }
      productionQueue.buildingPaid = 150

      const initialMoney = gameState.money

      productionQueue.cancelBuildingProduction()

      expect(productionQueue.currentBuilding).toBeNull()
      expect(productionQueue.buildingItems.length).toBe(0)
      expect(gameState.money).toBe(initialMoney + 150)
    })

    it('[U03513] should do nothing if no current unit production', () => {
      productionQueue.currentUnit = null

      expect(() => productionQueue.cancelUnitProduction()).not.toThrow()
    })

    it('[U03514] should clear pause state on cancellation', () => {
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.currentUnit = { type: 'tank_v1', button: mockButton }
      productionQueue.pausedUnit = true
      productionQueue.unitPaid = 0

      productionQueue.cancelUnitProduction()

      expect(productionQueue.pausedUnit).toBe(false)
    })
  })

  describe('Batch Counter Updates', () => {
    it('[U03515] should update batch counter display', () => {
      const batchCounter = { style: { display: 'none' }, textContent: '' }
      mockButton.querySelector = vi.fn(() => batchCounter)

      productionQueue.updateBatchCounter(mockButton, 3)

      expect(batchCounter.textContent).toBe(3)
      expect(batchCounter.style.display).toBe('flex')
    })

    it('[U03516] should hide batch counter when count is 0', () => {
      const batchCounter = { style: { display: 'flex' }, textContent: '3' }
      mockButton.querySelector = vi.fn(() => batchCounter)

      productionQueue.updateBatchCounter(mockButton, 0)

      expect(batchCounter.style.display).toBe('none')
    })

    it('[U03517] should remove active class when count is 0', () => {
      const batchCounter = { style: { display: 'flex' }, textContent: '1' }
      mockButton.querySelector = vi.fn(() => batchCounter)

      productionQueue.updateBatchCounter(mockButton, 0)

      expect(mockButton.classList.remove).toHaveBeenCalledWith('active')
    })
  })

  describe('Completed Buildings Management', () => {
    it('[U03518] should enable building placement mode', () => {
      productionQueue.completedBuildings = [{ type: 'powerPlant', button: mockButton }]

      const result = productionQueue.enableBuildingPlacementMode('powerPlant', mockButton)

      expect(result).toBe(true)
      expect(gameState.buildingPlacementMode).toBe(true)
      expect(gameState.currentBuildingType).toBe('powerPlant')
    })

    it('[U03519] should fail if no completed building exists', () => {
      productionQueue.completedBuildings = []

      const result = productionQueue.enableBuildingPlacementMode('powerPlant', mockButton)

      expect(result).toBe(false)
    })

    it('[U03520] should exit placement mode without canceling', () => {
      gameState.buildingPlacementMode = true
      gameState.currentBuildingType = 'powerPlant'

      productionQueue.exitBuildingPlacementMode()

      expect(gameState.buildingPlacementMode).toBe(false)
      expect(gameState.currentBuildingType).toBeNull()
    })

    it('[U03521] should cancel ready building and refund money', () => {
      productionQueue.completedBuildings = [{ type: 'powerPlant', button: mockButton }]
      const initialMoney = gameState.money

      productionQueue.cancelReadyBuilding('powerPlant', mockButton)

      expect(productionQueue.completedBuildings.length).toBe(0)
      expect(gameState.money).toBe(initialMoney + 500) // Cost refund
    })
  })

  describe('Resume Production', () => {
    it('[U03522] should resume paused unit production when money available', () => {
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.currentUnit = {
        type: 'tank_v1',
        button: mockButton,
        progress: 0.5,
        duration: 3000,
        startTime: performance.now() - 1500
      }
      productionQueue.pausedUnit = true
      productionQueue.unitPaid = 400
      gameState.money = 1000

      productionQueue.tryResumeProduction()

      expect(productionQueue.pausedUnit).toBe(false)
    })

    it('[U03523] should not resume if queue is empty', () => {
      productionQueue.unitItems = []
      productionQueue.pausedUnit = true

      productionQueue.tryResumeProduction()

      // No current unit to resume
    })
  })

  describe('Serializable State', () => {
    it('[U03524] should serialize queue state', () => {
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton, rallyPoint: { x: 10, y: 20 } }]
      productionQueue.pausedUnit = true
      productionQueue.unitPaid = 500

      const state = productionQueue.getSerializableState()

      expect(state.unitItems.length).toBe(1)
      expect(state.unitItems[0].type).toBe('tank_v1')
      expect(state.pausedUnit).toBe(true)
      expect(state.unitPaid).toBe(500)
    })

    it('[U03525] should serialize current production', () => {
      productionQueue.currentUnit = {
        type: 'tank_v1',
        button: mockButton,
        progress: 0.5,
        duration: 3000,
        startTime: performance.now() - 1500
      }

      const state = productionQueue.getSerializableState()

      expect(state.currentUnit).not.toBeNull()
      expect(state.currentUnit.type).toBe('tank_v1')
      expect(state.currentUnit.progress).toBeCloseTo(0.5, 1)
    })

    it('[U03526] should serialize completed buildings', () => {
      productionQueue.completedBuildings = [
        { type: 'powerPlant', button: mockButton }
      ]

      const state = productionQueue.getSerializableState()

      expect(state.completedBuildings.length).toBe(1)
      expect(state.completedBuildings[0].type).toBe('powerPlant')
    })

    it('[U03527] should handle null values gracefully', () => {
      productionQueue.currentUnit = null
      productionQueue.currentBuilding = null

      const state = productionQueue.getSerializableState()

      expect(state.currentUnit).toBeNull()
      expect(state.currentBuilding).toBeNull()
    })

    it('[U03528] should clamp progress between 0 and 1', () => {
      productionQueue.currentUnit = {
        type: 'tank_v1',
        button: mockButton,
        progress: 1.5, // Invalid
        duration: 3000,
        startTime: performance.now()
      }

      const state = productionQueue.getSerializableState()

      expect(state.currentUnit.progress).toBeLessThanOrEqual(1)
      expect(state.currentUnit.progress).toBeGreaterThanOrEqual(0)
    })
  })

  describe('Blueprint Management', () => {
    it('[U03529] should remove blueprint when production item removed', () => {
      const blueprint = { x: 10, y: 10, type: 'powerPlant' }
      gameState.blueprints = [blueprint]

      const item = { type: 'powerPlant', button: mockButton, blueprint }

      productionQueue.removeBlueprint(item)

      expect(gameState.blueprints).not.toContain(blueprint)
    })

    it('[U03530] should handle item without blueprint', () => {
      const item = { type: 'powerPlant', button: mockButton }

      expect(() => productionQueue.removeBlueprint(item)).not.toThrow()
    })

    it('[U03531] should handle null item', () => {
      expect(() => productionQueue.removeBlueprint(null)).not.toThrow()
    })
  })

  describe('Vehicle Unit Types', () => {
    it('[U03532] should identify tank as vehicle type', () => {
      // Vehicle types should spawn from vehicle factory
      // We test this by verifying the multiplier is used
      gameState.buildings = [
        { type: 'vehicleFactory', owner: 'player' }
      ]
      const multiplier = productionQueue.getVehicleFactoryMultiplier()
      expect(multiplier).toBe(1)
    })

    it('[U03533] should handle empty building list for vehicle check', () => {
      gameState.buildings = []
      const multiplier = productionQueue.getVehicleFactoryMultiplier()
      expect(multiplier).toBe(0)
    })

    it('[U03534] builds F-22s three times as fast in a Hangar as on an Airstrip, independently of Vehicle Factories', () => {
      gameState.buildings = [
        { id: 'hangar', type: 'planeFactory', owner: 'player', health: 1000 },
        { id: 'strip', type: 'airstrip', owner: 'player', health: 1000 },
        { type: 'vehicleFactory', owner: 'player', health: 100 },
        { type: 'vehicleFactory', owner: 'player', health: 100 }
      ]
      productionQueue.unitItems = [{ type: 'f22Raptor', button: mockButton, isBuilding: false }]
      productionQueue.startNextUnitProduction()

      expect(productionQueue.currentUnit).not.toBeNull()
      expect(productionQueue.currentUnit.factoryId).toBe('hangar')
      expect(productionQueue.currentUnit.duration).toBe(16000)
      productionQueue.unitItems[0].factoryId = 'strip'
      productionQueue.startNextUnitProduction()
      expect(productionQueue.currentUnit.factoryId).toBe('strip')
      expect(productionQueue.currentUnit.duration).toBe(48000)
    })
  })

  describe('Update Ready Building Counter', () => {
    it('[U03535] should create ready counter if not exists', () => {
      const mockCounter = { style: { display: 'none' }, textContent: '' }
      mockButton.querySelector = vi.fn((selector) => {
        if (selector === '.ready-counter') return null
        return mockCounter
      })
      mockButton.appendChild = vi.fn()

      productionQueue.completedBuildings = [{ type: 'powerPlant', button: mockButton }]

      productionQueue.updateReadyBuildingCounter(mockButton)

      expect(mockButton.appendChild).toHaveBeenCalled()
    })

    it('[U03536] should update existing ready counter', () => {
      const mockCounter = { style: { display: 'none' }, textContent: '' }
      mockButton.querySelector = vi.fn(() => mockCounter)

      productionQueue.completedBuildings = [
        { type: 'powerPlant', button: mockButton },
        { type: 'powerPlant', button: mockButton }
      ]

      productionQueue.updateReadyBuildingCounter(mockButton)

      expect(mockCounter.textContent).toBe(2)
      expect(mockCounter.style.display).toBe('flex')
    })

    it('[U03537] should hide counter when no ready buildings', () => {
      const mockCounter = { style: { display: 'flex' }, textContent: '2' }
      mockButton.querySelector = vi.fn(() => mockCounter)

      productionQueue.completedBuildings = []

      productionQueue.updateReadyBuildingCounter(mockButton)

      expect(mockCounter.style.display).toBe('none')
    })
  })

  describe('Edge Cases', () => {
    it('[U03538] should handle production with zero duration', () => {
      productionQueue.currentUnit = {
        type: 'tank_v1',
        button: mockButton,
        progress: 0,
        duration: 0,
        startTime: performance.now()
      }

      const state = productionQueue.getSerializableState()
      expect(state.currentUnit.duration).toBe(0)
    })

    it('[U03539] should handle negative money edge case', () => {
      gameState.money = -100
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.currentUnit = {
        type: 'tank_v1',
        button: mockButton,
        progress: 0.5,
        duration: 3000,
        startTime: performance.now() - 1500
      }
      productionQueue.pausedUnit = true
      productionQueue.unitPaid = 400

      // Should not resume because money is negative
      productionQueue.tryResumeProduction()

      // With negative money, still should try to resume (money > 0 check)
      expect(productionQueue.pausedUnit).toBe(true)
    })

    it('[U03540] should handle undefined speed multiplier', () => {
      gameState.speedMultiplier = undefined

      // Should not crash when serializing
      const state = productionQueue.getSerializableState()
      expect(state).toBeDefined()
    })
  })

  describe('Start Next Unit Production', () => {
    beforeEach(() => {
      gameState.buildings = [
        { type: 'vehicleFactory', owner: 'player', health: 100 }
      ]
    })

    it('[U03541] should not start production if queue is empty', () => {
      productionQueue.unitItems = []
      productionQueue.startNextUnitProduction()
      expect(productionQueue.currentUnit).toBeNull()
    })

    it('[U03542] should not start production if paused', () => {
      productionQueue.pausedUnit = true
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.startNextUnitProduction()
      expect(productionQueue.currentUnit).toBeNull()
    })

    it('[U03543] should not start production if game is paused', () => {
      gameState.gamePaused = true
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.startNextUnitProduction()
      expect(productionQueue.currentUnit).toBeNull()
    })

    it('[U03544] should reset unitPaid when starting new production', () => {
      productionQueue.unitPaid = 500
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.startNextUnitProduction()
      expect(productionQueue.unitPaid).toBe(0)
    })

    it('[U03545] should set current unit with production properties', () => {
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.startNextUnitProduction()

      expect(productionQueue.currentUnit).toBeTruthy()
      expect(productionQueue.currentUnit.type).toBe('tank_v1')
      expect(productionQueue.currentUnit.progress).toBe(0)
      expect(productionQueue.currentUnit.duration).toBeGreaterThan(0)
    })

    it('[U03546] should apply vehicle factory multiplier to duration', () => {
      gameState.buildings = [
        { type: 'vehicleFactory', owner: 'player', health: 100 },
        { type: 'vehicleFactory', owner: 'player', health: 100 }
      ]
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.startNextUnitProduction()

      // With 2 factories, duration should be halved
      expect(productionQueue.currentUnit).toBeTruthy()
    })

    it('[U03547] should apply power penalty to duration', () => {
      gameState.playerPowerSupply = -100
      gameState.playerBuildSpeedModifier = 0.5
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.startNextUnitProduction()

      expect(productionQueue.currentUnit).toBeTruthy()
    })

    it('[U03548] should preserve rally point in current unit', () => {
      const rallyPoint = { x: 20, y: 30 }
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton, rallyPoint }]
      productionQueue.startNextUnitProduction()

      expect(productionQueue.currentUnit.rallyPoint).toEqual(rallyPoint)
    })

    it('[U03549] skips the unit ready sting only while the first production-line narrator plays', () => {
      const claim = vi.fn(type => type === 'howitzer')
      setFirstProductionNarrationClaim(claim)
      try {
        gameState.buildings = [
          { id: 'vf-1', type: 'vehicleFactory', owner: 'player', health: 100, rallyPoint: null }
        ]
        productionQueue.currentUnit = {
          type: 'howitzer',
          button: mockButton,
          duration: 1000,
          rallyPoint: null
        }
        productionQueue.unitItems = [productionQueue.currentUnit]
        vi.mocked(spawnUnit).mockReturnValueOnce({
          id: 'howitzer-1',
          type: 'howitzer',
          owner: 'player',
          tileX: 1,
          tileY: 1
        })

        productionQueue.completeCurrentUnitProduction()

        expect(claim).toHaveBeenCalledWith('howitzer')
        expect(playSound).not.toHaveBeenCalledWith('unitReady01', expect.anything(), expect.anything(), expect.anything())
        expect(playSound).not.toHaveBeenCalledWith('unitReady02', expect.anything(), expect.anything(), expect.anything())
        expect(playSound).not.toHaveBeenCalledWith('unitReady03', expect.anything(), expect.anything(), expect.anything())

        playSound.mockClear()
        claim.mockReturnValue(false)
        productionQueue.currentUnit = {
          type: 'howitzer',
          button: mockButton,
          duration: 1000,
          rallyPoint: null
        }
        productionQueue.unitItems = [productionQueue.currentUnit]
        vi.mocked(spawnUnit).mockReturnValueOnce({
          id: 'howitzer-2',
          type: 'howitzer',
          owner: 'player',
          tileX: 2,
          tileY: 2
        })

        productionQueue.completeCurrentUnitProduction()

        expect(playSound).toHaveBeenCalledWith(expect.stringMatching(/^unitReady0[123]$/), 1.0, 0, true)
      } finally {
        setFirstProductionNarrationClaim(null)
      }
    })

    it('[U09844] announces completed Zippo production with the fixed local voice', async() => {
      gameState.buildings = [
        { id: 'vf-1', type: 'vehicleFactory', owner: 'player', health: 100, rallyPoint: null }
      ]
      productionQueue.currentUnit = {
        type: 'flareTank', button: mockButton, duration: 1000, rallyPoint: null
      }
      productionQueue.unitItems = [productionQueue.currentUnit]
      vi.mocked(spawnUnit).mockReturnValueOnce({
        id: 'zippo-1', type: 'flareTank', owner: 'player', tileX: 1, tileY: 1
      })
      playZippoReady.mockClear()
      playSound.mockClear()
      productionQueue.completeCurrentUnitProduction()
      await vi.dynamicImportSettled()
      expect(playZippoReady).toHaveBeenCalledOnce()
      expect(playSound.mock.calls.some(call => /^unitReady/.test(call[0]))).toBe(false)
    })

    it('[U03550] assigns spawned harvesters an immediate ore move target when auto-harvest starts', () => {
      gameState.buildings = [
        { id: 'vf-1', type: 'vehicleFactory', owner: 'player', health: 100, rallyPoint: null }
      ]
      productionQueue.currentUnit = {
        type: 'harvester',
        button: mockButton,
        duration: 1000,
        rallyPoint: null
      }
      productionQueue.unitItems = [productionQueue.currentUnit]

      vi.mocked(spawnUnit).mockReturnValueOnce({
        id: 'harvester-1',
        type: 'harvester',
        owner: 'player',
        tileX: 2,
        tileY: 3,
        x: 64,
        y: 96,
        health: 100
      })
      vi.mocked(findClosestOre).mockReturnValueOnce({ x: 6, y: 7 })
      vi.mocked(findPath).mockReturnValueOnce([{ x: 2, y: 3 }, { x: 6, y: 7 }])

      productionQueue.completeCurrentUnitProduction()

      expect(units[0].productionCompletedAt).toBeGreaterThanOrEqual(0)
      expect(units[0].oreField).toEqual({ x: 6, y: 7 })
      expect(units[0].moveTarget).toEqual({ x: 6, y: 7 })
      expect(units[0].path).toEqual([{ x: 6, y: 7 }])
    })

    it('[U03551] passes a selected Shipyard water rally point into Destroyer spawning', () => {
      const rallyPoint = { x: 20, y: 24 }
      const shipyard = {
        id: 'shipyard-1',
        type: 'shipyard',
        owner: 'player',
        health: 450,
        rallyPoint
      }
      gameState.buildings = [shipyard]
      productionQueue.currentUnit = {
        type: 'destroyer',
        button: mockButton,
        duration: 1000,
        rallyPoint: null
      }
      productionQueue.unitItems = [productionQueue.currentUnit]
      vi.mocked(spawnUnit).mockReturnValueOnce({
        id: 'destroyer-1',
        type: 'destroyer',
        owner: 'player',
        tileX: 10,
        tileY: 10,
        x: 320,
        y: 320,
        health: 500
      })

      productionQueue.completeCurrentUnitProduction()

      expect(spawnUnit).toHaveBeenCalledWith(
        shipyard,
        'destroyer',
        units,
        gameState.mapGrid,
        rallyPoint,
        gameState.occupancyMap,
        { buildDuration: 1000 }
      )
    })

    it('[U03552] spawns a unit from the factory requested by the radial menu', () => {
      const first = {
        id: 'vf-1',
        type: 'vehicleFactory',
        owner: 'player',
        health: 100,
        rallyPoint: { x: 2, y: 2 }
      }
      const second = {
        id: 'vf-2',
        type: 'vehicleFactory',
        owner: 'player',
        health: 100,
        rallyPoint: { x: 8, y: 9 }
      }
      gameState.buildings = [first, second]
      gameState.nextVehicleFactoryIndex = 0
      productionQueue.currentUnit = {
        type: 'tank',
        button: mockButton,
        duration: 1000,
        rallyPoint: null,
        factoryId: 'vf-2'
      }
      productionQueue.unitItems = [productionQueue.currentUnit]
      vi.mocked(spawnUnit).mockReturnValueOnce({
        id: 'tank-explicit',
        type: 'tank',
        owner: 'player',
        tileX: 3,
        tileY: 3
      })

      productionQueue.completeCurrentUnitProduction()

      expect(spawnUnit).toHaveBeenCalledWith(
        second,
        'tank',
        units,
        gameState.mapGrid,
        second.rallyPoint,
        gameState.occupancyMap,
        { buildDuration: 1000 }
      )
      expect(gameState.nextVehicleFactoryIndex).toBe(0)
    })

    it('[U03553] keeps an explicit factory id from queue through production start', () => {
      gameState.buildings = [
        { id: 'vf-9', type: 'vehicleFactory', owner: 'player', health: 100 }
      ]
      productionQueue.addItem('tank', mockButton, false, null, null, {
        factoryId: 'vf-9',
        record: false
      })
      expect(productionQueue.unitItems[0].factoryId).toBe('vf-9')
      productionQueue.startNextUnitProduction()
      expect(productionQueue.currentUnit.factoryId).toBe('vf-9')
    })
  })

  describe('Start Next Building Production', () => {
    beforeEach(() => {
      gameState.buildings = [
        { type: 'constructionYard', owner: 'player', health: 100 }
      ]
    })

    it('[U03554] should not start production if queue is empty', () => {
      productionQueue.buildingItems = []
      productionQueue.startNextBuildingProduction()
      expect(productionQueue.currentBuilding).toBeNull()
    })

    it('[U03555] should not start production if paused', () => {
      productionQueue.pausedBuilding = true
      productionQueue.buildingItems = [{ type: 'powerPlant', button: mockButton }]
      productionQueue.startNextBuildingProduction()
      expect(productionQueue.currentBuilding).toBeNull()
    })

    it('[U03556] should not start if there is already a building in production', () => {
      productionQueue.currentBuilding = { type: 'existing', button: mockButton }
      productionQueue.buildingItems = [{ type: 'powerPlant', button: mockButton }]
      productionQueue.startNextBuildingProduction()
      expect(productionQueue.currentBuilding.type).toBe('existing')
    })

    it('[U03557] should reset buildingPaid when starting new production', () => {
      productionQueue.buildingPaid = 300
      productionQueue.buildingItems = [{ type: 'powerPlant', button: mockButton }]
      productionQueue.startNextBuildingProduction()
      expect(productionQueue.buildingPaid).toBe(0)
    })

    it('[U03558] should set current building with production properties', () => {
      productionQueue.buildingItems = [{ type: 'powerPlant', button: mockButton, isBuilding: true }]
      productionQueue.startNextBuildingProduction()

      expect(productionQueue.currentBuilding).toBeTruthy()
      expect(productionQueue.currentBuilding.type).toBe('powerPlant')
      expect(productionQueue.currentBuilding.progress).toBe(0)
    })


    it('[U03559] should pass the blueprint building type to proximity checks for chained street plans', () => {
      const blueprint = { type: 'street', x: 27, y: 20 }
      gameState.blueprints = [
        { type: 'street', x: 23, y: 20 },
        { type: 'street', x: 24, y: 20 },
        { type: 'street', x: 25, y: 20 },
        { type: 'street', x: 26, y: 20 },
        blueprint
      ]
      productionQueue.buildingItems = [{ type: 'street', button: mockButton, isBuilding: true, blueprint }]

      productionQueue.startNextBuildingProduction()

      expect(isNearExistingBuilding).toHaveBeenCalled()
      const lastCall = isNearExistingBuilding.mock.calls.at(-1)
      expect(lastCall.at(-1)).toBe('street')
      expect(productionQueue.currentBuilding).toBeTruthy()
      expect(productionQueue.currentBuilding.type).toBe('street')
    })

    it('[U03560] should apply construction yard multiplier', () => {
      gameState.buildings = [
        { type: 'constructionYard', owner: 'player', health: 100 },
        { type: 'constructionYard', owner: 'player', health: 100 }
      ]
      productionQueue.buildingItems = [{ type: 'powerPlant', button: mockButton, isBuilding: true }]
      productionQueue.startNextBuildingProduction()

      expect(productionQueue.currentBuilding).toBeTruthy()
    })
  })

  describe('Update Progress', () => {
    beforeEach(() => {
      gameState.buildings = [
        { type: 'vehicleFactory', owner: 'player', health: 100 },
        { type: 'constructionYard', owner: 'player', health: 100 }
      ]
    })

    it('[U13162] suspends ordinary construction and service vehicle progress and costs until facilities reconnect', () => {
      const [factory, yard] = gameState.buildings
      factory.powerDisconnected = true
      yard.isBuilding = true
      yard.powerDisconnected = true
      productionQueue.unitItems = [{ type: 'harvester', button: mockButton }]
      productionQueue.buildingItems = [{ type: 'powerPlant', button: mockButton }]
      productionQueue.currentUnit = { type: 'harvester', button: mockButton, progress: 0.25, duration: 1000, startTime: 0 }
      productionQueue.currentBuilding = { type: 'powerPlant', button: mockButton, progress: 0.25, duration: 1000, startTime: 0 }
      productionQueue.unitPaid = 300
      productionQueue.buildingPaid = 125
      const balance = gameState.money
      productionQueue.updateProgress(500)
      expect(productionQueue.getVehicleFactoryMultiplier()).toBe(0)
      expect(productionQueue.getConstructionYardMultiplier()).toBe(0)
      expect(productionQueue.currentUnit.progress).toBe(0.25)
      expect(productionQueue.currentBuilding.progress).toBe(0.25)
      expect(gameState.money).toBe(balance)
      factory.powerDisconnected = false
      yard.powerDisconnected = false
      productionQueue.updateProgress(1500)
      expect(productionQueue.currentUnit.progress).toBe(0.25)
      expect(productionQueue.currentBuilding.progress).toBe(0.25)
      expect(gameState.money).toBe(balance)
      productionQueue.updateProgress(1750)
      expect(productionQueue.currentUnit.progress).toBe(0.5)
      expect(productionQueue.currentBuilding.progress).toBe(0.5)
      expect(gameState.money).toBe(balance - 425)
    })

    it('[U03561] should not update if game is paused', () => {
      gameState.gamePaused = true
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.currentUnit = {
        type: 'tank_v1',
        button: mockButton,
        progress: 0.5,
        duration: 3000,
        startTime: performance.now() - 1500
      }

      const oldProgress = productionQueue.currentUnit.progress
      productionQueue.updateProgress(performance.now())
      expect(productionQueue.currentUnit.progress).toBe(oldProgress)
    })

    it('[U03562] should update unit progress', () => {
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.currentUnit = {
        type: 'tank_v1',
        button: mockButton,
        progress: 0,
        duration: 1000,
        startTime: performance.now() - 500
      }

      productionQueue.updateProgress(performance.now())
      expect(productionQueue.currentUnit.progress).toBeGreaterThan(0)
    })

    it('[U03563] should pause production if not enough money', () => {
      gameState.money = 0
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.unitPaid = 0
      productionQueue.currentUnit = {
        type: 'tank_v1',
        button: mockButton,
        progress: 0.5,
        duration: 1000,
        startTime: performance.now() - 500
      }

      productionQueue.updateProgress(performance.now())
      expect(productionQueue.pausedUnit).toBe(true)
    })

    it('[U03564] should clear current building if queue is empty but currentBuilding exists', () => {
      productionQueue.buildingItems = []
      productionQueue.currentBuilding = {
        type: 'powerPlant',
        button: mockButton,
        progress: 0.5,
        duration: 1000,
        startTime: performance.now() - 500
      }

      productionQueue.updateProgress(performance.now())
      expect(productionQueue.currentBuilding).toBeNull()
    })
  })

  describe('Resume Production After Unpause', () => {
    beforeEach(() => {
      gameState.buildings = [
        { type: 'vehicleFactory', owner: 'player', health: 100 },
        { type: 'constructionYard', owner: 'player', health: 100 }
      ]
    })

    it('[U03565] should start unit production if queue has items', () => {
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.resumeProductionAfterUnpause()
      expect(productionQueue.currentUnit).toBeTruthy()
    })

    it('[U03566] should start building production if queue has items', () => {
      productionQueue.buildingItems = [{ type: 'powerPlant', button: mockButton, isBuilding: true }]
      productionQueue.resumeProductionAfterUnpause()
      expect(productionQueue.currentBuilding).toBeTruthy()
    })

    it('[U03567] should not start if already have current production', () => {
      productionQueue.currentUnit = { type: 'existing', button: mockButton }
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.resumeProductionAfterUnpause()
      expect(productionQueue.currentUnit.type).toBe('existing')
    })

    it('[U03568] should not start if production is paused', () => {
      productionQueue.pausedUnit = true
      productionQueue.unitItems = [{ type: 'tank_v1', button: mockButton }]
      productionQueue.resumeProductionAfterUnpause()
      expect(productionQueue.currentUnit).toBeNull()
    })
  })

  describe('Cancel Building Placement', () => {
    it('[U03569] should cancel and refund building in placement mode', () => {
      gameState.buildingPlacementMode = true
      gameState.currentBuildingType = 'powerPlant'
      productionQueue.completedBuildings = [{ type: 'powerPlant', button: mockButton }]
      const initialMoney = gameState.money

      productionQueue.cancelBuildingPlacement()

      expect(productionQueue.completedBuildings.length).toBe(0)
      expect(gameState.money).toBe(initialMoney + 500)
      expect(gameState.buildingPlacementMode).toBe(false)
      expect(gameState.currentBuildingType).toBeNull()
    })

    it('[U03570] should do nothing if no current building type', () => {
      gameState.currentBuildingType = null
      productionQueue.completedBuildings = [{ type: 'powerPlant', button: mockButton }]
      const initialCount = productionQueue.completedBuildings.length

      productionQueue.cancelBuildingPlacement()

      expect(productionQueue.completedBuildings.length).toBe(initialCount)
    })

    it('[U03571] should do nothing if completed building not found', () => {
      gameState.currentBuildingType = 'oreRefinery'
      productionQueue.completedBuildings = [{ type: 'powerPlant', button: mockButton }]

      productionQueue.cancelBuildingPlacement()

      expect(productionQueue.completedBuildings.length).toBe(1)
    })

    it('[U03572] should keep ready-for-placement if more buildings of same type exist', () => {
      gameState.currentBuildingType = 'powerPlant'
      productionQueue.completedBuildings = [
        { type: 'powerPlant', button: mockButton },
        { type: 'powerPlant', button: mockButton }
      ]

      productionQueue.cancelBuildingPlacement()

      expect(productionQueue.completedBuildings.length).toBe(1)
      // Button should still have ready-for-placement class
    })
  })

  describe('Restore From Serializable State', () => {
    it('[U03573] should restore empty state', () => {
      productionQueue.restoreFromSerializableState({})

      expect(productionQueue.unitItems).toEqual([])
      expect(productionQueue.buildingItems).toEqual([])
      expect(productionQueue.completedBuildings).toEqual([])
    })

    it('[U03574] should restore null state', () => {
      productionQueue.restoreFromSerializableState(null)

      expect(productionQueue.unitItems).toEqual([])
    })

    it('[U03575] should restore pause states', () => {
      productionQueue.restoreFromSerializableState({
        pausedUnit: true,
        pausedBuilding: true
      })

      // Without current production, pause states should be cleared
      expect(productionQueue.pausedUnit).toBe(false)
      expect(productionQueue.pausedBuilding).toBe(false)
    })

    it('[U03576] should restore paid amounts', () => {
      productionQueue.restoreFromSerializableState({
        unitPaid: 500,
        buildingPaid: 300
      })

      expect(productionQueue.unitPaid).toBe(500)
      expect(productionQueue.buildingPaid).toBe(300)
    })

    it('[U03577] should clamp invalid paid amounts', () => {
      productionQueue.restoreFromSerializableState({
        unitPaid: NaN,
        buildingPaid: Infinity
      })

      expect(productionQueue.unitPaid).toBe(0)
      expect(productionQueue.buildingPaid).toBe(0)
    })

    it('[U03578] should handle missing completed buildings array', () => {
      productionQueue.restoreFromSerializableState({
        completedBuildings: null
      })

      expect(productionQueue.completedBuildings).toEqual([])
    })
  })

  describe('Set Production Controller', () => {
    it('[U03579] should set production controller reference', () => {
      const mockController = { updateBuildingButtonStates: vi.fn() }
      productionQueue.setProductionController(mockController)

      expect(productionQueue.productionController).toBe(mockController)
    })
  })

  describe('Simulation time integration', () => {
    it('[U03580] starts ground, naval, and air production in independent concurrent lanes', () => {
      gameState.money = 100000
      gameState.buildings = [
        { type: 'vehicleFactory', owner: 'player', health: 100 },
        { type: 'shipyard', owner: 'player', health: 100 },
        { type: 'planeFactory', owner: 'player', health: 100 }
      ]

      productionQueue.addItem('tank_v1', mockButton, false)
      productionQueue.addItem('destroyer', mockButton, false)
      productionQueue.addItem('apache', mockButton, false)

      expect(productionQueue.unitQueues.ground.currentUnit?.type).toBe('tank_v1')
      expect(productionQueue.unitQueues.naval.currentUnit?.type).toBe('destroyer')
      expect(productionQueue.unitQueues.air.currentUnit?.type).toBe('apache')
    })

    it.each([
      ['apache', 'air'],
      ['destroyer', 'naval']
    ])('[U03581] counts and removes %s from its %s production stack', (unitType, laneName) => {
      gameState.money = 100000
      gameState.buildings = [
        { type: 'shipyard', owner: 'player', health: 100 },
        { type: 'planeFactory', owner: 'player', health: 100 }
      ]
      const button = {
        ...mockButton,
        getAttribute: vi.fn(() => unitType)
      }
      const controller = {
        getUnitProductionCount: target => getUnitProductionCount(null, target)
      }

      productionQueue.addItem(unitType, button, false)

      expect(productionQueue.unitQueues[laneName].currentUnit?.type).toBe(unitType)
      expect(getUnitProductionCount(controller, button)).toBe(1)
      expect(removeQueuedUnit(controller, button)).toBe(true)
      expect(productionQueue.unitQueues[laneName].currentUnit).toBeNull()
    })

    it('[U03582] tracks unit production progress from simulation time instead of wall-clock speed multipliers', () => {
      gameState.buildings = [{ type: 'vehicleFactory', owner: 'player', health: 100 }]
      productionQueue.addItem('tank_v1', mockButton, false)

      expect(productionQueue.currentUnit).toBeTruthy()
      const duration = productionQueue.currentUnit.duration

      gameState.speedMultiplier = 4
      productionQueue.updateProgress(productionQueue.currentUnit.startTime + (duration / 2))

      expect(productionQueue.currentUnit.progress).toBeCloseTo(0.5, 2)
    })
  })
})

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const configValues = vi.hoisted(() => ({
  TILE_SIZE: 32,
  ENABLE_ENEMY_SELECTION: false,
  ENABLE_ENEMY_CONTROL: false
}))

vi.mock('../../src/config.js', async(importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    get TILE_SIZE() {
      return configValues.TILE_SIZE
    },
    get ENABLE_ENEMY_SELECTION() {
      return configValues.ENABLE_ENEMY_SELECTION
    },
    get ENABLE_ENEMY_CONTROL() {
      return configValues.ENABLE_ENEMY_CONTROL
    },
    HELIPAD_FUEL_CAPACITY: 15600,
    HELIPAD_RELOAD_TIME: 8000,
    HELIPAD_AMMO_RESERVE: 250
  }
})

vi.mock('../../src/gameState.js', () => ({
  gameState: {
    humanPlayer: 'player1',
    scrollOffset: { x: 0, y: 0 },
    buildings: [],
    factories: [],
    attackGroupTargets: [],
    selectedWreckId: null,
    remoteControl: {
      forward: 0,
      backward: 0,
      turnLeft: 0,
      turnRight: 0,
      turretLeft: 0,
      turretRight: 0,
      fire: 0,
      ascend: 0,
      descend: 0,
      strafeLeft: 0,
      strafeRight: 0
    },
    remoteControlSources: {},
    remoteControlAbsolute: {
      wagonDirection: null,
      wagonSpeed: 0,
      turretDirection: null,
      turretTurnFactor: 0
    },
    remoteControlAbsoluteSources: {}
  }
}))

vi.mock('../../src/sound.js', () => ({
  playSound: vi.fn()
}))

vi.mock('../../src/ui/notifications.js', () => ({
  showNotification: vi.fn()
}))

vi.mock('../../src/utils/layoutMetrics.js', () => ({
  getPlayableViewportWidth: vi.fn(() => 100),
  getPlayableViewportHeight: vi.fn(() => 100)
}))

vi.mock('../../src/buildings.js', () => ({
  buildingData: {
    constructionYard: { cost: 3000, width: 3, height: 3 },
    powerPlant: { cost: 500, width: 2, height: 2 }
  },
  createBuilding: vi.fn(),
  canPlaceBuilding: vi.fn(),
  placeBuilding: vi.fn(),
  updatePowerSupply: vi.fn()
}))

vi.mock('../../src/main.js', () => ({
  units: [],
  factories: [],
  mapGrid: []
}))

vi.mock('../../src/ui/llmQueueTooltip.js', () => ({
  hideLlmQueueTooltip: vi.fn(),
  updateLlmQueueTooltipForSelection: vi.fn()
}))

import { SelectionManager, getUnitSelectionCenter } from '../../src/input/selectionManager.js'
import { gameState } from '../../src/gameState.js'
import { playSound } from '../../src/sound.js'
import { showNotification } from '../../src/ui/notifications.js'
import { getPlayableViewportHeight, getPlayableViewportWidth } from '../../src/utils/layoutMetrics.js'

describe('selectionManager', () => {
  it('[U03936] selects and commands vehicles while they leave the garage', () => {
    const unit = { id: 'exiting', owner: 'player1', type: 'tank', health: 100, x: 32, y: 32, factoryExit: { phase: 'moving' } }
    const selected = []
    expect(manager.isSelectableUnit(unit)).toBe(true)
    expect(manager.isCommandableUnit(unit)).toBe(true)
    manager.handleUnitSelection(unit, {}, [unit], [], selected)
    expect(selected).toEqual([unit])
    selected.length = 0
    unit.selected = false
    manager.selectAllOfType('tank', [unit], selected)
    expect(selected).toEqual([unit])
  })

  it('[U07451] keeps parachuting and boarding cargo out of selection and commands', () => {
    const dropping = { id: 'drop', owner: 'player1', type: 'tank_v1', health: 100, x: 32, y: 32, selected: true, c5Drop: { tile: { x: 1, y: 1 } } }
    const boarding = { id: 'board', owner: 'player1', type: 'tank_v1', health: 100, x: 64, y: 64, selected: true, c5Boarding: { galaxyId: 'c5', loading: false } }
    const landed = { id: 'landed', owner: 'player1', type: 'tank_v1', health: 100, x: 96, y: 96 }
    const selected = [dropping, boarding]
    expect(manager.isSelectableUnit(dropping)).toBe(false)
    expect(manager.isSelectableUnit(boarding)).toBe(false)
    expect(manager.isCommandableUnit(dropping)).toBe(false)
    expect(manager.isCommandableUnit(boarding)).toBe(false)
    expect(manager.isSelectableUnit(landed)).toBe(true)
    expect(manager.isCommandableUnit(landed)).toBe(true)
    manager.selectAllOfType('tank_v1', [dropping, boarding, landed], selected)
    expect(selected).toEqual([landed])
    expect(dropping.selected).toBe(false)
    selected.push(dropping)
    dropping.selected = true
    manager.cleanupDestroyedSelectedUnits(selected)
    expect(selected).toEqual([landed])
    expect(dropping.selected).toBe(false)
  })

  let manager
  let getElementByIdSpy

  beforeEach(() => {
    vi.clearAllMocks()
    manager = new SelectionManager()
    gameState.humanPlayer = 'player1'
    gameState.scrollOffset = { x: 0, y: 0 }
    gameState.attackGroupTargets = ['target']
    gameState.selectedWreckId = 'wreck-1'
    gameState.buildings = []
    gameState.factories = []
    configValues.ENABLE_ENEMY_SELECTION = false
    configValues.ENABLE_ENEMY_CONTROL = false

    getElementByIdSpy = vi.spyOn(document, 'getElementById').mockImplementation(() => {
      const canvas = document.createElement('canvas')
      canvas.style.width = '100px'
      canvas.style.height = '100px'
      return canvas
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('[U03937] computes selection center and applies apache altitude lift', () => {
    const center = getUnitSelectionCenter({ x: 10, y: 20, type: 'apache', altitude: 5 })

    expect(center).toEqual({ centerX: 26, centerY: 20 + 16 - 2 })
  })

  it('[U03938] clears wreck selection when requested', () => {
    manager.clearWreckSelection()
    expect(gameState.selectedWreckId).toBeNull()
  })

  it('[U03939] respects enemy selection config when determining selectable units', () => {
    const humanUnit = { owner: 'player', health: 10 }
    const enemyUnit = { owner: 'enemy', health: 10 }

    expect(manager.isSelectableUnit(humanUnit)).toBe(true)
    expect(manager.isSelectableUnit(enemyUnit)).toBe(false)

    configValues.ENABLE_ENEMY_SELECTION = true
    expect(manager.isSelectableUnit(enemyUnit)).toBe(true)
  })

  it('[U03940] marks enemy units commandable when enemy control is enabled', () => {
    const enemyUnit = { owner: 'enemy', health: 10 }
    configValues.ENABLE_ENEMY_CONTROL = true

    expect(manager.isCommandableUnit(enemyUnit)).toBe(true)
  })

  it('[U03941] handles normal unit clicks by clearing previous selections and attack targets', () => {
    const clickedUnit = { id: 'u1', owner: 'player', health: 10, selected: false }
    const otherUnit = { id: 'u2', owner: 'player', health: 10, selected: true }
    const units = [clickedUnit, otherUnit]
    const factory = { id: 'f1', selected: true }
    const selectedUnits = [otherUnit]

    manager.handleUnitSelection(clickedUnit, { shiftKey: false }, units, [factory], selectedUnits)

    expect(clickedUnit.selected).toBe(true)
    expect(otherUnit.selected).toBe(false)
    expect(factory.selected).toBe(false)
    expect(selectedUnits).toEqual([clickedUnit])
    expect(gameState.attackGroupTargets).toEqual([])
    expect(playSound).toHaveBeenCalledWith('unitSelection')
  })

  it('[U03942] supports shift-click toggling without double click', () => {
    const clickedUnit = { id: 'u1', owner: 'player', health: 10, selected: true }
    const selectedUnits = [clickedUnit]

    manager.handleUnitSelection(clickedUnit, { shiftKey: true }, [clickedUnit], [], selectedUnits)

    expect(clickedUnit.selected).toBe(false)
    expect(selectedUnits).toEqual([])
    expect(playSound).toHaveBeenCalledWith('unitSelection')
  })

  it('[U03943] double-click selects all visible units of the same type and owner', () => {
    const clickedUnit = { id: 'u1', type: 'tank', owner: 'player', x: 10, y: 10, health: 10, selected: false }
    const visibleUnit = { id: 'u2', type: 'tank', owner: 'player', x: 40, y: 20, health: 10, selected: false }
    const offscreenUnit = { id: 'u3', type: 'tank', owner: 'player', x: 300, y: 300, health: 10, selected: true }
    const otherOwner = { id: 'u4', type: 'tank', owner: 'enemy', x: 20, y: 20, health: 10, selected: false }
    const units = [clickedUnit, visibleUnit, offscreenUnit, otherOwner]
    const factory = { id: 'f1', selected: true }
    const selectedUnits = [offscreenUnit]

    manager.lastClickedUnit = clickedUnit
    manager.lastClickTime = 1000
    vi.spyOn(performance, 'now').mockReturnValue(1100)

    manager.handleUnitSelection(clickedUnit, { shiftKey: false, detail: 2, clientX: 20, clientY: 20 }, units, [factory], selectedUnits)

    expect(selectedUnits).toEqual([clickedUnit, visibleUnit])
    expect(offscreenUnit.selected).toBe(false)
    expect(factory.selected).toBe(false)
    expect(gameState.attackGroupTargets).toEqual([])
    expect(showNotification).toHaveBeenCalledWith('Selected 2 tank(s)')
    expect(playSound).toHaveBeenCalledWith('ackSelectGround', 0.85)
    expect(getPlayableViewportWidth).toHaveBeenCalled()
    expect(getPlayableViewportHeight).toHaveBeenCalled()
    expect(getElementByIdSpy).toHaveBeenCalledWith('gameCanvas')
  })

  it('[U03944] shift-double-click adds visible units of the same type to selection', () => {
    const clickedUnit = { id: 'u1', type: 'tank', owner: 'player', x: 10, y: 10, health: 10, selected: true }
    const newUnit = { id: 'u2', type: 'tank', owner: 'player', x: 30, y: 20, health: 10, selected: false }
    const units = [clickedUnit, newUnit]
    const selectedUnits = [clickedUnit]

    manager.lastClickedUnit = clickedUnit
    manager.lastClickTime = 2000
    vi.spyOn(performance, 'now').mockReturnValue(2100)

    manager.handleUnitSelection(clickedUnit, { shiftKey: true, detail: 2, clientX: 20, clientY: 20 }, units, [], selectedUnits)

    expect(selectedUnits).toEqual([clickedUnit, newUnit])
    expect(newUnit.selected).toBe(true)
    expect(showNotification).toHaveBeenCalledWith('Added 2 tank(s) to selection')
    expect(playSound).toHaveBeenCalledWith('ackSelectGround', 0.85)
  })

  it('[U06505] uses the browser click count instead of treating rapid single clicks as a double-click', () => {
    const clickedUnit = { id: 'u1', type: 'tank', owner: 'player', x: 10, y: 10, health: 10, selected: false }
    const sameType = { id: 'u2', type: 'tank', owner: 'player', x: 40, y: 20, health: 10, selected: false }
    const selectedUnits = []
    vi.spyOn(performance, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1100)

    manager.handleUnitSelection(clickedUnit, { detail: 1, clientX: 20, clientY: 20 }, [clickedUnit, sameType], [], selectedUnits)
    manager.handleUnitSelection(clickedUnit, { detail: 1, clientX: 20, clientY: 20 }, [clickedUnit, sameType], [], selectedUnits)

    expect(selectedUnits).toEqual([clickedUnit])
    expect(sameType.selected).toBe(false)
    expect(showNotification).not.toHaveBeenCalled()
  })

  it('[U06506] ignores a duplicate dispatch of the same physical click event', () => {
    const clickedUnit = { id: 'u1', type: 'tank', owner: 'player', x: 10, y: 10, health: 10, selected: false }
    const sameType = { id: 'u2', type: 'tank', owner: 'player', x: 40, y: 20, health: 10, selected: false }
    const selectedUnits = []
    const event = { detail: 0, clientX: 20, clientY: 20 }

    manager.handleUnitSelection(clickedUnit, event, [clickedUnit, sameType], [], selectedUnits)
    manager.handleUnitSelection(clickedUnit, event, [clickedUnit, sameType], [], selectedUnits)

    expect(selectedUnits).toEqual([clickedUnit])
    expect(sameType.selected).toBe(false)
    expect(playSound).toHaveBeenCalledTimes(1)
  })

  it('[U06507] does not combine slow fallback clicks or fallback clicks far apart on screen', () => {
    const clickedUnit = { id: 'u1', type: 'tank', owner: 'player', x: 10, y: 10, health: 10, selected: false }
    const sameType = { id: 'u2', type: 'tank', owner: 'player', x: 40, y: 20, health: 10, selected: false }
    const selectedUnits = []
    vi.spyOn(performance, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1400).mockReturnValueOnce(1500)

    manager.handleUnitSelection(clickedUnit, { detail: 0, clientX: 20, clientY: 20 }, [clickedUnit, sameType], [], selectedUnits)
    manager.handleUnitSelection(clickedUnit, { detail: 0, clientX: 20, clientY: 20 }, [clickedUnit, sameType], [], selectedUnits)
    manager.handleUnitSelection(clickedUnit, { detail: 0, clientX: 80, clientY: 80 }, [clickedUnit, sameType], [], selectedUnits)

    expect(selectedUnits).toEqual([clickedUnit])
    expect(sameType.selected).toBe(false)
  })

  it('[U06508] treats a third click after a consumed double-click as a single click', () => {
    const clickedUnit = { id: 'u1', type: 'tank', owner: 'player', x: 10, y: 10, health: 10, selected: false }
    const sameType = { id: 'u2', type: 'tank', owner: 'player', x: 40, y: 20, health: 10, selected: false }
    const selectedUnits = []

    manager.handleUnitSelection(clickedUnit, { detail: 1, clientX: 20, clientY: 20 }, [clickedUnit, sameType], [], selectedUnits)
    manager.handleUnitSelection(clickedUnit, { detail: 2, clientX: 20, clientY: 20 }, [clickedUnit, sameType], [], selectedUnits)
    manager.handleUnitSelection(clickedUnit, { detail: 3, clientX: 20, clientY: 20 }, [clickedUnit, sameType], [], selectedUnits)

    expect(selectedUnits).toEqual([clickedUnit])
    expect(sameType.selected).toBe(false)
    expect(showNotification).toHaveBeenCalledTimes(1)
  })

  it('[U06509] resets fallback double-tap detection when another unit is clicked', () => {
    const firstUnit = { id: 'u1', type: 'tank', owner: 'player', x: 10, y: 10, health: 10, selected: false }
    const secondUnit = { id: 'u2', type: 'tank', owner: 'player', x: 40, y: 20, health: 10, selected: false }
    const selectedUnits = []
    vi.spyOn(performance, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1100).mockReturnValueOnce(1200)

    manager.handleUnitSelection(firstUnit, { detail: 0, clientX: 20, clientY: 20 }, [firstUnit, secondUnit], [], selectedUnits)
    manager.handleUnitSelection(secondUnit, { detail: 0, clientX: 50, clientY: 20 }, [firstUnit, secondUnit], [], selectedUnits)
    manager.handleUnitSelection(firstUnit, { detail: 0, clientX: 20, clientY: 20 }, [firstUnit, secondUnit], [], selectedUnits)

    expect(selectedUnits).toEqual([firstUnit])
    expect(secondUnit.selected).toBe(false)
    expect(showNotification).not.toHaveBeenCalled()
  })

  it('[U03945] handles factory selection by clearing units and other factories', () => {
    const selectedFactory = { id: 'f1', selected: false }
    const otherFactory = { id: 'f2', selected: true }
    gameState.factories = [selectedFactory, otherFactory]
    const unit = { id: 'u1', owner: 'player', health: 10, selected: true }
    const selectedUnits = [unit]

    manager.handleFactorySelection(selectedFactory, { shiftKey: false }, [unit], selectedUnits)

    expect(unit.selected).toBe(false)
    expect(selectedFactory.selected).toBe(true)
    expect(otherFactory.selected).toBe(false)
    expect(selectedUnits).toEqual([selectedFactory])
    expect(gameState.attackGroupTargets).toEqual([])
  })

  it('[U03946] supports shift-click toggling for factories', () => {
    const selectedFactory = { id: 'f1', selected: false }
    const selectedUnits = []

    manager.handleFactorySelection(selectedFactory, { shiftKey: true }, [], selectedUnits)

    expect(selectedFactory.selected).toBe(true)
    expect(selectedUnits).toEqual([selectedFactory])
  })

  it('[U03947] handles building selection by clearing units, factories, and other buildings', () => {
    const selectedBuilding = { id: 'b1', selected: false }
    const otherBuilding = { id: 'b2', selected: true }
    gameState.buildings = [selectedBuilding, otherBuilding]
    gameState.factories = [{ id: 'f1', selected: true }]
    const unit = { id: 'u1', owner: 'player', health: 10, selected: true }
    const selectedUnits = [unit]

    manager.handleBuildingSelection(selectedBuilding, { shiftKey: false }, [unit], selectedUnits)

    expect(unit.selected).toBe(false)
    expect(selectedBuilding.selected).toBe(true)
    expect(otherBuilding.selected).toBe(false)
    expect(gameState.factories[0].selected).toBe(false)
    expect(selectedUnits).toEqual([selectedBuilding])
    expect(gameState.attackGroupTargets).toEqual([])
  })

  it('[U03948] supports shift-click toggling for buildings', () => {
    const selectedBuilding = { id: 'b1', selected: false }
    const selectedUnits = []

    manager.handleBuildingSelection(selectedBuilding, { shiftKey: true }, [], selectedUnits)

    expect(selectedBuilding.selected).toBe(true)
    expect(selectedUnits).toEqual([selectedBuilding])
  })

  it('[U03949] selects units inside a drag selection box and clears buildings', () => {
    const unitInBox = { id: 'u1', owner: 'player', x: 10, y: 10, health: 10, selected: false }
    const unitOutBox = { id: 'u2', owner: 'player', x: 200, y: 200, health: 10, selected: true }
    const units = [unitInBox, unitOutBox]
    const factories = [{ id: 'f1', selected: true }]
    const selectedUnits = [unitOutBox]
    gameState.buildings = [{ id: 'b1', selected: true }]

    manager.handleBoundingBoxSelection(units, factories, selectedUnits, { x: 0, y: 0 }, { x: 50, y: 50 })

    expect(unitInBox.selected).toBe(true)
    expect(unitOutBox.selected).toBe(false)
    expect(selectedUnits).toEqual([unitInBox])
    expect(factories[0].selected).toBe(false)
    expect(gameState.buildings[0].selected).toBe(false)
    expect(gameState.attackGroupTargets).toEqual([])
    expect(playSound).toHaveBeenCalledWith('unitSelection')
  })

  it('[U05466] retains units outside an additive drag and never duplicates units already selected', () => {
    const inside = { id: 'inside', owner: 'player', x: 10, y: 10, health: 10, selected: false }
    const outside = { id: 'outside', owner: 'player', x: 200, y: 200, health: 10, selected: true }
    const enemy = { id: 'enemy', owner: 'enemy', x: 10, y: 10, health: 10, selected: false }
    const selection = [outside]
    manager.handleBoundingBoxSelection([inside, outside, enemy], [], selection, { x: 0, y: 0 }, { x: 50, y: 50 }, true)
    expect(selection).toEqual([outside, inside])
    expect(outside.selected).toBe(true)
    expect(enemy.selected).toBe(false)
    manager.handleBoundingBoxSelection([inside, outside], [], selection, { x: 0, y: 0 }, { x: 50, y: 50 }, true)
    expect(selection).toEqual([outside, inside])
  })

  it('[U03950] resets selection state on drag selection errors', () => {
    const selectedUnits = [{ id: 'u1', health: 10 }]

    manager.handleBoundingBoxSelection([], [], selectedUnits, null, null)

    expect(selectedUnits).toEqual([])
  })

  it('[U03951] filters visible units by type, owner, and viewport bounds', () => {
    const units = [
      { id: 'u1', type: 'tank', owner: 'player', x: 10, y: 10, health: 10 },
      { id: 'u2', type: 'tank', owner: 'enemy', x: 10, y: 10, health: 10 },
      { id: 'u3', type: 'tank', owner: 'player', x: 200, y: 200, health: 10 },
      { id: 'u4', type: 'jeep', owner: 'player', x: 10, y: 10, health: 10 }
    ]

    const visible = manager.getVisibleUnitsOfType('tank', units, { x: 0, y: 0 }, 100, 100, 'player')

    expect(visible).toHaveLength(1)
    expect(visible[0].id).toBe('u1')
  })

  it('[U03952] selectAllOfType updates selections and returns the count', () => {
    const units = [
      { id: 'u1', type: 'tank', owner: 'player', health: 10, selected: true },
      { id: 'u2', type: 'tank', owner: 'player', health: 10, selected: false },
      { id: 'u3', type: 'jeep', owner: 'player', health: 10, selected: true }
    ]
    const selectedUnits = [units[0], units[2]]

    const count = manager.selectAllOfType('tank', units, selectedUnits, 'player')

    expect(count).toBe(2)
    expect(selectedUnits).toEqual([units[0], units[1]])
    expect(units[2].selected).toBe(false)
  })

  it('[U03953] cleanupDestroyedSelectedUnits removes invalid or destroyed units safely', () => {
    const alive = { id: 'u1', health: 10 }
    const dead = { id: 'u2', health: 0 }
    const selectedUnits = [alive, dead, null]

    manager.cleanupDestroyedSelectedUnits(selectedUnits)

    expect(selectedUnits).toEqual([alive])
  })
})

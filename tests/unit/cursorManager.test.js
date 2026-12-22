/**
 * Unit tests for cursorManager.js
 *
 * Focus on cursor styling, terrain checks, and range cursor UI updates.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// Mock main.js to prevent import chain reaching benchmarkScenario.js
vi.mock('../../src/main.js', () => ({
  factories: [],
  units: [],
  bullets: [],
  mapGrid: [],
  getCurrentGame: vi.fn()
}))

// Mock inputHandler.js to prevent circular import with cursorManager.js
vi.mock('../../src/inputHandler.js', () => ({
  selectedUnits: [],
  getSelectedUnits: vi.fn().mockReturnValue([]),
  setSelectedUnits: vi.fn()
}))

vi.mock('../../src/game/unitWreckManager.js', () => ({
  findWreckAtTile: vi.fn()
}))

import { CursorManager } from '../../src/input/cursorManager.js'
import { GAME_DEFAULT_CURSOR } from '../../src/input/cursorStyles.js'
import { TILE_SIZE, CURSOR_METERS_PER_TILE, UNIT_COSTS } from '../../src/config.js'
import { gameState } from '../../src/gameState.js'
import { findWreckAtTile } from '../../src/game/unitWreckManager.js'
import { createTestMapGrid, resetGameState } from '../testUtils.js'

const createCanvas = (rect = { left: 0, top: 0, right: 200, bottom: 200 }) => {
  const canvas = document.createElement('canvas')
  canvas.id = 'gameCanvas'
  canvas.getBoundingClientRect = () => rect
  document.body.appendChild(canvas)
  return canvas
}

const createMouseEvent = (x, y) => ({ clientX: x, clientY: y })

const setTileAt = (mapGrid, x, y, tileOverrides) => {
  if (!mapGrid[y] || !mapGrid[y][x]) {
    throw new Error('Tile out of bounds for test map grid')
  }
  mapGrid[y][x] = { ...mapGrid[y][x], ...tileOverrides }
}

describe('CursorManager', () => {
  beforeEach(() => {
    resetGameState()
    gameState.humanPlayer = 'player1'
    gameState.scrollOffset = { x: 0, y: 0 }
    gameState.isRightDragging = false
    gameState.repairMode = false
    gameState.sellMode = false
  })

  afterEach(() => {
    const canvas = document.getElementById('gameCanvas')
    if (canvas) {
      canvas.remove()
    }
    document.querySelectorAll('.range-cursor-info').forEach((node) => node.remove())
    vi.restoreAllMocks()
  })

  it('[U01107] reuses existing range cursor elements when present', () => {
    const existing = document.createElement('div')
    existing.className = 'range-cursor-info'
    const text = document.createElement('div')
    text.className = 'range-cursor-info__text'
    existing.appendChild(text)
    document.body.appendChild(existing)

    const manager = new CursorManager()

    expect(manager.rangeCursorElements.container).toBe(existing)
    expect(manager.rangeCursorElements.rangeText).toBe(text)
  })

  it('[U01108] formats range values with a single decimal when needed', () => {
    const manager = new CursorManager()

    expect(manager.formatRangeValue(2)).toBe('2')
    expect(manager.formatRangeValue(2.04)).toBe('2')
    expect(manager.formatRangeValue(2.05)).toBe('2.1')
  })

  it('[U01109] updates range cursor display position and text when visible', () => {
    const manager = new CursorManager()
    manager.setRangeCursorInfo({
      distance: TILE_SIZE * 2,
      maxRange: TILE_SIZE * 4
    })

    manager.updateRangeCursorDisplay({ x: 12, y: 34 }, true)

    const { container, rangeText } = manager.rangeCursorElements
    const expectedDistance = Math.round((2 * CURSOR_METERS_PER_TILE))
    const expectedMax = Math.round((4 * CURSOR_METERS_PER_TILE))

    expect(rangeText.textContent).toBe(`${expectedDistance}m/${expectedMax}m`)
    expect(container.style.left).toBe('12px')
    expect(container.style.top).toBe('34px')
    expect(container.classList.contains('visible')).toBe(true)
  })


  it('[U01110] renders custom range cursor text when provided', () => {
    const manager = new CursorManager()
    manager.setRangeCursorInfo({ displayText: '123m' })

    manager.updateRangeCursorDisplay({ x: 10, y: 20 }, true)

    const { rangeText } = manager.rangeCursorElements
    expect(rangeText.textContent).toBe('123m')
  })

  it('[U01111] hides range cursor display when not showing', () => {
    const manager = new CursorManager()
    manager.setRangeCursorInfo({
      distance: TILE_SIZE * 2,
      maxRange: TILE_SIZE * 4
    })

    manager.updateRangeCursorDisplay({ x: 12, y: 34 }, true)
    manager.updateRangeCursorDisplay({ x: 12, y: 34 }, false)

    const { container } = manager.rangeCursorElements
    expect(container.classList.contains('visible')).toBe(false)
  })

  it('[U01112] applies cursor styles and filters allowed cursor classes', () => {
    const canvas = createCanvas()
    const manager = new CursorManager()

    manager.applyCursor(canvas, 'crosshair', ['move-mode', 'unknown-mode'])

    expect(canvas.style.cursor).toBe('crosshair')
    expect(canvas.classList.contains('move-mode')).toBe(true)
    expect(canvas.classList.contains('unknown-mode')).toBe(false)
  })

  it('[U01113] removes obsolete cursor classes when applying new styles', () => {
    const canvas = createCanvas()
    canvas.classList.add('move-mode')
    const manager = new CursorManager()

    manager.applyCursor(canvas, 'default', [])

    expect(canvas.classList.contains('move-mode')).toBe(false)
  })

  it('[U01114] detects blocked terrain based on map bounds and occupancy', () => {
    const manager = new CursorManager()
    const mapGrid = createTestMapGrid(2, 2)

    expect(manager.isBlockedTerrain(0, 0, null)).toBe(false)
    expect(manager.isBlockedTerrain(5, 5, mapGrid)).toBe(true)

    setTileAt(mapGrid, 0, 0, { type: 'water' })
    expect(manager.isBlockedTerrain(0, 0, mapGrid)).toBe(true)

    setTileAt(mapGrid, 0, 0, { type: 'grass' })
    gameState.occupancyMap = [
      [0, 1],
      [0, 0]
    ]
    // occupancyMap returns a truthy value (1) for occupied tiles
    expect(manager.isBlockedTerrain(1, 0, mapGrid)).toBeTruthy()
  })

  it('[U01115] defaults to the game cursor when outside the canvas', () => {
    const manager = new CursorManager()
    const canvas = createCanvas({ left: 0, top: 0, right: 100, bottom: 100 })
    const mapGrid = createTestMapGrid(2, 2)

    manager.updateCustomCursor(createMouseEvent(150, 150), mapGrid, [], [], [])

    expect(canvas.style.cursor).toBe(GAME_DEFAULT_CURSOR)
  })

  it('[U01116] uses repair cursor when hovering a repairable factory in repair mode', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(5, 5)
    const factories = [{
      id: 'player1',
      x: 1,
      y: 1,
      width: 2,
      height: 2,
      health: 50,
      maxHealth: 100
    }]

    gameState.repairMode = true

    const event = createMouseEvent(TILE_SIZE + 1, TILE_SIZE + 1)
    manager.updateCustomCursor(event, mapGrid, factories, [], [])

    expect(canvas.classList.contains('repair-mode')).toBe(true)
  })

  it('[U01117] uses repair-blocked cursor when hovering a fully repaired factory', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(5, 5)
    const factories = [{
      id: 'player1',
      x: 1,
      y: 1,
      width: 2,
      height: 2,
      health: 100,
      maxHealth: 100
    }]

    gameState.repairMode = true

    const event = createMouseEvent(TILE_SIZE + 1, TILE_SIZE + 1)
    manager.updateCustomCursor(event, mapGrid, factories, [], [])

    expect(canvas.classList.contains('repair-blocked-mode')).toBe(true)
  })

  it('[U01118] uses sell cursor when hovering a sellable building in sell mode', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(5, 5)

    gameState.sellMode = true
    gameState.buildings = [{
      type: 'powerPlant',
      owner: 'player1',
      x: 1,
      y: 1,
      width: 2,
      height: 2,
      isBeingSold: false
    }]

    const event = createMouseEvent(TILE_SIZE + 1, TILE_SIZE + 1)
    manager.updateCustomCursor(event, mapGrid, [], [], [])

    expect(canvas.classList.contains('sell-mode')).toBe(true)
  })

  it('[U07353] shows the workshop resale price above the green cursor only at full health', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(8, 8)
    const unit = { type: 'rocketTank', owner: 'player1', x: TILE_SIZE * 3, y: TILE_SIZE * 2, health: 99, maxHealth: 100 }
    gameState.buildings = [{ type: 'vehicleWorkshop', owner: 'player1', x: 0, y: 1, width: 2, height: 2, health: 100 }]
    gameState.sellMode = true
    const event = createMouseEvent(unit.x + TILE_SIZE / 2, unit.y + TILE_SIZE / 2)

    manager.updateCustomCursor(event, mapGrid, [], [unit], [unit])
    expect(canvas.classList.contains('sell-blocked-mode')).toBe(true)
    expect(manager.rangeCursorElements.container.classList.contains('visible')).toBe(false)

    unit.health = unit.maxHealth
    manager.updateCustomCursor(event, mapGrid, [], [unit], [unit])
    expect(canvas.classList.contains('sell-mode')).toBe(true)
    expect(manager.rangeCursorElements.container.classList.contains('range-cursor-info--above')).toBe(true)
    expect(manager.rangeCursorElements.container.classList.contains('visible')).toBe(true)
    expect(manager.rangeCursorElements.rangeText.textContent).toBe(`$${Math.floor(UNIT_COSTS.rocketTank * 0.66).toLocaleString()}`)
  })

  it('[U01119] uses move-blocked cursor for blocked terrain with selected units', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(5, 5)
    setTileAt(mapGrid, 2, 2, { type: 'rock' })

    const selectedUnits = [{ owner: 'player1', type: 'tank' }]
    const event = createMouseEvent(TILE_SIZE * 2 + 1, TILE_SIZE * 2 + 1)

    manager.updateCustomCursor(event, mapGrid, [], selectedUnits, [])

    expect(canvas.classList.contains('move-blocked-mode')).toBe(true)
  })

  it('[U01120] shows blocked cursor and tooltip for harvesters hovering over ore above their XP level', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(5, 5)
    setTileAt(mapGrid, 2, 2, { ore: true, oreDensity: 4 })

    const selectedUnits = [{ owner: 'player1', type: 'harvester', level: 0, x: 0, y: 0, health: 100 }]
    const event = createMouseEvent((2 * TILE_SIZE) + 1, (2 * TILE_SIZE) + 1)

    manager.updateCustomCursor(event, mapGrid, [], selectedUnits, [])

    expect(canvas.classList.contains('move-blocked-mode')).toBe(true)
    expect(manager.rangeCursorElements.rangeText.textContent).toBe('Needs XP level 2')
    expect(manager.rangeCursorElements.container.classList.contains('visible')).toBe(true)
  })

  it('[U01121] uses move cursor (not blocked) for supply-only selection on friendly airstrip tile', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(8, 8)

    gameState.humanPlayer = 'player1'
    gameState.buildings = [{
      type: 'airstrip',
      owner: 'player1',
      health: 100,
      x: 2,
      y: 2,
      width: 3,
      height: 2
    }]

    setTileAt(mapGrid, 2, 2, {
      type: 'land',
      building: { type: 'airstrip', owner: 'player1' }
    })

    const selectedUnits = [{ owner: 'player1', type: 'tankerTruck' }]
    const event = createMouseEvent(TILE_SIZE * 2 + 1, TILE_SIZE * 2 + 1)

    manager.updateCustomCursor(event, mapGrid, [], selectedUnits, [])

    expect(canvas.classList.contains('move-blocked-mode')).toBe(false)
    expect(canvas.classList.contains('move-mode')).toBe(true)
  })


  it('[U01122] shows move cursor air distance text below cursor', () => {
    const manager = new CursorManager()
    createCanvas()
    const mapGrid = createTestMapGrid(8, 8)
    const selectedUnits = [{ owner: 'player1', type: 'tank', x: TILE_SIZE, y: TILE_SIZE, health: 100 }]

    const event = createMouseEvent(TILE_SIZE * 3, TILE_SIZE * 3)
    manager.updateCustomCursor(event, mapGrid, [], selectedUnits, [])

    const { container, rangeText } = manager.rangeCursorElements
    expect(container.classList.contains('visible')).toBe(true)
    expect(rangeText.textContent).toMatch(/^\d+m$/)
  })

  it('[U01123] uses out-of-range attack cursor in force-attack mode', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(5, 5)
    const selectedUnits = [{ owner: 'player1', type: 'tank' }]

    manager.updateForceAttackMode(true)
    manager.setIsOverEnemyOutOfRange(true)

    const event = createMouseEvent(TILE_SIZE + 1, TILE_SIZE + 1)
    manager.updateCustomCursor(event, mapGrid, [], selectedUnits, [])

    expect(canvas.classList.contains('attack-out-of-range-mode')).toBe(true)
  })

  it('[U07309] uses the default cursor when force attack is held over a built street', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(5, 5)
    const selectedUnits = [{ owner: 'player1', type: 'tank' }]
    setTileAt(mapGrid, 1, 1, { type: 'street', building: { type: 'street' }, buildOnlyOccupied: 1 })
    manager.updateForceAttackMode(true)

    manager.updateCustomCursor(createMouseEvent(TILE_SIZE + 1, TILE_SIZE + 1), mapGrid, [], selectedUnits)
    expect(canvas.style.cursor).toBe(GAME_DEFAULT_CURSOR)
    expect(canvas.classList.contains('attack-mode')).toBe(false)

    manager.updateCustomCursor(createMouseEvent(TILE_SIZE * 2 + 1, TILE_SIZE + 1), mapGrid, [], selectedUnits)
    expect(canvas.classList.contains('attack-mode')).toBe(true)
  })

  it('[U01124] shows guard cursor when guard mode is active', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(5, 5)
    const selectedUnits = [{ owner: 'player1', type: 'tank' }]

    manager.updateGuardMode(true)

    const event = createMouseEvent(TILE_SIZE + 1, TILE_SIZE + 1)
    manager.updateCustomCursor(event, mapGrid, [], selectedUnits, [])

    expect(canvas.classList.contains('guard-mode')).toBe(true)
  })

  it.each(['truck', 'factory'])('[U07123] shows move-into for mine layer and %s in both selection directions', sourceType => {
    const manager = new CursorManager()
    const canvas = createCanvas({ left: 0, top: 0, right: 400, bottom: 400 })
    const mapGrid = createTestMapGrid(12, 12)
    const layer = { id: 'layer', type: 'mineLayer', owner: 'player1', health: 100,
      x: 2 * TILE_SIZE, y: 2 * TILE_SIZE, tileX: 2, tileY: 2, remainingMines: 0, mineCapacity: 20 }
    const source = sourceType === 'truck'
      ? { id: 'truck', type: 'ammunitionTruck', owner: 'player1', health: 100,
        x: 5 * TILE_SIZE, y: 5 * TILE_SIZE, tileX: 5, tileY: 5, ammoCargo: 100 }
      : { id: 'factory', type: 'ammunitionFactory', owner: 'player1', health: 100,
        x: 5, y: 5, width: 2, height: 2, isBuilding: true }
    const units = sourceType === 'truck' ? [layer, source] : [layer]
    gameState.buildings = sourceType === 'factory' ? [source] : []
    manager.updateCustomCursor(createMouseEvent(5 * TILE_SIZE + 16, 5 * TILE_SIZE + 16), mapGrid, [], [layer], units)
    expect(canvas.classList.contains('move-into-mode')).toBe(true)
    manager.updateCustomCursor(createMouseEvent(layer.x + 16, layer.y + 16), mapGrid, [], [source], units)
    expect(canvas.classList.contains('move-into-mode')).toBe(true)
    layer.remainingMines = layer.mineCapacity
    manager.updateCustomCursor(createMouseEvent(layer.x + 16, layer.y + 16), mapGrid, [], [source], units)
    expect(canvas.classList.contains('move-into-mode')).toBe(false)
  })

  it('[U07975] shows attack only for a strike drone over an eligible visible enemy', () => {
    const manager = new CursorManager()
    const canvas = createCanvas({ left: 0, top: 0, right: 400, bottom: 400 })
    const mapGrid = createTestMapGrid(12, 12)
    const drone = { id: 'drone', type: 'strikeQuadcopter', owner: 'player1', flightState: 'airborne', health: 10 }
    const target = { id: 'enemy', owner: 'player2', health: 100, x: 160, y: 160, tileX: 5, tileY: 5 }
    const hover = () => manager.updateCustomCursor(createMouseEvent(176, 176), mapGrid, [], [drone], [target])
    hover()
    expect(canvas.classList.contains('attack-mode')).toBe(true)
    drone.type = 'scoutQuadcopter'
    hover()
    expect(canvas.classList.contains('move-mode')).toBe(true)
    drone.type = 'strikeQuadcopter'
    target.owner = 'player1'
    hover()
    expect(canvas.classList.contains('attack-mode')).toBe(false)
  })

  it('[U07976] shows move-into only for an available supply action on a friendly unit', () => {
    const manager = new CursorManager()
    const canvas = createCanvas({ left: 0, top: 0, right: 400, bottom: 400 })
    const mapGrid = createTestMapGrid(12, 12)
    const drone = { id: 'supply', type: 'supplyQuadcopter', owner: 'player1', flightState: 'airborne',
      health: 10, supplyFuel: 30, supplyAmmo: 0 }
    const target = { id: 'ally', owner: 'player1', health: 100, x: 160, y: 160, tileX: 5, tileY: 5, gas: 50, maxGas: 100 }
    const hover = () => manager.updateCustomCursor(createMouseEvent(176, 176), mapGrid, [], [drone], [target])
    hover()
    expect(canvas.classList.contains('move-into-mode')).toBe(true)
    target.gas = 100
    hover()
    expect(canvas.classList.contains('move-mode')).toBe(true)
    target.gas = 50
    drone.flightState = 'grounded'
    hover()
    expect(canvas.classList.contains('move-blocked-mode')).toBe(true)
  })

  it('[U01125] uses move-into cursor when hovering a recoverable wreck', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(5, 5)
    const selectedUnits = [{ owner: 'player1', type: 'recoveryTank' }]

    vi.mocked(findWreckAtTile).mockReturnValue({
      assignedTankId: null,
      isBeingRestored: false,
      towedBy: null,
      isBeingRecycled: false
    })

    const event = createMouseEvent(TILE_SIZE + 1, TILE_SIZE + 1)
    manager.updateCustomCursor(event, mapGrid, [], selectedUnits, [])

    expect(canvas.classList.contains('move-into-mode')).toBe(true)
  })

  it('[U01126] uses move-into cursor for ground vehicle and transport boarding in both selection directions', () => {
    const manager = new CursorManager()
    const canvas = createCanvas({ left: 0, top: 0, right: 400, bottom: 400 })
    const mapGrid = createTestMapGrid(12, 12)
    const ferry = {
      id: 'ferry', owner: 'player1', type: 'vehicleFerry', isNaval: true,
      x: 5 * TILE_SIZE, y: 5 * TILE_SIZE, health: 500,
      transportCapacity: 10, embarkedUnitIds: [], pendingLoadUnitIds: []
    }
    const tank = { id: 'tank', owner: 'player1', type: 'tank_v1', x: 2 * TILE_SIZE, y: 2 * TILE_SIZE, health: 100 }

    manager.updateCustomCursor(createMouseEvent(ferry.x + TILE_SIZE / 2, ferry.y + TILE_SIZE / 2), mapGrid, [], [tank], [tank, ferry])
    expect(canvas.classList.contains('move-into-mode')).toBe(true)

    manager.updateCustomCursor(createMouseEvent(tank.x + TILE_SIZE / 2, tank.y + TILE_SIZE / 2), mapGrid, [], [ferry], [tank, ferry])
    expect(canvas.classList.contains('move-into-mode')).toBe(true)
  })

  it('[U01127] shows the move cursor for a selected hovercraft over passable land and water', () => {
    const manager = new CursorManager()
    const canvas = createCanvas({ left: 0, top: 0, right: 400, bottom: 400 })
    const mapGrid = createTestMapGrid(12, 12)
    setTileAt(mapGrid, 9, 4, { type: 'water' })
    const hovercraft = {
      id: 'hovercraft', owner: 'player1', type: 'hovercraft', isNaval: true,
      x: TILE_SIZE, y: TILE_SIZE, health: 500
    }

    manager.updateCustomCursor(createMouseEvent(8 * TILE_SIZE + 1, 3 * TILE_SIZE + 1), mapGrid, [], [hovercraft], [hovercraft])
    expect(canvas.classList.contains('move-mode')).toBe(true)

    manager.updateCustomCursor(createMouseEvent(9 * TILE_SIZE + 1, 4 * TILE_SIZE + 1), mapGrid, [], [hovercraft], [hovercraft])
    expect(canvas.classList.contains('move-mode')).toBe(true)
  })

  it('[U01128] uses carrier move-into cursor for F22, F35, and Apache while weighted deck space remains', () => {
    const manager = new CursorManager()
    const canvas = createCanvas({ left: 0, top: 0, right: 500, bottom: 500 })
    const mapGrid = createTestMapGrid(16, 16)
    const carrier = {
      id: 'carrier', owner: 'player1', type: 'aircraftCarrier', isNaval: true,
      x: 7 * TILE_SIZE, y: 7 * TILE_SIZE, health: 1000, deckSlotCapacity: 4
    }
    const aircraft = [
      { id: 'f22', owner: 'player1', type: 'f22Raptor', isAirUnit: true, x: 0, y: 0, health: 100 },
      { id: 'f35', owner: 'player1', type: 'f35', isAirUnit: true, x: 0, y: TILE_SIZE, health: 100 },
      { id: 'apache', owner: 'player1', type: 'apache', isAirUnit: true, x: 0, y: TILE_SIZE * 2, health: 100 }
    ]

    for (const selectedAircraft of aircraft) {
      manager.updateCustomCursor(
        createMouseEvent(carrier.x + TILE_SIZE / 2, carrier.y + TILE_SIZE / 2),
        mapGrid,
        [],
        [selectedAircraft],
        [carrier, ...aircraft]
      )
      expect(canvas.classList.contains('move-into-mode')).toBe(true)
    }
  })


  it('[U01129] uses move-blocked cursor for F22 in landing sequence on the hovered airstrip', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(12, 12)

    gameState.buildings = [{
      id: 'airstrip-1',
      type: 'airstrip',
      owner: 'player1',
      health: 100,
      x: 3,
      y: 3,
      width: 4,
      height: 4
    }]

    const selectedUnits = [{
      id: 'f22-landing',
      owner: 'player1',
      type: 'f22Raptor',
      health: 100,
      maxHealth: 100,
      flightState: 'airborne',
      f22State: 'approach_runway',
      airstripId: 'airstrip-1',
      helipadTargetId: 'airstrip-1'
    }]

    const event = createMouseEvent(TILE_SIZE * 4 + 1, TILE_SIZE * 4 + 1)
    manager.updateCustomCursor(event, mapGrid, [], selectedUnits, [])

    expect(canvas.classList.contains('move-blocked-mode')).toBe(true)
  })

  it('[U01130] uses move-blocked cursor for F22 parked on the hovered airstrip', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(12, 12)

    gameState.buildings = [{
      id: 'airstrip-1',
      type: 'airstrip',
      owner: 'player1',
      health: 100,
      x: 3,
      y: 3,
      width: 4,
      height: 4
    }]

    const selectedUnits = [{
      id: 'f22-1',
      owner: 'player1',
      type: 'f22Raptor',
      health: 100,
      maxHealth: 100,
      flightState: 'grounded',
      f22State: 'parked',
      landedHelipadId: 'airstrip-1'
    }]

    const event = createMouseEvent(TILE_SIZE * 4 + 1, TILE_SIZE * 4 + 1)
    manager.updateCustomCursor(event, mapGrid, [], selectedUnits, [])

    expect(canvas.classList.contains('move-blocked-mode')).toBe(true)
  })

  it('[U01131] keeps move-into cursor for F22 parked on another airstrip', () => {
    const manager = new CursorManager()
    const canvas = createCanvas()
    const mapGrid = createTestMapGrid(12, 12)

    gameState.buildings = [{
      id: 'airstrip-2',
      type: 'airstrip',
      owner: 'player1',
      health: 100,
      x: 3,
      y: 3,
      width: 4,
      height: 4
    }]

    const selectedUnits = [{
      id: 'f22-2',
      owner: 'player1',
      type: 'f22Raptor',
      health: 100,
      maxHealth: 100,
      flightState: 'grounded',
      f22State: 'parked',
      landedHelipadId: 'airstrip-1'
    }]

    const event = createMouseEvent(TILE_SIZE * 4 + 1, TILE_SIZE * 4 + 1)
    manager.updateCustomCursor(event, mapGrid, [], selectedUnits, [])

    expect(canvas.classList.contains('move-into-mode')).toBe(true)
  })

  it('[U01132] refreshes cursor with the last known mouse event', () => {
    const manager = new CursorManager()
    const mapGrid = createTestMapGrid(2, 2)
    createCanvas()
    const event = createMouseEvent(10, 10)

    manager.updateCustomCursor(event, mapGrid, [], [], [])

    const spy = vi.spyOn(manager, 'updateCustomCursor')
    manager.refreshCursor(mapGrid, [], [], [])

    expect(spy).toHaveBeenCalledWith(event, mapGrid, [], [], [])
  })

  it('[U01133] logs when guard mode toggles', () => {
    const manager = new CursorManager()
    const loggerSpy = vi.spyOn(window, 'logger')

    manager.updateGuardMode(true)

    expect(manager.isGuardMode).toBe(true)
    expect(loggerSpy).toHaveBeenCalledWith('[GMF] Guard mode ENABLED')
  })
})

it('[U09227] shows the service cursor only for an owned burning building and compatible fire engine', () => {
  resetGameState()
  gameState.humanPlayer = 'player1'
  gameState.scrollOffset = { x: 0, y: 0 }
  const manager = new CursorManager()
  const canvas = createCanvas({ left: 0, top: 0, right: 400, bottom: 400 })
  const grid = createTestMapGrid(12, 12)
  const building = { type: 'powerPlant', owner: 'player1', health: 100, x: 5, y: 5, width: 2, height: 2 }
  gameState.buildings = [building]
  setTileAt(grid, 5, 5, { building })
  setTileAt(grid, 6, 6, { building, fire: {} })
  const engine = { type: 'fireEngine', owner: 'player1', health: 100, water: 100, x: 0, y: 0 }
  const hover = () => manager.updateCustomCursor(createMouseEvent(176, 176), grid, [], [engine], [engine])
  hover()
  expect(canvas.classList.contains('move-into-mode')).toBe(true)
  engine.water = 0
  hover()
  expect(canvas.classList.contains('move-into-mode')).toBe(false)
  engine.water = 100
  building.owner = 'player2'
  hover()
  expect(canvas.classList.contains('move-into-mode')).toBe(false)
  building.owner = 'player1'
  delete grid[6][6].fire
  hover()
  expect(canvas.classList.contains('move-into-mode')).toBe(false)
  canvas.remove()
  document.querySelectorAll('.range-cursor-info').forEach(node => node.remove())
})

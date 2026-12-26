import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../setup.js'

// BUG-ordinary-overlap-live-centers regression: ordinary (noncombat) service
// vehicles that cross or pass each other must never close below the shared
// minimum separation just because the collision quadtree caches frame-start
// centres. Driven through the real movement/collision stack exactly like
// updateGame.js: quadtree rebuilt once per tick before movement, live
// collision index updated after each unit stepped.
vi.mock('../../src/main.js', () => ({ units: [], factories: [], bullets: [] }))
vi.mock('../../src/inputHandler.js', () => ({ selectedUnits: [], cleanupDestroyedSelectedUnits: vi.fn() }))
vi.mock('../../src/sound.js', () => ({
  playSound: vi.fn(),
  playPositionalSound: vi.fn(() => Promise.resolve(null)),
  audioContext: null,
  getMasterVolume: () => 0
}))

import { gameState } from '../../src/gameState.js'
import { createUnit } from '../../src/units.js'
import { updateUnitPosition } from '../../src/game/movementCore.js'
import { checkUnitCollision } from '../../src/game/movementCollision.js'
import { TILE_SIZE } from '../../src/config.js'
import { addMovableOccupancy } from '../../src/game/occupancyTags.js'
import { initSpatialQuadtree, rebuildSpatialQuadtree } from '../../src/game/spatialQuadtree.js'
import { MovementCollisionIndex } from '../../src/game/movementCollisionIndex.js'
import { MOVEMENT_CONFIG } from '../../src/game/movementConstants.js'

const MAP_TILES = 30
const MIN_SEPARATION = MOVEMENT_CONFIG.MIN_UNIT_DISTANCE * 0.95

function seedOccupancy(units) {
  for (const unit of units) {
    const tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
    const tileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
    gameState.occupancyMap[tileY][tileX] = addMovableOccupancy(gameState.occupancyMap[tileY][tileX], 1)
  }
}

// Steps `units` through the real movement stack and returns the smallest
// centre-to-centre distance observed between any pair.
function driveUntilSettled(units, maxTicks = 400) {
  const index = new MovementCollisionIndex()
  initSpatialQuadtree(MAP_TILES * TILE_SIZE, MAP_TILES * TILE_SIZE)
  const starts = units.map(unit => ({ x: unit.x, y: unit.y }))
  let minDistance = Infinity
  for (let tick = 0; tick < maxTicks; tick++) {
    gameState.simulationTime += 1000 / 60
    rebuildSpatialQuadtree(units)
    index.rebuild(units, MAP_TILES)
    for (const unit of units) {
      updateUnitPosition(unit, gameState.mapGrid, gameState.occupancyMap, gameState.simulationTime, units, gameState, [], index)
      index.update(unit)
    }
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        const distance = Math.hypot(
          (units[i].x + TILE_SIZE / 2) - (units[j].x + TILE_SIZE / 2),
          (units[i].y + TILE_SIZE / 2) - (units[j].y + TILE_SIZE / 2)
        )
        if (distance < minDistance) minDistance = distance
      }
    }
    if (units.every(unit => unit.path.length === 0)) break
  }
  units.forEach((unit, i) => { expect(Math.hypot(unit.x - starts[i].x, unit.y - starts[i].y)).toBeGreaterThan(TILE_SIZE) })
  expect(minDistance).toBeLessThan(TILE_SIZE * 3)
  return minDistance
}

function laneStreet(row) {
  for (let x = 0; x < MAP_TILES; x++) gameState.mapGrid[row][x].type = 'street'
}

function straightPath(from, to) {
  const path = []
  let { x, y } = from
  const stepX = Math.sign(to.x - x)
  const stepY = Math.sign(to.y - y)
  let guard = 0
  while ((x !== to.x || y !== to.y) && guard++ < 200) {
    if (x !== to.x) x += stepX
    else if (y !== to.y) y += stepY
    path.push({ x, y })
  }
  return path
}

describe('ordinary service overlap regression', () => {
  beforeEach(() => {
    gameState.mapGrid = Array.from({ length: MAP_TILES }, () =>
      Array.from({ length: MAP_TILES }, () => ({ type: 'grass', building: null })))
    gameState.occupancyMap = Array.from({ length: MAP_TILES }, () => Array(MAP_TILES).fill(0))
    gameState.mines = []
    gameState.explosions = []
    gameState.buildings = []
    gameState.unitWrecks = []
    gameState.humanPlayer = 'player1'
    gameState.simulationTime = 10000
  })

  it('[U13130] detects a neighbour at the live centre of a unit that already stepped this tick', () => {
    const grid = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ type: 'grass', building: null })))
    const occupancy = Array.from({ length: 10 }, () => Array(10).fill(0))
    const mover = {
      id: 'mover', type: 'ambulance', owner: 'player1', health: 100, maxHealth: 100, x: 140, y: 100,
      movement: { velocity: { x: -2, y: 0 }, targetVelocity: { x: -2, y: 0 }, currentSpeed: 2, isMoving: true }
    }
    const neighbour = {
      id: 'neighbour', type: 'tankerTruck', owner: 'player1', health: 100, maxHealth: 100, x: 100, y: 100,
      movement: { velocity: { x: 0, y: 0 }, targetVelocity: { x: 0, y: 0 }, currentSpeed: 0, isMoving: false }
    }
    const units = [mover, neighbour]
    initSpatialQuadtree(320, 320)
    // Cache the frame-start centres (mover centre 156, 40px away), then step the
    // mover 22px toward the neighbour as updateUnitPosition does before checking.
    rebuildSpatialQuadtree(units)
    mover.x = 118 // live centre 134 -> 18px from the neighbour centre (116), below the 24px minimum
    const index = new MovementCollisionIndex()
    index.rebuild(units, 10)
    const result = checkUnitCollision(mover, grid, occupancy, units, [], index)
    expect(result.collided).toBe(true)
    expect(result.type).toBe('unit')
    expect(result.other).toBe(neighbour)
  })

  it('[U13134] detects a service neighbor that moved into range after the frame-start cache', () => {
    const mover = createUnit({ owner: 'player1' }, 'ambulance', 4, 4, { id: 'mover-late' })
    const neighbor = createUnit({ owner: 'player1' }, 'fireEngine', 7, 4, { id: 'neighbor-late' })
    const units = [mover, neighbor]
    mover.movement.velocity.x = 2
    initSpatialQuadtree(MAP_TILES * TILE_SIZE, MAP_TILES * TILE_SIZE)
    rebuildSpatialQuadtree(units)
    const index = new MovementCollisionIndex()
    index.rebuild(units, MAP_TILES)
    neighbor.x = mover.x + 18
    index.update(neighbor)
    const result = checkUnitCollision(mover, gameState.mapGrid, gameState.occupancyMap, units, [], index)
    expect(result.collided).toBe(true)
    expect(result.other).toBe(neighbor)
  })

  it('[U13131] keeps two fast ambulances passing head-on on a street above minimum separation', () => {
    laneStreet(15)
    const first = createUnit({ owner: 'player1' }, 'ambulance', 3, 15, { id: 'overlap-a' })
    const second = createUnit({ owner: 'player1' }, 'ambulance', 26, 15, { id: 'overlap-b' })
    first.path = straightPath({ x: 3, y: 15 }, { x: 25, y: 15 })
    first.moveTarget = { x: 25, y: 15 }
    second.path = straightPath({ x: 26, y: 15 }, { x: 4, y: 15 })
    second.moveTarget = { x: 4, y: 15 }
    const units = [first, second]
    seedOccupancy(units)
    const minDistance = driveUntilSettled(units)
    expect(minDistance).toBeGreaterThanOrEqual(MIN_SEPARATION)
  })

  it('[U13132] keeps a harvester and a tanker crossing perpendicularly above minimum separation', () => {
    const harvester = createUnit({ owner: 'player1' }, 'harvester', 4, 12, { id: 'overlap-hv' })
    const tanker = createUnit({ owner: 'player1' }, 'tankerTruck', 12, 20, { id: 'overlap-tt' })
    harvester.path = straightPath({ x: 4, y: 12 }, { x: 20, y: 12 })
    harvester.moveTarget = { x: 20, y: 12 }
    tanker.path = straightPath({ x: 12, y: 20 }, { x: 12, y: 4 })
    tanker.moveTarget = { x: 12, y: 4 }
    const units = [harvester, tanker]
    seedOccupancy(units)
    const minDistance = driveUntilSettled(units)
    expect(minDistance).toBeGreaterThanOrEqual(MIN_SEPARATION)
  })

  it('[U13133] keeps a fire engine and an ambulance converging on one lane above minimum separation', () => {
    laneStreet(15)
    const fireEngine = createUnit({ owner: 'player1' }, 'fireEngine', 4, 15, { id: 'overlap-fe' })
    const ambulance = createUnit({ owner: 'player1' }, 'ambulance', 25, 15, { id: 'overlap-am' })
    fireEngine.path = straightPath({ x: 4, y: 15 }, { x: 25, y: 15 })
    fireEngine.moveTarget = { x: 25, y: 15 }
    ambulance.path = straightPath({ x: 25, y: 15 }, { x: 4, y: 15 })
    ambulance.moveTarget = { x: 4, y: 15 }
    const units = [fireEngine, ambulance]
    seedOccupancy(units)
    const minDistance = driveUntilSettled(units)
    expect(minDistance).toBeGreaterThanOrEqual(MIN_SEPARATION)
  })
})

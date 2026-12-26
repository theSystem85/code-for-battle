import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../setup.js'

// BUG-3821a627 (TODO #1396) regression coverage for generic own-occupancy
// ownership of ordinary civilian/service movement. A unit's temporary footprint
// must stay exactly one movable count on its current center tile. Collision
// separation that displaces a unit which is NOT the one being updated used to
// strand that unit's mark on the tile it left; re-entering the tile then
// counted the unit twice on its own tile and the generic self-exclusion checks
// (lookahead self-tile handling, isPositionBlockedForCollision,
// movable-occupancy path re-planning) read the unit's own footprint as
// another blocker. Driven through the real movement/collision stack exactly
// like updateGame.js: quadtree rebuilt once per tick before movement, live
// collision index updated after each unit stepped. Deterministic fixtures:
// no combat, no RNG, no wall-clock pathfinding.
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
import { TILE_SIZE } from '../../src/config.js'
import { addMovableOccupancy, movableOccupancyCount } from '../../src/game/occupancyTags.js'
import { initSpatialQuadtree, rebuildSpatialQuadtree } from '../../src/game/spatialQuadtree.js'
import { MovementCollisionIndex } from '../../src/game/movementCollisionIndex.js'
import { pathCache } from '../../src/game/pathCache.js'

const MAP_TILES = 40

function emptyGrid() {
  return Array.from({ length: MAP_TILES }, () =>
    Array.from({ length: MAP_TILES }, () => ({ type: 'grass', building: null })))
}

function emptyOccupancy() {
  return Array.from({ length: MAP_TILES }, () => Array(MAP_TILES).fill(0))
}

function centerTile(unit) {
  return {
    x: Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE),
    y: Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  }
}

function seedOccupancy(units) {
  for (const unit of units) {
    const tile = centerTile(unit)
    gameState.occupancyMap[tile.y][tile.x] = addMovableOccupancy(gameState.occupancyMap[tile.y][tile.x], 1)
  }
}

// Ownership invariant: every tile's movable count must equal the number of
// units whose center currently sits on that tile. Catches both stranded ghost
// marks (count without a center) and missing marks (center without a count).
function findOccupancyViolations(units) {
  const centers = new Map()
  for (const unit of units) {
    const tile = centerTile(unit)
    const key = `${tile.x},${tile.y}`
    centers.set(key, (centers.get(key) || 0) + 1)
  }
  const violations = []
  for (let y = 0; y < MAP_TILES; y++) {
    for (let x = 0; x < MAP_TILES; x++) {
      const count = movableOccupancyCount(gameState.occupancyMap[y][x])
      const expected = centers.get(`${x},${y}`) || 0
      if (count !== expected) violations.push({ x, y, count, expected })
    }
  }
  return violations
}

// Push scenario used by the first two tests: a fire engine drives straight
// along row 10 and shoves an idle tanker truck across tile boundaries. The
// idle truck is nudged near its tile's right edge so the push moves its center
// into the next tile within a few seconds. Deterministic: the pre-fix code
// strands a ghost mark at a fixed tick, the fix keeps the invariant.
function setupPushScenario() {
  const idle = createUnit({ owner: 'player1', id: 'factory' }, 'tankerTruck', 10, 10, { id: 'own-occ-idle' })
  idle.x = 10 * TILE_SIZE + TILE_SIZE - TILE_SIZE / 2 - 3
  const pusher = createUnit({ owner: 'player1', id: 'factory' }, 'fireEngine', 4, 10, { id: 'own-occ-pusher' })
  const path = []
  for (let x = 5; x <= 14; x++) path.push({ x, y: 10 })
  pusher.path = path
  pusher.moveTarget = { x: 14, y: 10 }
  const units = [pusher, idle]
  seedOccupancy(units)
  initSpatialQuadtree(MAP_TILES * TILE_SIZE, MAP_TILES * TILE_SIZE)
  return { units, idle, pusher }
}

function stepTick(units, index) {
  gameState.simulationTime += 1000 / 60
  rebuildSpatialQuadtree(units)
  for (const unit of units) {
    updateUnitPosition(unit, gameState.mapGrid, gameState.occupancyMap, gameState.simulationTime, units, gameState, [], index)
    index.update(unit)
  }
}

function tilePath(from, to) {
  const path = []
  let { x, y } = from
  const stepX = Math.sign(to.x - x)
  const stepY = Math.sign(to.y - y)
  let guard = 0
  while ((x !== to.x || y !== to.y) && guard++ < 400) {
    if (x !== to.x) x += stepX
    else if (y !== to.y) y += stepY
    path.push({ x, y })
  }
  return path
}

describe('own-occupancy regression (BUG-3821a627 / TODO #1396)', () => {
  beforeEach(() => {
    gameState.mapGrid = emptyGrid()
    gameState.occupancyMap = emptyOccupancy()
    gameState.mines = []
    gameState.explosions = []
    gameState.buildings = []
    gameState.unitWrecks = []
    gameState.humanPlayer = 'player1'
    gameState.simulationTime = 10000
    pathCache.clear()
  })

  it('[U13400] keeps the movable-occupancy ownership invariant while a service unit is pushed across tile boundaries', () => {
    const { units, idle } = setupPushScenario()
    const index = new MovementCollisionIndex()
    const startTile = centerTile(idle)
    index.rebuild(units, MAP_TILES)

    let firstViolation = null
    let maxDisplacement = 0
    for (let tick = 0; tick < 1200; tick++) {
      stepTick(units, index)
      index.rebuild(units, MAP_TILES)
      const violations = findOccupancyViolations(units)
      if (violations.length && firstViolation === null) firstViolation = { tick, violations }
      const tile = centerTile(idle)
      maxDisplacement = Math.max(maxDisplacement, Math.abs(tile.x - startTile.x))
    }

    // The scenario must actually exercise displacement, otherwise it is vacuous.
    expect(maxDisplacement).toBeGreaterThanOrEqual(2)
    expect(firstViolation, firstViolation ? JSON.stringify(firstViolation) : '').toBe(null)
  })

  it('[U13401] counts a displaced unit exactly once on its own tile when it re-enters the tile it left', () => {
    const { units, idle, pusher } = setupPushScenario()
    const index = new MovementCollisionIndex()
    index.rebuild(units, MAP_TILES)
    for (let tick = 0; tick < 1200; tick++) stepTick(units, index)
    index.rebuild(units, MAP_TILES)

    const pushedTile = centerTile(idle)
    expect(pushedTile.x).toBeGreaterThan(10) // the push really crossed tile boundaries

    // Send the idle truck back to its original tile through the real movement
    // stack. Fixture simplification: the pusher has finished its lane and stays
    // put, so the return leg is driven with the pushed unit alone; the pusher
    // remains part of the map for occupancy accounting.
    const returnUnits = [idle]
    idle.path = tilePath(pushedTile, { x: 10, y: 10 })
    idle.moveTarget = { x: 10, y: 10 }
    index.rebuild(returnUnits, MAP_TILES)

    let reached = false
    for (let tick = 0; tick < 3600; tick++) {
      stepTick(returnUnits, index)
      index.rebuild(returnUnits, MAP_TILES)
      const tile = centerTile(idle)
      if (tile.x === 10 && tile.y === 10) { reached = true; break }
    }

    expect(reached).toBe(true)
    const violations = findOccupancyViolations([...returnUnits, pusher])
    expect(violations, JSON.stringify(violations)).toEqual([])
    // The documented user-visible consequence of the stranded mark: re-entering
    // the left tile used to double-count the unit on its own tile.
    expect(movableOccupancyCount(gameState.occupancyMap[10][10])).toBe(1)
  })

  it('[U13402] completes a legal turning route around static obstacles without oscillation and keeps the invariant', () => {
    // Serpentine route: three rock rows with alternating gaps force repeated
    // turns (east, south, west, south, east, south). Static blocking must keep
    // working: the unit may never enter a rock tile.
    const grid = gameState.mapGrid
    const rockRows = [
      { y: 8, from: 0, to: 26 },
      { y: 16, from: 3, to: 29 },
      { y: 24, from: 0, to: 26 }
    ]
    for (const row of rockRows) {
      for (let x = row.from; x <= row.to; x++) grid[row.y][x].type = 'rock'
    }

    const unit = createUnit({ owner: 'player1', id: 'factory' }, 'ambulance', 3, 5, { id: 'own-occ-route' })
    const waypoints = [
      { x: 28, y: 5 }, { x: 28, y: 12 }, { x: 1, y: 12 },
      { x: 1, y: 20 }, { x: 28, y: 20 }, { x: 28, y: 27 }
    ]
    const path = []
    let cursor = { x: 3, y: 5 }
    for (const waypoint of waypoints) {
      for (const tile of tilePath(cursor, waypoint)) path.push(tile)
      cursor = waypoint
    }
    unit.path = path
    unit.moveTarget = waypoints[waypoints.length - 1]
    const units = [unit]
    seedOccupancy(units)
    initSpatialQuadtree(MAP_TILES * TILE_SIZE, MAP_TILES * TILE_SIZE)
    const index = new MovementCollisionIndex()
    index.rebuild(units, MAP_TILES)

    let ticksToComplete = null
    let rockIntrusions = 0
    let reversals = 0
    let lastDirX = 0
    let lastDirY = 0
    let lastX = unit.x
    let lastY = unit.y
    let firstViolation = null

    for (let tick = 0; tick < 60 * 150; tick++) {
      stepTick(units, index)
      index.rebuild(units, MAP_TILES)

      const tile = centerTile(unit)
      if (grid[tile.y]?.[tile.x]?.type === 'rock') rockIntrusions++

      const dx = unit.x - lastX
      const dy = unit.y - lastY
      const dirX = Math.abs(dx) > 0.01 ? Math.sign(dx) : 0
      const dirY = Math.abs(dy) > 0.01 ? Math.sign(dy) : 0
      if (dirX && lastDirX && dirX !== lastDirX) reversals++
      if (dirY && lastDirY && dirY !== lastDirY) reversals++
      if (dirX) lastDirX = dirX
      if (dirY) lastDirY = dirY
      lastX = unit.x
      lastY = unit.y

      const violations = findOccupancyViolations(units)
      if (violations.length && firstViolation === null) firstViolation = { tick, violations }

      if (ticksToComplete === null && tile.x === 28 && tile.y === 27) ticksToComplete = tick
      if (ticksToComplete !== null && !unit.path?.length) break
    }

    expect(ticksToComplete, 'route never completed').not.toBe(null)
    expect(rockIntrusions).toBe(0)
    expect(reversals).toBeLessThanOrEqual(15)
    expect(firstViolation, firstViolation ? JSON.stringify(firstViolation) : '').toBe(null)
  })
})

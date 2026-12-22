import { it, expect } from 'vitest'
import { initializeUnitMovement, updateUnitPosition } from '../../src/game/movementCore.js'
import { createBuilding, placeBuilding, clearBuildingFromMapGrid } from '../../src/buildings.js'
import { findPath, buildOccupancyMap } from '../../src/units.js'
import { updateGlobalPathfinding } from '../../src/game/pathfinding.js'
import { getPathCacheRevision, pathCache } from '../../src/game/pathCache.js'
import { initSpatialQuadtree, rebuildSpatialQuadtree } from '../../src/game/spatialQuadtree.js'
import { MovementCollisionIndex } from '../../src/game/movementCollisionIndex.js'

it('[U09306] a civilian courier promptly reroutes around a building placed after its move order', () => {
  const size = 20
  const grid = Array.from({ length: size }, () => Array.from({ length: size }, () => ({ type: 'land', ore: false })))
  const unit = { id: 'courier', type: 'harvester', owner: 'player1', health: 100, x: 3 * 32, y: 10 * 32, tileX: 3, tileY: 10, direction: 0, speed: 0.9, moveTarget: { x: 17, y: 10 }, path: [] }
  const units = [unit]
  const buildings = []
  const occ = buildOccupancyMap(units, grid)
  unit.path = findPath({ x: 3, y: 10 }, unit.moveTarget, grid, occ, undefined, { includeMovableOccupancy: false }).slice(1)
  unit.lastPathCalcTime = 1
  const original = unit.path
  initializeUnitMovement(unit)
  initSpatialQuadtree(size * 32, size * 32)
  const index = new MovementCollisionIndex()
  const state = { simulationTime: 1000, gameStarted: true, buildings, units, unitWrecks: [], humanPlayer: 'player1' }
  let inside = 0
  let changedAt = null
  let firstContact = null
  for (let tick = 0; tick < 1500; tick++) {
    state.simulationTime = 1000 + tick * 1000 / 60
    if (tick === 20) {
      const building = createBuilding('powerPlant', 9, 9, 'player1')
      buildings.push(building)
      placeBuilding(building, grid, occ, { recordTransition: false })
    }
    rebuildSpatialQuadtree(units)
    index.rebuild(units, size)
    updateGlobalPathfinding(units, grid, occ, state)
    updateUnitPosition(unit, grid, occ, state.simulationTime, units, state, [], index)
    if (tick > 20 && grid[unit.tileY][unit.tileX].building) inside++
    if (tick > 20 && unit.path !== original && changedAt === null) changedAt = tick
    if (tick > 20 && unit.x > 8 * 32 && unit.x < 9 * 32 && firstContact === null) firstContact = tick
  }
  expect(inside).toBe(0)
  expect(firstContact).not.toBeNull()
  expect(changedAt).not.toBeNull()
  // Contact on a fixed obstacle must not wait for the movable-blockage grace.
  expect(changedAt - firstContact).toBeLessThan(90)
  expect(unit.tileX).toBe(17)
  expect(unit.tileY).toBe(10)
})

it('[U09307] building placement and removal invalidate stale cached routes', () => {
  const grid = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ type: 'land', ore: false })))
  const occupancy = buildOccupancyMap([], grid)
  const building = createBuilding('powerPlant', 4, 4, 'player1')
  const oldRevision = getPathCacheRevision()
  pathCache.set('old', [])
  placeBuilding(building, grid, occupancy, { recordTransition: false })
  expect(getPathCacheRevision()).toBeGreaterThan(oldRevision)
  expect(pathCache.has('old')).toBe(false)
  const placedRevision = getPathCacheRevision()
  pathCache.set('placed', [])
  clearBuildingFromMapGrid(building, grid, occupancy)
  expect(getPathCacheRevision()).toBeGreaterThan(placedRevision)
  expect(pathCache.has('placed')).toBe(false)
})

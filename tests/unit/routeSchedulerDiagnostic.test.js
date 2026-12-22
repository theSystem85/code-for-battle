import { describe, it, expect, vi } from 'vitest'
import { updateGlobalPathfinding } from '../../src/game/pathfinding.js'
import { clearPathCache } from '../../src/game/pathCache.js'
import { noteNavigationCollision } from '../../src/game/ordinaryNavigation.js'
import { MAX_PATHS_PER_CYCLE, PATH_CALC_INTERVAL } from '../../src/config.js'
import { findPath } from '../../src/units.js'
vi.mock('../../src/units.js', () => ({ findPath: vi.fn() }))
vi.mock('../../src/game/time.js', () => ({ getSimulationTime: state => state.simulationTime }))
vi.mock('../../src/performanceUtils.js', () => ({ logPerformance: fn => fn }))

const size = 120
const grid = Array.from({ length: size }, () => Array.from({ length: size }, () => ({ type: 'land' })))
const occupancy = grid.map(row => row.map(() => 0))
function fixture(mode) {
  return Array.from({ length: 100 }, (_, i) => ({
    id: `courier-${i}`, owner: 'player1', type: 'harvester', health: 100,
    tileX: 1, tileY: i + 1, x: 32, y: 32 * (i + 1),
    moveTarget: { x: 9, y: i + 1 },
    path: mode === 'empty' ? [] : [{ x: 2, y: i + 1 }, { x: 9, y: i + 1 }],
    ...(mode !== 'empty' ? { lastPathCalcTime: 1, pathComputedWithOccupancy: mode === 'valid' } : {})
  }))
}
function run(mode, pathResult) {
  clearPathCache()
  vi.mocked(findPath).mockReset().mockImplementation(pathResult)
  const units = fixture(mode)
  const state = { simulationTime: 1000, lastGlobalPathCalc: 1, humanPlayer: 'player1' }
  const calls = []
  for (let frame = 0; frame < 360; frame++) {
    state.simulationTime = 1000 + frame * (1000 / 60)
    const before = findPath.mock.calls.length
    updateGlobalPathfinding(units, grid, occupancy, state)
    calls.push(findPath.mock.calls.length - before)
  }
  return { distinctStartTiles: new Set(findPath.mock.calls.map(([start]) => `${start.x},${start.y}`)).size, total: calls.reduce((a, b) => a + b, 0), peak: Math.max(...calls), activeFrames: calls.map((n, i) => n ? [i, n] : null).filter(Boolean).slice(0, 10), activeCount: calls.filter(Boolean).length }
}

describe('non-combat navigation scheduler counts', () => {
  it('[U08941] bounds route requests fairly and does not replan valid routes', () => {
    const valid = run('valid', () => [])
    const stale = run('stale', () => [])
    const blockedInitial = run('empty', () => [])
    const successfulInitial = run('empty', (start, end) => [start, end])
    console.log(JSON.stringify({ valid, stale, blockedInitial, successfulInitial }))
    expect(valid.total).toBe(0)
    expect(stale.total).toBe(0)
    expect(blockedInitial.peak).toBeLessThanOrEqual(MAX_PATHS_PER_CYCLE)
    expect(blockedInitial.distinctStartTiles).toBe(100)
    expect(blockedInitial.total).toBe(300)
    expect(successfulInitial.peak).toBeLessThanOrEqual(MAX_PATHS_PER_CYCLE)
    expect(successfulInitial.total).toBe(100)
    expect(successfulInitial.activeCount).toBe(20)
  })
  it('[U08942] retries a new destination or invalidated map immediately and backs off failures', () => {
    clearPathCache()
    vi.mocked(findPath).mockReset().mockReturnValue([])
    const [unit] = fixture('empty')
    const state = { simulationTime: 1000, humanPlayer: 'player1' }
    updateGlobalPathfinding([unit], grid, occupancy, state)
    state.simulationTime += 16
    updateGlobalPathfinding([unit], grid, occupancy, state)
    expect(findPath).toHaveBeenCalledTimes(1)
    expect(findPath.mock.calls[0][5].includeMovableOccupancy).toBe(false)
    unit.moveTarget = { x: 10, y: 1 }
    updateGlobalPathfinding([unit], grid, occupancy, state)
    expect(findPath).toHaveBeenCalledTimes(2)
    clearPathCache()
    updateGlobalPathfinding([unit], grid, occupancy, state)
    expect(findPath).toHaveBeenCalledTimes(3)
    state.simulationTime += PATH_CALC_INTERVAL
    updateGlobalPathfinding([unit], grid, occupancy, state)
    expect(findPath).toHaveBeenCalledTimes(4)
  })
  it('[U08943] preserves the live route until actual blocked movement persists, then retries once', () => {
    clearPathCache()
    vi.mocked(findPath).mockReset().mockReturnValue([])
    const [unit] = fixture('stale')
    const original = unit.path
    const state = { simulationTime: 1000, humanPlayer: 'player1' }
    unit.movement = { isMoving: true }
    noteNavigationCollision(unit, true, unit.x, unit.y, unit.x + 1, unit.y, 1000)
    state.simulationTime = 5900
    updateGlobalPathfinding([unit], grid, occupancy, state)
    expect(findPath).toHaveBeenCalledTimes(0)
    // Significant movement toward the waypoint clears the episode.
    const beforeX = unit.x
    unit.x += 8
    noteNavigationCollision(unit, false, beforeX, unit.y, unit.x, unit.y, 5900)
    state.simulationTime = 6000
    updateGlobalPathfinding([unit], grid, occupancy, state)
    expect(findPath).toHaveBeenCalledTimes(0)
    noteNavigationCollision(unit, true, unit.x, unit.y, unit.x + 1, unit.y, 6000)
    state.simulationTime = 11000
    updateGlobalPathfinding([unit], grid, occupancy, state)
    expect(findPath).toHaveBeenCalledTimes(1)
    expect(findPath.mock.calls[0][5].includeMovableOccupancy).toBe(true)
    expect(unit.path).toBe(original)
    state.simulationTime += 16
    updateGlobalPathfinding([unit], grid, occupancy, state)
    expect(findPath).toHaveBeenCalledTimes(1)
    state.simulationTime += PATH_CALC_INTERVAL
    vi.mocked(findPath).mockImplementation((start, end) => [start, { x: 2, y: 2 }, end])
    updateGlobalPathfinding([unit], grid, occupancy, state)
    expect(findPath).toHaveBeenCalledTimes(2)
    expect(unit.path).toEqual([{ x: 2, y: 2 }, unit.moveTarget])
  })
  it('[U09308] distributes confirmed static-obstacle retries without opting in to movable occupancy', () => {
    clearPathCache()
    vi.mocked(findPath).mockReset().mockReturnValue([])
    const units = fixture('valid').slice(0, 12)
    const state = { simulationTime: 1000, humanPlayer: 'player1' }
    for (const unit of units) {
      unit.movement = { isMoving: true }
      noteNavigationCollision(unit, true, unit.x, unit.y, unit.x + 1, unit.y, 1000, 'building')
    }
    const callsPerTick = []
    for (let tick = 0; tick < 4; tick++) {
      const before = findPath.mock.calls.length
      state.simulationTime = 1000 + tick * 16
      updateGlobalPathfinding(units, grid, occupancy, state)
      callsPerTick.push(findPath.mock.calls.length - before)
    }
    expect(callsPerTick).toEqual([5, 5, 2, 0])
    expect(findPath.mock.calls.every(call => call[5].includeMovableOccupancy === false)).toBe(true)
  })

})

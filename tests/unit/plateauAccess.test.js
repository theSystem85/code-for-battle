import { describe, it, expect } from 'vitest'
import { openPlateaus } from '../../src/game/plateauAccess.js'
import { buildCliffDepth, cliffContourMask } from '../../src/rendering/cliffTerrain.js'
import { buildOccupancyMap, findPath } from '../../src/units.js'
import { TILE_SIZE } from '../../src/config.js'
import { getEffectiveFireRange } from '../../src/game/unitCombat/fireRange.js'

function mesa(size, surround = 'land') {
  const grid = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => ({
    type: Math.min(x, y, size - x - 1, size - y - 1) < 2 ? surround : 'rock'
  })))
  openPlateaus(grid)
  return grid
}

describe('plateau access', () => {
  it('[U07521] routes up and back through open faces while most of the perimeter stays solid', () => {
    const grid = mesa(19)
    const occupancy = buildOccupancyMap([], grid)
    const foot = { x: 1, y: 1 }
    const summit = { x: 9, y: 9 }
    expect(grid[9][9].cliffLevel).toBe(3)
    expect(grid[2].filter(t => t.type === 'rock').length).toBeGreaterThan(10)
    for (const [a, b] of [[foot, summit], [summit, foot]]) {
      const path = findPath(a, b, grid, occupancy)
      expect(path.at(-1)).toMatchObject(b)
      for (const point of path) expect(grid[point.y][point.x].type).toBe('land')
    }
    const depth = buildCliffDepth(grid, 0, 0, 19, 19)
    for (const level of [1, 3, 5]) {
      const y = grid.findIndex(row => row.some(tile => tile.cliffLevel === level / 2))
      const x = grid[y].findIndex(tile => tile.cliffLevel === level / 2)
      expect(cliffContourMask(depth, x, y, level)).toBe(0)
      expect(cliffContourMask(depth, x - 1, y - 1, level)).toBe(0)
    }
  })

  it('[U07522] leaves thin ridges and formations surrounded by water closed', () => {
    for (const grid of [mesa(6), mesa(13, 'water')]) {
      expect(grid.flat().some(t => t.cliffLevel)).toBe(false)
    }
  })

  it('[U07523] changes ground range by half a tile per tier with a one-tile cap', () => {
    const grid = mesa(19)
    const unit = (type, x) => ({ type, x: x * TILE_SIZE, y: 9 * TILE_SIZE, tileX: x, tileY: 9 })
    for (const type of ['lightTank', 'tank', 'tank_v1', 'tank-v2', 'tank-v3', 'rocketTank', 'howitzer']) {
      const low = unit(type, 0)
      const high = unit(type, 3)
      const summit = unit(type, 9)
      const base = getEffectiveFireRange(low)
      expect(getEffectiveFireRange(low, high, grid)).toBe(base - TILE_SIZE / 2)
      expect(getEffectiveFireRange(high, low, grid)).toBe(base + TILE_SIZE / 2)
      expect(getEffectiveFireRange(high, high, grid)).toBe(base)
      expect(getEffectiveFireRange(summit, low, grid)).toBe(base + TILE_SIZE)
      expect(getEffectiveFireRange(low, summit, grid)).toBe(base - TILE_SIZE)
      expect(getEffectiveFireRange(high, { ...low, isAirUnit: true }, grid)).toBe(base)
    }
  })
})

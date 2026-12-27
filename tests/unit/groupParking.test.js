import { describe, it, expect } from 'vitest'
import { allocateGroundMoveTiles } from '../../src/game/groupParking.js'
import { TILE_SIZE } from '../../src/config.js'

const terrain = (width = 12, height = width) => Array.from({ length: height },
  () => Array.from({ length: width }, () => ({ type: 'land' })))
const entity = (id, x = 1, y = 1) => ({
  id: String(id), type: 'harvester', owner: 'player1', health: 100, x: x * TILE_SIZE, y: y * TILE_SIZE
})
const point = (x, y) => ({ x: (x + 0.5) * TILE_SIZE, y: (y + 0.5) * TILE_SIZE })
const key = tile => `${tile.x},${tile.y}`

describe('Manual ground group parking', () => {
  it('[U99800] reserves distinct nearby destinations even when all stored offsets coincide', () => {
    const grid = terrain()
    const members = Array.from({ length: 10 }, (_, i) => ({
      ...entity(i), formationActive: true, formationOffset: { x: 0, y: 0 }
    }))
    const click = point(6, 6)
    const slots = [...allocateGroundMoveTiles(members, click.x, click.y, grid).values()]
    expect(slots).toHaveLength(10)
    expect(new Set(slots.map(key)).size).toBe(10)
    expect(slots.every(tile => Math.hypot(tile.x - 6, tile.y - 6) <= 3)).toBe(true)
  })

  it('[U99801] uses only free map tiles along the edge and reserves stationary and incoming vehicles', () => {
    const grid = terrain(8)
    grid[0][0].type = 'rock'
    grid[0][1].type = 'water'
    const parked = entity('parked', 0, 1)
    const incoming = { ...entity('incoming', 5, 5), moveTarget: { x: 1, y: 1 } }
    const fleet = Array.from({ length: 6 }, (_, i) => entity(i))
    const { x, y } = point(0, 0)
    const slots = [...allocateGroundMoveTiles(fleet, x, y, grid, [parked, incoming, ...fleet]).values()]
    expect(new Set(slots.map(key)).size).toBe(6)
    expect(slots.every(tile => tile.x >= 0 && tile.y >= 0 && tile.x < 8 && tile.y < 8)).toBe(true)
    expect(slots.map(key)).not.toEqual(expect.arrayContaining(['0,0', '1,0', '0,1', '1,1', '5,5']))
    for (const tile of slots) expect(['0,0', '1,0', '0,1', '1,1', '5,5']).not.toContain(key(tile))
  })

  it('[U99802] leaves excess vehicles unassigned when no more parking space exists', () => {
    const grid = terrain(2)
    const fleet = Array.from({ length: 6 }, (_, i) => entity(i))
    const { x, y } = point(0, 0)
    const slots = [...allocateGroundMoveTiles(fleet, x, y, grid).values()]
    expect(slots.filter(Boolean)).toHaveLength(4)
    expect(new Set(slots.filter(Boolean).map(key)).size).toBe(4)
    expect(slots.filter(tile => tile === null)).toHaveLength(2)
  })
})

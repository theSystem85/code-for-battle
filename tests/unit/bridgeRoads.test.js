import { describe, it, expect } from 'vitest'
import { routeStreet } from '../../src/game/bridgeRoads.js'

const makeGrid = typeAt => Array.from({ length: 12 }, (_, y) =>
  Array.from({ length: 15 }, (_, x) => ({ type: typeAt(x, y) }))
)

const routeWithoutChangingWater = (grid, start, end) => {
  const water = grid.flatMap((row, y) =>
    row.flatMap((cell, x) => cell.type === 'water' ? [{ x, y }] : [])
  )

  routeStreet(grid, start, end, 1)

  for (const { x, y } of water) {
    expect(grid[y][x].type, `water at (${x}, ${y})`).toBe('water')
  }
}

const connectedByStreet = (grid, start, end) => {
  if (grid[start.y][start.x].type !== 'street') return false

  const queue = [start]
  const seen = new Set([`${start.x},${start.y}`])
  for (let i = 0; i < queue.length; i++) {
    const { x, y } = queue[i]
    if (x === end.x && y === end.y) return true

    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx
      const ny = y + dy
      const key = `${nx},${ny}`
      if (seen.has(key) || grid[ny]?.[nx]?.type !== 'street') continue
      seen.add(key)
      queue.push({ x: nx, y: ny })
    }
  }

  return false
}

describe('routeStreet', () => {
  it('[U07526] routes around a rectangular lake at radius 1', () => {
    const grid = makeGrid((x, y) => x >= 5 && x <= 9 && y >= 4 && y <= 8 ? 'water' : 'land')
    const start = { x: 2, y: 6 }
    const end = { x: 12, y: 6 }
    routeWithoutChangingWater(grid, start, end)
    expect(connectedByStreet(grid, start, end)).toBe(true)
  })

  it('[U07527] crosses a full-height water band only through the street ford at y=2 and y=3', () => {
    const grid = makeGrid((x, y) => {
      if (x < 5 || x > 9) return 'land'
      return y === 2 || y === 3 ? 'street' : 'water'
    })
    const start = { x: 2, y: 9 }
    const end = { x: 12, y: 9 }
    routeWithoutChangingWater(grid, start, end)
    expect(connectedByStreet(grid, start, end)).toBe(true)
  })

  it('[U07528] preserves all water when no dry path exists', () => {
    const grid = makeGrid(x => x >= 5 && x <= 9 ? 'water' : 'land')
    routeWithoutChangingWater(grid, { x: 2, y: 9 }, { x: 12, y: 9 })
  })
})

describe('river bridge damage', () => {
  it('[U07529] shares damage across both lanes, invalidates ground paths and applies a collapse once', async() => {
    const { bridges, eachDeck, restoreBridges } = await import('../../src/game/bridgeRoads.js')
    const { applyBridgeSnapshot, damageBridges } = await import('../../src/game/bridgeDamage.js')
    const { addMovableOccupancy, fixedOccupancyCount, movableOccupancyCount } = await import('../../src/game/occupancyTags.js')
    const { TILE_SIZE } = await import('../../src/config.js')
    for (const vertical of [true, false]) {
      const grid = makeGrid(() => 'land')
      const record = { x: 4, y: 4, length: 5, vertical, health: 300 }
      eachDeck(record, (x, y) => { grid[y][x].type = 'street' })
      restoreBridges(grid, [record])
      const state = { occupancyMap: grid.map(row => row.map(() => addMovableOccupancy(0))) }
      const unit = { x: TILE_SIZE * 5, y: TILE_SIZE * 5, health: 100 }
      const air = { ...unit, isAirUnit: true, flightState: 'airborne' }
      const amphibious = { ...unit, type: 'hovercraft' }
      const target = { x: 10, y: 10 }
      const crossing = { x: 0, y: 0, path: [target], moveTarget: target }
      const units = [unit, air, amphibious, crossing]
      const hit = damage => damageBridges(grid, state, units, 5 * TILE_SIZE, 5 * TILE_SIZE, damage, TILE_SIZE)
      hit(120)
      expect(grid[4][4].bridge.health).toBe(180)
      expect(grid[5][5].bridge).toBe(grid[4][4].bridge)
      expect(unit.health).toBe(100)
      hit(180)
      hit(180)
      expect(bridges(grid)[0].health).toBe(0)
      expect(unit.health).toBe(0)
      expect(air.health).toBe(100)
      expect(amphibious.health).toBe(100)
      expect(crossing.path).toEqual([])
      expect(crossing.moveTarget).toBe(target)
      eachDeck(record, (x, y) => {
        expect(grid[y][x]).toMatchObject({ type: 'water' })
        expect(fixedOccupancyCount(state.occupancyMap[y][x])).toBe(1)
        expect(movableOccupancyCount(state.occupancyMap[y][x])).toBe(1)
      })
      const peer = makeGrid(() => 'land')
      eachDeck(record, (x, y) => { peer[y][x].type = 'street' })
      restoreBridges(peer, [record])
      applyBridgeSnapshot(peer, {}, bridges(grid))
      expect(peer).toEqual(grid)
    }
  })
})

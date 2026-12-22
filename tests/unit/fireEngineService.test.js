import { describe, expect, it } from 'vitest'
import { canDispatchFireEngine, findFireServiceDestination } from '../../src/input/fireEngineService.js'

describe('fire engine service click', () => {
  it('[U09228] chooses a reachable free tile within range of the actual burning footprint tile', () => {
    const grid = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => ({ type: 'land' })))
    const building = { x: 8, y: 8, width: 3, height: 3 }
    for (let y = 8; y <= 10; y++) for (let x = 8; x <= 10; x++) grid[y][x].building = building
    grid[10][10].fire = {}
    const unit = { x: 2 * 32, y: 2 * 32 }
    const reserved = new Set([7 * 16 + 8])
    const target = findFireServiceDestination(grid, building, unit, tile => tile.y >= 9, reserved)
    expect(target.y).toBeGreaterThanOrEqual(9)
    expect(grid[target.y][target.x].building).toBeUndefined()
    expect((target.x - 10) ** 2 + (target.y - 10) ** 2).toBeLessThanOrEqual(16)
    expect(findFireServiceDestination(grid, building, unit, () => false, reserved)).toBeNull()
  })

  it('[U09229] checks ownership and available crew/supplies before advertising an action', () => {
    const unit = { type: 'fireEngine', health: 100, water: 1, owner: 'player1', crew: { commander: true, driver: true, loader: true } }
    expect(canDispatchFireEngine(unit, 'player1')).toBe(true)
    expect(canDispatchFireEngine(unit, 'player2')).toBe(false)
    unit.crew.loader = false
    expect(canDispatchFireEngine(unit, 'player1')).toBe(false)
  })
})

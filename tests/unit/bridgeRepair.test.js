import '../setup.js'
import { describe, expect, it } from 'vitest'
import { restoreBridges, bridges, eachDeck } from '../../src/game/bridgeRoads.js'
import { repairBridge, damageBridges } from '../../src/game/bridgeDamage.js'

function setup() {
  const shape = make => Array.from({ length: 12 }, () => Array.from({ length: 12 }, make))
  const grid = shape(() => ({ type: 'land' }))
  const state = { mapGrid: grid, occupancyMap: shape(() => 0) }
  const record = { x: 3, y: 4, vertical: false, length: 5, health: 300 }
  eachDeck(record, (x, y) => { grid[y][x].type = 'street' })
  restoreBridges(grid, [record])
  return { grid, state, span: bridges(grid)[0] }
}

describe('repairBridge', () => {
  it('[U07531] keeps a collapsed deck underwater until it is fully repaired', () => {
    const { grid, state, span } = setup()
    damageBridges(grid, state, [], 128, 144, 300, 32)
    expect(span.health).toBe(0)
    eachDeck(span, (x, y) => expect(grid[y][x].type).toBe('water'))

    repairBridge(grid, state, span, 150, [])
    expect(span.health).toBe(150)
    eachDeck(span, (x, y) => expect(grid[y][x].type).toBe('water'))

    repairBridge(grid, state, span, 200, [])
    expect(span.health).toBe(300)
    eachDeck(span, (x, y) => {
      expect(grid[y][x].type).toBe('street')
      expect(state.occupancyMap[y][x]).toBe(0)
    })
    expect(bridges(grid)[0]).toBe(span)
  })

  it('[U07532] repairs a partially damaged bridge without changing the deck', () => {
    const { grid, state, span } = setup()
    damageBridges(grid, state, [], 128, 144, 100, 32)
    expect(span.health).toBeGreaterThan(0)
    expect(span.health).toBeLessThan(300)
    eachDeck(span, (x, y) => expect(grid[y][x].type).toBe('street'))

    repairBridge(grid, state, span, 300, [])
    expect(span.health).toBe(300)
    eachDeck(span, (x, y) => expect(grid[y][x].type).toBe('street'))
    expect(bridges(grid)[0]).toBe(span)
  })
})

it('[U07533] rebuilds the selected lake section from its neighbor over a passing ship', async() => {
  const { addLakeBridge } = await import('../../src/game/bridgeRoads.js')
  const { orderBridgeRepair, updateBridgeRepair } = await import('../../src/game/bridgeRepair.js')
  const { isWaterPassableTile } = await import('../../src/utils/navalUtils.js')
  const lake = new Set()
  const grid = Array.from({ length: 36 }, (_, y) => Array.from({ length: 36 }, (_, x) => {
    if (x >= 7 && x < 28 && y > 6 && y < 28) lake.add(y * 36 + x)
    return { type: lake.has(y * 36 + x) ? 'water' : 'land' }
  }))
  addLakeBridge(grid, lake, false, new Set())
  const sections = bridges(grid)
  expect(sections).toHaveLength(3)
  const span = sections[1]
  const { x, y } = span
  const tank = { type: 'recoveryTank', health: 100, x: (x - 1) * 32, y: y * 32, tileX: x - 1, tileY: y }
  const ship = { isNaval: true, health: 100, x: (x + 3) * 32, y: y * 32 }
  const state = { mapGrid: grid }
  damageBridges(grid, state, [tank, ship], ship.x, ship.y, 300, 32)
  expect(sections.map(s => s.health)).toEqual([300, 0, 300])
  expect(isWaterPassableTile(grid, x, y)).toBe(false)
  expect(orderBridgeRepair([tank], state, span)).toBe(tank)
  updateBridgeRepair(tank, state, [tank, ship], 6000)
  expect(span.health).toBe(150)
  expect(grid[y][x].type).toBe('water')
  updateBridgeRepair(tank, state, [tank, ship], 6000)
  expect(tank.recoveryTask).toBeNull()
  expect(ship.health).toBe(100)
  expect(isWaterPassableTile(grid, x + 3, y)).toBe(true)
  expect(isWaterPassableTile(grid, x, y)).toBe(false)
  expect(grid[y][x].type).toBe('street')
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TILE_SIZE, WIND_DIRECTION, setFireSpreadProbability, setFireDamagePerSecond } from '../../src/config.js'
vi.mock('../../src/game/cityBuildings.js', () => ({ getCityAtWorld: () => null, applyCityDamage: vi.fn() }))
import { igniteTile, igniteApacheImpact, igniteDecorationImpact, NON_STRUCTURE_BURN_SECONDS, igniteFromProjectile, restoreFires, updateFireSystem } from '../../src/game/fireSystem.js'
import { registerDecorationLayout } from '../../src/game/decorationLayoutRegistry.js'
import { getValidDecorationCell } from '../../src/rendering/decorationLayout.js'
import { migrations } from '../../src/gameStateMigrations.js'
import { productionUnlockRules } from '../../src/production/techTree.js'
import { buildingData } from '../../src/data/buildingData.js'

function world() {
  const grid = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => ({ type: 'land' })))
  const state = { buildings: [], simulationTime: 0, humanPlayer: 'player1' }
  return { grid, state }
}
function building(grid, state, x, y, type = 'vehicleFactory') {
  const entity = { id: `${x}-${y}`, x, y, width: 1, height: 1, owner: 'player1', health: 300, maxHealth: 300, type }
  grid[y][x].building = entity
  state.buildings.push(entity)
  return entity
}
function engine(x, y, water = 1000) {
  return { id: 'engine', x: x * TILE_SIZE, y: y * TILE_SIZE, type: 'fireEngine', owner: 'player1', health: 60, water, maxWater: 1000 }
}
beforeEach(() => { setFireSpreadProbability(0.2); setFireDamagePerSecond(2) })
describe('Fire simulation', () => {
  it('[U07162] carries embers across a one-tile gap only downwind', () => {
    const { grid, state } = world()
    building(grid, state, 4, 4)
    building(grid, state, 6, 4)
    building(grid, state, 2, 4)
    const previousX = WIND_DIRECTION.x, previousY = WIND_DIRECTION.y
    WIND_DIRECTION.x = 1; WIND_DIRECTION.y = 0
    try {
      igniteTile(state, grid, 4, 4)
      updateFireSystem([], state, grid, 5000, null, () => 0)
      expect(grid[4][6].fire).toBeDefined()
      expect(grid[4][2].fire).toBeUndefined()
      expect(grid[4][5].fire).toBeUndefined()
    } finally { WIND_DIRECTION.x = previousX; WIND_DIRECTION.y = previousY }
  })

  it('[U07163] keeps terrain and building references intact and rejects duplicate ignitions', () => {
    const { grid, state } = world()
    const house = building(grid, state, 4, 4)
    expect(igniteTile(state, grid, 4, 4)).toBe(true)
    expect(igniteTile(state, grid, 4, 4)).toBe(false)
    expect(grid[4][4]).toMatchObject({ type: 'land', building: house, tags: ['fire'] })
    expect(igniteTile(state, grid, 0, 0)).toBe(false)
  })
  it('[U07164] deals per-tile configurable damage in simulation seconds', () => {
    const { grid, state } = world()
    const house = building(grid, state, 4, 4)
    igniteTile(state, grid, 4, 4)
    setFireDamagePerSecond(7)
    updateFireSystem([], state, grid, 1000)
    expect(house.health).toBe(293)
  })
  it('[U07165] waits five seconds to spread and prevents instant cascade', () => {
    const { grid, state } = world()
    for (let x = 4; x <= 6; x++) grid[4][x].type = 'woods'
    igniteTile(state, grid, 4, 4)
    updateFireSystem([], state, grid, 4999, null, () => 0)
    expect(state.fires).toHaveLength(1)
    updateFireSystem([], state, grid, 1, null, () => 0)
    expect(state.fires).toHaveLength(2)
    expect(grid[4][6].fire).toBeUndefined()
  })
  it('[U07166] drains water, blocks spread while spraying, and extinguishes the tile', () => {
    const { grid, state } = world()
    building(grid, state, 4, 4)
    grid[4][5].type = 'woods'
    igniteTile(state, grid, 4, 4)
    const truck = engine(3, 4)
    updateFireSystem([truck], state, grid, 500, null, () => 0)
    expect(truck.water).toBe(980)
    expect(state.fires).toHaveLength(0)
    expect(grid[4][4].tags).not.toContain('fire')
  })
  it('[U07167] resumes spread after a partially extinguished fire is abandoned', () => {
    const { grid, state } = world()
    building(grid, state, 4, 4)
    grid[4][5].type = 'woods'
    igniteTile(state, grid, 4, 4)
    updateFireSystem([engine(3, 4)], state, grid, 250, null, () => 0)
    updateFireSystem([], state, grid, 5000, null, () => 0)
    expect(grid[4][5].fire).toBeDefined()
  })
  it('[U07168] never spends water it does not have', () => {
    const { grid, state } = world()
    building(grid, state, 4, 4)
    igniteTile(state, grid, 4, 4)
    const truck = engine(3, 4, 10)
    updateFireSystem([truck], state, grid, 1000)
    expect(truck.water).toBe(0)
    expect(state.fires[0].suppression).toBe(0.25)
  })
  it('[U07169] refills only at a friendly assigned station and assigns no more than four engines', () => {
    const { grid, state } = world()
    const station = building(grid, state, 4, 4, 'fireDepartment')
    const trucks = Array.from({ length: 5 }, (_, id) => ({ ...engine(3, 4, 0), id }))
    updateFireSystem(trucks, state, grid, 1000)
    expect(trucks.filter(u => u.fireHomeId === station.id)).toHaveLength(4)
    expect(trucks[0].water).toBe(200)
    expect(trucks[4].water).toBe(0)
    station.health = 0
    updateFireSystem(trucks, state, grid, 1000)
    expect(trucks.every(u => !u.fireHomeId)).toBe(true)
  })
  it('[U07170] makes damaged buildings more likely to ignite from eligible weapons', () => {
    const { grid, state } = world()
    const house = building(grid, state, 4, 4)
    const bullet = { originType: 'tank_v1', x: 4 * TILE_SIZE, y: 4 * TILE_SIZE }
    expect(igniteFromProjectile(state, grid, house, bullet, () => 0.3)).toBe(false)
    house.health = 20
    const laterShot = { originType: 'tank_v1', x: 4 * TILE_SIZE, y: 4 * TILE_SIZE }
    expect(igniteFromProjectile(state, grid, house, laterShot, () => 0.3)).toBe(true)
  })
  it('[U07171] round trips fire timers and overlay tags without retaining old fires', () => {
    const { grid, state } = world()
    grid[4][4].type = 'woods'
    igniteTile(state, grid, 4, 4)
    updateFireSystem([], state, grid, 2000)
    const records = JSON.parse(JSON.stringify(state.fires))
    restoreFires(state, grid, records)
    expect(grid[4][4].fire).toBe(state.fires[0])
    expect(state.fires[0].age).toBe(2)
    restoreFires(state, grid, [])
    expect(grid[4][4].fire).toBeUndefined()
    expect(grid[4][4].tags).not.toContain('fire')
  })
  it('[U07172] migrates old saves without mutation and unlocks the Fire Department with the Vehicle Factory', () => {
    const original = { gameState: {}, units: [{ type: 'fireEngine' }] }
    const result = migrations[7](original)
    expect(result.units[0].water).toBe(1000)
    expect(original.units[0].water).toBeUndefined()
    expect(productionUnlockRules.filter(rule => rule.buildings?.includes('fireDepartment')).map(rule => rule.requires))
      .toEqual([['vehicleFactory']])
  })
})

it('[U07178] scales damage, suppression time and spread across all five severities', () => {
  for (let severity = 1; severity <= 5; severity++) {
    const { grid, state } = world()
    const house = building(grid, state, 4, 4)
    grid[4][5].type = 'woods'
    igniteTile(state, grid, 4, 4)
    state.fires[0].age = (severity - 1) * 20
    updateFireSystem([], state, grid, 1000)
    expect(house.health).toBe(300 - severity * 2)
    const truck = engine(3, 4)
    updateFireSystem([truck], state, grid, 500)
    expect(Boolean(grid[4][4].fire)).toBe(severity > 1)
    if (severity > 1) {
      updateFireSystem([truck], state, grid, (severity - 1) * 500)
      expect(grid[4][4].fire).toBeUndefined()
    }
  }
})
it('[U07179] ignites combustible terrain at Apache ground impacts and rejects water', () => {
  const { grid, state } = world()
  grid[4][4].type = 'woods'
  const bullet = { x: 4.5 * TILE_SIZE, y: 4.5 * TILE_SIZE, originType: 'apacheRocket' }
  expect(igniteApacheImpact(state, grid, bullet, () => 0)).toBe(true)
  grid[5][4].type = 'water'
  expect(igniteApacheImpact(state, grid, { ...bullet, y: 5.5 * TILE_SIZE }, () => 0)).toBe(false)
})
it('[U07180] increases spread probability with severity and keeps saved age', () => {
  const { grid, state } = world()
  building(grid, state, 4, 4)
  grid[4][5].type = 'woods'
  restoreFires(state, grid, [{ x: 4, y: 4, age: 80 }])
  updateFireSystem([], state, grid, 5000, null, () => 0.8)
  expect(grid[4][5].fire).toBeDefined()
  expect(state.fires[0].age).toBe(85)
})

it('[U07228] strengthens an existing fire after a successful neighbouring spread without duplicating it', () => {
  const { grid, state } = world()
  grid[4][4].type = 'woods'
  grid[4][5].type = 'woods'
  igniteTile(state, grid, 4, 4)
  igniteTile(state, grid, 5, 4)
  state.fires[1].spreadElapsed = -100
  updateFireSystem([], state, grid, 5000, null, () => 0)
  expect(state.fires).toHaveLength(2)
  expect(grid[4][5].fire.spreadBoost).toBe(1)
})

it('[U07229] damages units on and adjacent to fires and protects tanks on the burning tile', () => {
  const { grid, state } = world()
  grid[4][4].type = 'woods'
  igniteTile(state, grid, 4, 4)
  const onFire = { ...engine(4, 4), type: 'truck', health: 100 }
  const tank = { ...engine(4, 4), type: 'tank_v1', health: 100 }
  const adjacent = { ...engine(5, 4), type: 'truck', health: 100 }
  updateFireSystem([onFire, tank, adjacent], state, grid, 1000)
  expect(onFire.health).toBeCloseTo(98.8)
  expect(tank.health).toBeCloseTo(99.76)
  expect(adjacent.health).toBeCloseTo(99.4)
})

it('[U07230] consumes vegetation and prevents ignition after burnout', () => {
  const { grid, state } = world()
  grid[4][4].type = 'woods'
  grid[4][4].tags = ['trees']
  expect(igniteTile(state, grid, 4, 4)).toBe(true)
  updateFireSystem([], state, grid, (NON_STRUCTURE_BURN_SECONDS - 1) * 1000)
  expect(grid[4][4].fire).toBeDefined()
  updateFireSystem([], state, grid, 1000)
  expect(grid[4][4]).toMatchObject({ type: 'land', tags: [], burnedFuel: true })
  expect(state.fires).toHaveLength(0)
  expect(igniteTile(state, grid, 4, 4)).toBe(false)
})

it('[U07231] ignites a decorative farm from a shell impact and removes the whole footprint on burnout', () => {
  const { grid, state } = world()
  const group = { width: 2, height: 1, tagSet: new Set(['decorative', 'farm']) }
  const layout = { width: 16, height: 16, cells: [] }
  for (let x = 4; x <= 5; x++) {
    layout.cells[4 * 16 + x] = { group, anchorX: 4, anchorY: 4, biome: 'grass', offsetX: x - 4, offsetY: 0 }
  }
  registerDecorationLayout(grid, layout)
  expect(igniteDecorationImpact(state, grid, { originType: 'tank_v1' }, 4 * TILE_SIZE, 4 * TILE_SIZE, () => 0)).toBe(true)
  updateFireSystem([], state, grid, NON_STRUCTURE_BURN_SECONDS * 1000)
  expect(getValidDecorationCell(layout, grid, 5, 4)).toBeNull()
  expect(igniteTile(state, grid, 5, 4)).toBe(false)
})

it('[U07240] stamps repair pauses with simulation time', () => {
  const { grid, state } = world()
  const house = building(grid, state, 4, 4)
  state.simulationTime = 12345
  igniteTile(state, grid, 4, 4)
  updateFireSystem([], state, grid, 100)
  expect(house.lastAttackedTime).toBe(12345)
  expect(house.needsRepairPause).toBe(true)
})

it('[U07241] keeps a player move order instead of dispatching to a distant fire', () => {
  const { grid, state } = world()
  grid[10][10].type = 'woods'
  igniteTile(state, grid, 10, 10)
  const order = [{ x: 1, y: 1 }]
  const truck = { ...engine(1, 1), path: order }
  const findPath = vi.fn(() => [{ x: 1, y: 1 }, { x: 2, y: 1 }])
  updateFireSystem([truck], state, grid, 100, findPath, () => 1)
  expect(truck.path).toBe(order)
  expect(findPath).not.toHaveBeenCalled()
})

it('[U07242] does not spray while remote control is active without the hose held', () => {
  const { grid, state } = world()
  building(grid, state, 4, 4)
  igniteTile(state, grid, 4, 4)
  const truck = { ...engine(4, 4), remoteControlActive: true, fireManualSpray: false }
  updateFireSystem([truck], state, grid, 500, null, () => 0)
  expect(truck.water).toBe(1000)
  expect(state.fires).toHaveLength(1)
})

it('[U07243] rolls ignition once per building for one projectile', () => {
  const { grid, state } = world()
  const house = building(grid, state, 4, 4)
  const other = building(grid, state, 6, 4)
  house.health = 1
  other.health = 1
  const bullet = { originType: 'tank_v1', x: 4 * TILE_SIZE + 8, y: 4 * TILE_SIZE + 8 }
  const random = vi.fn(() => 0.99)
  expect(igniteFromProjectile(state, grid, house, bullet, random)).toBe(false)
  expect(igniteFromProjectile(state, grid, house, bullet, random)).toBe(false)
  expect(random).toHaveBeenCalledTimes(1)
  igniteFromProjectile(state, grid, other, bullet, random)
  expect(random).toHaveBeenCalledTimes(2)
})

it('[U07244] marks the fire department hose tower as a smoke source', () => {
  expect(buildingData.fireDepartment.smokeSpots).toEqual([{ x: 228, y: 52 }])
})

it('[U07232] restores one fire per tile with its spread boost', () => {
  const { grid, state } = world()
  grid[4][4].type = 'woods'
  restoreFires(state, grid, [{ x: 4, y: 4, age: 3, spreadBoost: 2 }, { x: 4, y: 4 }])
  expect(state.fires).toHaveLength(1)
  expect(grid[4][4].fire).toMatchObject({ age: 3, spreadBoost: 2 })
})

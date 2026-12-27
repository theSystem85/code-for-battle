import { expect, it, vi } from 'vitest'
import { flattening, newMapFlattening, reliefBounds, reserveRelief, reconcileRelief } from '../../src/game/landRelief.js'
import { surfaceAt, prepareRelief, drawRelief } from '../../src/rendering/landRelief.js'
import { canPlaceBuilding } from '../../src/validation/buildingPlacement.js'
import { migrateLiveState, getMissingMigrationVersions } from '../../src/gameStateMigrations.js'
import { GAME_STATE_SCHEMA_VERSION } from '../../src/gameStateSchema.js'

function land(size, landLevel = 0) {
  return Array.from({ length:size }, () => Array.from({ length:size }, () => ({ type:'land', landLevel })))
}

it('[U99031] separates fresh and legacy defaults and retains explicit zero and flat settings', () => {
  expect(newMapFlattening()).toBe(70)
  expect(flattening()).toBe(100)
  expect(newMapFlattening('0')).toBe(0)
  expect(newMapFlattening('100')).toBe(100)
  expect(reliefBounds({ mapLandMaxLevel:14,mapLandDeepLevel:0 })).toEqual({ max:10,deep:0 })
})

it('[U99032] reserves deterministic signed land before later terrain and respects protected tiles', () => {
  function generate() {
    const grid = land(160)
    let seed = 12
    reserveRelief(grid,0,() => (seed = seed * 16807 % 2147483647) / 2147483647,new Set(['78,78']),10,10)
    return grid.flat().map(t => t.landLevel)
  }
  const levels = generate()
  expect(levels).toEqual(generate())
  expect(levels[78 * 160 + 78]).toBe(0)
  expect(new Set(levels).size).toBe(21)
})

it('[U99033] clears incompatible cells and a diagonal water margin only', () => {
  const grid = land(8,-2)
  grid[1][1].type = 'water'
  grid[4][4].type = 'street'
  grid[5][6].cliffLevel = 1
  reconcileRelief(grid)
  for (const tile of [grid[1][1],grid[2][2],grid[4][4],grid[5][6]]) expect(tile.landLevel).toBeUndefined()
  expect(grid[3][3].landLevel).toBe(-2)
})

it('[U99034] interpolates a smooth diagonal across shared tile boundaries', () => {
  const grid = land(9)
  for (let y = 0; y < 9; y++) for (let x = 0; x <= y; x++) grid[y][x].landLevel = 2
  const middle = surfaceAt(grid,4.5,4.5)
  expect(middle).toBeGreaterThan(0)
  expect(middle).toBeLessThan(2)
  expect(surfaceAt(grid,4.5 - 1e-8,4.5)).toBeCloseTo(surfaceAt(grid,4.5 + 1e-8,4.5),6)
  expect(surfaceAt(grid,4.5,4.5 - 1e-8)).toBeCloseTo(surfaceAt(grid,4.5,4.5 + 1e-8),6)
})

it('[U99035] allows ordinary power plants on level land and rejects a slope at the far footprint edge', () => {
  for (const height of [-3,0,4]) {
    const grid = land(12,height)
    const place = () => canPlaceBuilding('powerPlant',4,4,grid,[],[],[],'player',{ mapEditMode:true })
    expect(place()).toBe(true)
    grid[5][5].landLevel = height + 1
    expect(place()).toBe(false)
    grid[5][5].landLevel = height
    grid[3][3].landLevel = 0
    expect(place()).toBe(height === 0)
  }
})

it('[U99036] preserves Dev data and absent levels through the intact schema chain', () => {
  expect(GAME_STATE_SCHEMA_VERSION).toBeGreaterThanOrEqual(30)
  expect(getMissingMigrationVersions()).toEqual([])
  for (const version of [21,22,29]) {
    const save = { schemaVersion:version,gameState:{ seed:4 },mapTileState:[[{ type:'land' }]] }
    const before = globalThis.structuredClone(save)
    const migrated = migrateLiveState(save,version,30)
    expect(save).toEqual(before)
    expect(migrated.mapTileState).toEqual(save.mapTileState)
    expect(migrated.gameState).toMatchObject({ seed:4,mapLandFlattening:100 })
  }
})

it('[U99037] refuses colliding preview settings and tile-only preview saves', () => {
  for (const version of [21,22]) {
    expect(() => migrateLiveState({ gameState:{ mapLandFlattening:0 } },version,30)).toThrow(/preview/)
    expect(() => migrateLiveState({ gameState:{},mapTileState:[[{ landLevel:-1 }]] },version,30)).toThrow(/preview/)
  }
})

it('[U99038] snaps adjoining baked tiles to shared pixel boundaries at fractional scroll and density', () => {
  const grid = land(4,2)
  const canvas = vi.spyOn(document,'createElement').mockImplementation(() => ({
    getContext: () => ({
      createImageData: (w,h) => ({ data:new Uint8ClampedArray(w * h * 4) }),
      putImageData() {}
    })
  }))
  try {
    prepareRelief(grid,true,undefined,undefined,1.3)
    const draws = []
    const ctx = {
      imageSmoothingEnabled:true,
      getTransform: () => ({ a:1.3,d:1.3,b:0,c:0,e:0.2,f:0.6 }),
      drawImage: (_,x,y,w,h) => draws.push({ x,y,w,h })
    }
    const prepared = canvas.mock.calls.length
    drawRelief(ctx,grid,{ x:0.7,y:0.9 },1,1,3,3)
    expect(draws).toHaveLength(4)
    expect(draws[0].x + draws[0].w).toBeCloseTo(draws[1].x,10)
    expect(draws[0].y + draws[0].h).toBeCloseTo(draws[2].y,10)
    expect(ctx.imageSmoothingEnabled).toBe(true)
    expect(canvas).toHaveBeenCalledTimes(prepared)
  } finally {
    canvas.mockRestore()
  }
})

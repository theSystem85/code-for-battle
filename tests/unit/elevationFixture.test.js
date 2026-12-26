import { expect, it, vi } from 'vitest'
import '../setup.js'
import { gameState } from '../../src/gameState.js'
import { generateMap } from '../../src/gameSetup.js'
import { ordinary, touchesWater, slopeMask, flattening, NEW_MAP_LAND_FLATTENING, newMapFlattening } from '../../src/game/landRelief.js'
import { canPlaceBuilding } from '../../src/validation/buildingPlacement.js'
import { migrateLiveState } from '../../src/gameStateMigrations.js'
vi.mock('../../src/rendering.js', () => ({ preloadTileTextures: vi.fn() }))

function generate(seed,flat) {
  const grid = []
  Object.assign(gameState,{ mapLandFlattening:flat, mapRiver:true, mapCenterLake:true, mapShoreNorth:true, mapShoreWest:true, mapShoreSouth:true, mapShoreEast:true })
  generateMap(seed,grid,96,96)
  return grid
}

it('[U11284] keeps legacy unspecified maps flat and deterministic while scaling both relief signs', () => {
  for (const seed of [212,7,301]) {
    const grid = generate(seed,0)
    const signature = tiles => tiles.map(row => row.map(t => [t.type,t.landLevel,t.cliffLevel,t.ore].join(':')).join(',')).join('/')
    expect(signature(generate(seed,0))).toEqual(signature(grid))
    expect(signature(generate(seed,100))).toEqual(signature(generate(seed,undefined)))
    const count = tiles => tiles.flat().filter(t => t.landLevel).length
    const middle = count(generate(seed,50))
    expect(count(grid)).toBeGreaterThan(middle)
    expect(middle).toBeGreaterThan(0)
    expect(count(generate(seed,100))).toBe(0)
    expect(grid.flat().some(t => t.landLevel === 1)).toBe(true)
    expect(grid.flat().some(t => t.landLevel === -1)).toBe(true)
    for (const [y,row] of grid.entries()) for (const [x,t] of row.entries()) {
      if (t.landLevel) expect(ordinary(t) && !touchesWater(grid,x,y)).toBe(true)
    }
  }
})

it('[U11285] allows civilian plateau interiors and rejects their edges and mixed footprints', () => {
  for (const z of [-1,1]) {
    const grid = Array.from({ length:8 },() => Array.from({ length:8 },() => ({ type:'land', landLevel:z })))
    const place = x => canPlaceBuilding('powerPlant',x,2,grid,[],[],[],'player1',{ mapEditMode:true })
    expect(place(2)).toBe(true)
    expect(place(0)).toBe(false)
    grid[2][3].landLevel = -z
    expect(slopeMask(grid,2,2)).not.toBe(0)
    expect(place(2)).toBe(false)
  }
})

it('[U11286] defaults old maps to flat without mutating saves',() => {
  const state = Object.freeze({ schemaVersion:20,gameState:Object.freeze({}) })
  expect(migrateLiveState(state,20,21)).toEqual({ schemaVersion:21,gameState:{ mapLandFlattening:100 } })
  expect([null,undefined,'bad',101,-1,'50'].map(flattening)).toEqual([100,100,100,100,0,50])
})

it('[U15251] applies 70 percent only to a new map without overriding saved settings', () => {
  expect(NEW_MAP_LAND_FLATTENING).toBe(70)
  expect(newMapFlattening(null)).toBe(70)
  expect(newMapFlattening('100')).toBe(100)
  expect(newMapFlattening('25')).toBe(25)
  expect(flattening(undefined)).toBe(100)
  const grid = generate(212, NEW_MAP_LAND_FLATTENING)
  expect(grid.flat().some(tile => tile.landLevel)).toBe(true)
  expect(generate(212, 100).flat().some(tile => tile.landLevel)).toBe(false)
})

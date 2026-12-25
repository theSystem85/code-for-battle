import { expect, it } from 'vitest'
import { TILE_SIZE } from '../../src/config.js'
import { findPath } from '../../src/units.js'
import { createNavalClearanceCheck } from '../../src/game/navalClearance.js'
import { planOrdinarySupplyDelivery, planOrdinarySupplyClearing, ORDINARY_DELIVERY_GAP } from '../../src/game/ordinaryShipyardDeliveryPlan.js'
import { getNavalHullDimensions, getNavalPathOptions, getShipyardLaunchTile, isTileInShipyardServiceArea, isWaterPassableTile } from '../../src/utils/navalUtils.js'

function fixture() {
  const yard = { id: 'yard', type: 'shipyard', owner: 'player1', x: 12, y: 10, width: 5, height: 5, health: 100, constructionFinished: true }
  const grid = Array.from({ length: 34 }, (_, y) => Array.from({ length: 34 }, () => ({ type: y >= 12 ? 'water' : 'land', building: null, seedCrystal: false })))
  for (let y = yard.y; y < yard.y + yard.height; y++) for (let x = yard.x; x < yard.x + yard.width; x++) grid[y][x].building = yard
  return { yard, grid, owner: 'player1', units: [] }
}
function vessel(id, tile, props = {}) {
  return { id, owner: 'player1', type: 'supplyShip', isNaval: true, health: 100, tileX: tile.x, tileY: tile.y, x: tile.x * TILE_SIZE, y: tile.y * TILE_SIZE, path: [], moveTarget: null, target: null, ...props }
}
const gap = (a,b) => Math.hypot(a.x - b.x, a.y - b.y)
const gapTiles = (getNavalHullDimensions('supplyShip').length + ORDINARY_DELIVERY_GAP) / TILE_SIZE

it('[U10073] finds repeated legal distinct ordinary hull parking spots next to a real footprint', () => {
  const f = fixture()
  const spots = []
  for (let i = 0; i < 3; i++) {
    const result = planOrdinarySupplyDelivery(f)
    expect(result.status).toBe('ready')
    const { spot } = result
    expect(isWaterPassableTile(f.grid, spot.x, spot.y)).toBe(true)
    expect(isTileInShipyardServiceArea(f.yard, spot.x, spot.y, f.grid)).toBe(true)
    expect(createNavalClearanceCheck(f.grid, 'supplyShip').isSafeDestination(spot.x, spot.y)).toBe(true)
    for (const prior of spots) expect(gap(spot, prior)).toBeGreaterThanOrEqual(gapTiles)
    spots.push(spot)
    f.units.push(vessel(`s${i}`,spot))
  }
  expect(spots).toHaveLength(3)
})

it('[U10074] preserves explicit rally and gives no occupied fallback if parking is unavailable', () => {
  const f = fixture()
  expect(planOrdinarySupplyDelivery({ ...f, rallyPoint: { x: 30, y: 30 } })).toEqual({ status: 'preserve-rally' })
  expect(planOrdinarySupplyDelivery({ ...f, yard: { ...f.yard, rallyPoint: { x: 30, y: 30 } } })).toEqual({ status: 'preserve-rally' })
  for (const row of f.grid) for (const tile of row) tile.type = 'land'
  expect(planOrdinarySupplyDelivery(f)).toEqual({ status: 'blocked' })
})

it('[U10075] does not inspect foreign or unrelated position or order fields', () => {
  const f = fixture()
  const base = planOrdinarySupplyDelivery(f)
  const foreign = { owner: 'player2', get type() { throw Error('foreign type read') } }
  const other = { owner: 'player1', type: 'unrelated', get x() { throw Error('unrelated geometry read') } }
  f.units = [foreign, other]
  expect(planOrdinarySupplyDelivery(f)).toEqual(base)
  expect(planOrdinarySupplyClearing({ ...f, pathTo: () => { throw Error('not eligible') } })).toEqual([])
})

it('[U10076] offers an actual ordinary reachable route away from the slot without altering a vessel', () => {
  const f = fixture()
  const launch = getShipyardLaunchTile(f.yard,f.grid)
  const v = vessel('idle',launch)
  f.units = [v]
  Object.freeze(v)
  const plans = planOrdinarySupplyClearing({ ...f, pathTo: (unit,spot) => findPath(
    { x: unit.tileX, y: unit.tileY, owner: unit.owner, type: unit.type }, spot, f.grid, null, undefined, getNavalPathOptions(unit)) })
  expect(plans).toHaveLength(1)
  expect(plans[0].path.length).toBeGreaterThan(0)
  expect(plans[0].path.at(-1)).toMatchObject(plans[0].spot)
  expect(gap(plans[0].spot,launch)).toBeGreaterThanOrEqual(gapTiles)
  expect(v.path).toEqual([])
  expect(v.moveTarget).toBeNull()
  expect(v.x).toBe(launch.x * TILE_SIZE)
  expect(v.y).toBe(launch.y * TILE_SIZE)
})

it('[U10077] leaves explicit ordinary move orders untouched and rejects adjusted routes', () => {
  const f = fixture()
  const launch = getShipyardLaunchTile(f.yard,f.grid)
  const directed = vessel('directed',launch,{ moveTarget: { x: 27, y: 25 } })
  f.units = [directed]
  expect(planOrdinarySupplyClearing({ ...f, pathTo: () => { throw Error('explicit move') } })).toEqual([])
  expect(directed.moveTarget).toEqual({ x: 27, y: 25 })
  f.units = [vessel('idle',launch)]
  expect(planOrdinarySupplyClearing({ ...f, pathTo: () => [launch, { x: 0, y: 0 }] })).toEqual([])
  expect(planOrdinarySupplyClearing({ ...f, rallyPoint: { x: 1, y: 1 }, pathTo: () => { throw Error('rally') } })).toEqual([])
})

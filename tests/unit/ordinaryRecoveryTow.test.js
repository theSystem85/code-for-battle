import { describe, expect, it } from 'vitest'
import { addFixedOccupancy, addMovableOccupancy, movableOccupancyCount } from '../../src/game/occupancyTags.js'
import { updateWreckPositionFromTank, releaseWreckAssignment } from '../../src/game/unitWreckManager.js'
import { getOrdinaryTowAnchorFractions, getTowStrapGeometry } from '../../src/rendering/towStrapVisual.js'

const TILE = 32
const centerTile = coordinate => Math.floor((coordinate + TILE / 2) / TILE)
const gap = (tank, wreck) => Math.hypot(wreck.x - tank.x, wreck.y - tank.y)
const countMovable = map => map.reduce((total, row) => total + row.reduce((sum, cell) => sum + movableOccupancyCount(cell), 0), 0)

function fixture(direction = 0, x = 170, y = 170) {
  const map = Array.from({ length: 20 }, () => Array(20).fill(0))
  const tank = { id: 'recovery', type: 'recoveryTank', owner: 'player1', x, y, direction, tileX: centerTile(x), tileY: centerTile(y) }
  const wreck = { id: 'ordinary-wreck', owner: 'player1', unitType: 'tankerTruck', towedBy: tank.id,
    x: x - Math.cos(direction) * 25.6, y: y - Math.sin(direction) * 25.6, direction: 1.7 }
  wreck.tileX = wreck.occupancyTileX = centerTile(wreck.x)
  wreck.tileY = wreck.occupancyTileY = centerTile(wreck.y)
  const tx = centerTile(x), ty = centerTile(y)
  map[ty][tx] = addMovableOccupancy(map[ty][tx], 1)
  if (map[wreck.tileY]?.[wreck.tileX] !== undefined) map[wreck.tileY][wreck.tileX] = addMovableOccupancy(map[wreck.tileY][wreck.tileX], 1)
  return { tank, wreck, map, tx, ty }
}

describe('ordinary recovery towing clearance and attachment', () => {
  it.each([0, Math.PI, Math.PI / 2, -Math.PI / 2, Math.PI / 4, -3 * Math.PI / 4])('[U15170] maintains a real centre-based service gap and exact occupancy at heading %s', direction => {
    const { tank, wreck, map, tx, ty } = fixture(direction)
    updateWreckPositionFromTank(wreck, tank, map)
    expect(gap(tank, wreck)).toBeCloseTo(40)
    expect(wreck.x).toBeCloseTo(tank.x - 40 * Math.cos(direction))
    expect(wreck.y).toBeCloseTo(tank.y - 40 * Math.sin(direction))
    expect(wreck.direction).toBe(direction)
    expect(wreck.tileX).toBe(centerTile(wreck.x))
    expect(wreck.tileY).toBe(centerTile(wreck.y))
    expect(wreck.occupancyTileX).toBe(wreck.tileX)
    expect(wreck.occupancyTileY).toBe(wreck.tileY)
    expect(countMovable(map)).toBe(2)
    expect(movableOccupancyCount(map[ty][tx])).toBe(wreck.tileX === tx && wreck.tileY === ty ? 2 : 1)
    updateWreckPositionFromTank(wreck, tank, map) // repeated tick must not double count
    expect(gap(tank, wreck)).toBeCloseTo(40)
    expect(countMovable(map)).toBe(2)
  })

  it('[U15171] preserves compact existing spacing when additional cell has a foreign occupant or fixed blocker', () => {
    for (const addBlocker of [addFixedOccupancy, addMovableOccupancy]) {
      const { tank, wreck, map } = fixture()
      const nextTile = centerTile(tank.x - 40)
      const row = centerTile(tank.y)
      expect(nextTile).not.toBe(wreck.tileX)
      map[row][nextTile] = addBlocker(map[row][nextTile])
      const before = map[row][nextTile]
      updateWreckPositionFromTank(wreck, tank, map)
      expect(gap(tank, wreck)).toBeCloseTo(25.6)
      expect(map[row][nextTile]).toBe(before)
    }
    const { tank, wreck, map } = fixture()
    const nextTile = centerTile(tank.x - 40)
    const row = centerTile(tank.y)
    map[row + 1][nextTile] = addFixedOccupancy(map[row + 1][nextTile])
    updateWreckPositionFromTank(wreck, tank, map)
    expect(gap(tank, wreck)).toBeCloseTo(25.6)
  })

  it('[U15172] does not extend outside map boundaries or when ownership/attachment is not ordinary', () => {
    const edge = fixture(0, 30, 170)
    updateWreckPositionFromTank(edge.wreck, edge.tank, edge.map)
    expect(gap(edge.tank, edge.wreck)).toBeCloseTo(25.6)
    for (const incompatible of [{ owner: 'player2' }, { unitType: 'unknown' }, { towedBy: 'other' }]) {
      const { tank, wreck, map } = fixture()
      Object.assign(wreck, incompatible)
      const oldDirection = wreck.direction
      updateWreckPositionFromTank(wreck, tank, map)
      expect(gap(tank, wreck)).toBeCloseTo(25.6)
      expect(wreck.direction).toBe(oldDirection)
    }
  })

  it('[U15173] connects calibrated rear and front hull edges in every open pose, retaining B bow and compact fallback', () => {
    const insets = getOrdinaryTowAnchorFractions('tankerTruck')
    expect(insets).toEqual({ start: 13 / 32, end: 15.5 / 32 })
    expect(getOrdinaryTowAnchorFractions('tankerTruck')).toBe(insets)
    for (const direction of [0, Math.PI, Math.PI / 2, -Math.PI / 2, Math.PI / 4]) {
      const ux = Math.cos(direction), uy = Math.sin(direction)
      const sx = 100, sy = 100, ex = sx - 40 * ux, ey = sy - 40 * uy
      const shape = getTowStrapGeometry(sx, sy, ex, ey, TILE, insets)
      expect(shape.ax).toBeCloseTo(sx - 13 * ux)
      expect(shape.ay).toBeCloseTo(sy - 13 * uy)
      expect(shape.bx).toBeCloseTo(ex + 15.5 * ux)
      expect(shape.by).toBeCloseTo(ey + 15.5 * uy)
      expect(Math.hypot(shape.ax - shape.bx, shape.ay - shape.by)).toBeCloseTo(11.5)
      expect(Math.hypot(shape.cx - (shape.ax + shape.bx) / 2, shape.cy - (shape.ay + shape.by) / 2)).toBeGreaterThan(0)
    }
    expect(getTowStrapGeometry(0, 0, 25.6, 0, TILE, insets)).toEqual(getTowStrapGeometry(0, 0, 25.6, 0, TILE))
    expect(getOrdinaryTowAnchorFractions('unknown')).toBeNull()
  })

  it('[U15174] releases the existing ordinary attachment without moving the wreck or editing its occupancy', () => {
    const { tank, wreck, map } = fixture()
    updateWreckPositionFromTank(wreck, tank, map)
    const position = [wreck.x, wreck.y, wreck.direction, wreck.occupancyTileX, wreck.occupancyTileY]
    releaseWreckAssignment(wreck)
    expect(wreck.towedBy).toBeNull()
    expect([wreck.x, wreck.y, wreck.direction, wreck.occupancyTileX, wreck.occupancyTileY]).toEqual(position)
    expect(countMovable(map)).toBe(2)
  })
})

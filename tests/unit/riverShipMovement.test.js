import { describe, it, expect } from 'vitest'
import '../setup.js'
import { findPath } from '../../src/units.js'
import { getNavalPathOptions } from '../../src/utils/navalUtils.js'
import { updateUnitMovement } from '../../src/game/unitMovement.js'
import { setRiverRoute } from '../../src/game/riverFlow.js'
import { TILE_SIZE } from '../../src/config.js'

describe('river ship navigation', () => {
  it('[U07537] follows a winding river to its destination', () => {
    const strips = Array.from({ length: 60 }, (_, x) => {
      const center = 20 + Math.round(3 * Math.sin(x / 12))
      return { lo: center - 3, hi: center + 3 }
    })
    const grid = Array.from({ length: 40 }, (_, y) => Array.from({ length: 60 }, (_, x) => ({
      type: x < 10 || x >= 50 || (y >= strips[x].lo && y <= strips[x].hi) ? 'water' : 'land'
    })))
    setRiverRoute(grid, { across: true, strips })
    const ship = { id: 'bend', type: 'destroyer', isNaval: true, owner: 'player1', health: 100,
      x: 5 * TILE_SIZE, y: 20 * TILE_SIZE, tileX: 5, tileY: 20, direction: 0, speedModifier: 1 }
    const state = { humanPlayer: 'player1', buildings: [], units: [ship], unitWrecks: [], mapGrid: grid }
    const end = { x: 54, y: 20 }
    const path = findPath({ x: 5, y: 20, type: ship.type }, end, grid, null, undefined,
      { ...getNavalPathOptions(ship), strictDestination: true })
    expect(path.at(-1)).toEqual(end)
    ship.path = path.slice(1)
    ship.moveTarget = end
    for (let tick = 0; tick < 8000 && ship.path.length; tick++) updateUnitMovement([ship], grid, null, state, tick * 16)
    expect(ship.x / TILE_SIZE).toBeGreaterThan(52)
  })

  it('[U07538] sails an ordered ship through a narrow channel and reverses back', () => {
    const grid = Array.from({ length: 40 }, (_, y) => Array.from({ length: 60 }, (_, x) => ({ type: x < 10 || x >= 50 || (y >= 18 && y <= 22) ? 'water' : 'land' })))
    setRiverRoute(grid, { across: true, strips: Array.from({ length: 60 }, () => ({ lo: 18, hi: 22 })) })
    const ship = { id: 'ship', type: 'battleship', isNaval: true, owner: 'player1', health: 100,
      x: 5 * TILE_SIZE, y: 20 * TILE_SIZE, tileX: 5, tileY: 20, direction: 0, speedModifier: 1 }
    const state = { humanPlayer: 'player1', buildings: [], units: [ship], unitWrecks: [], mapGrid: grid }
    const setRoute = (x) => {
      const start = { x: ship.tileX, y: ship.tileY, type: ship.type }
      const end = { x, y: 20 }
      const path = findPath(start, end, grid, null, undefined, { ...getNavalPathOptions(ship), strictDestination: true })
      expect(path.at(-1)).toEqual(end)
      ship.path = path.slice(1)
      ship.moveTarget = end
    }
    setRoute(35)
    for (let tick = 0; tick < 5000 && ship.path.length; tick++) updateUnitMovement([ship], grid, null, state, tick * 16)
    expect(ship.x / TILE_SIZE).toBeGreaterThan(34)
    setRoute(15)
    for (let tick = 0; tick < 5000 && ship.path.length; tick++) updateUnitMovement([ship], grid, null, state, 100000 + tick * 16)
    expect(ship.x / TILE_SIZE).toBeLessThan(16)
    expect(Math.cos(ship.direction)).toBeGreaterThan(0.9)
  })
})

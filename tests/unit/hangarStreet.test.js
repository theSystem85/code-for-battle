import { describe, expect, it } from 'vitest'
import '../../src/main.js'
import { createBuilding, placeBuilding } from '../../src/buildings.js'
import { findPathForOwner } from '../../src/units.js'
import { hangarExitPosition } from '../../src/game/factoryExit.js'
import { ensureAirstripOperations } from '../../src/utils/airstripUtils.js'
import { planHangarStreet } from '../../src/planning/hangarStreet.js'

describe('Hangar street planning', () => {
  it('[U07444] plans a continuous paved taxi route from the F-22 rollout tile to a real Airstrip parking bay', () => {
    const humanPlayer = 'player1'
    const mapGrid = Array.from({ length: 28 }, () => Array.from({ length: 40 }, () => ({ type: 'land' })))
    const hangar = { ...createBuilding('planeFactory', 10, 5), owner: humanPlayer }
    const strip = { ...createBuilding('airstrip', 20, 10), owner: humanPlayer }
    placeBuilding(strip, mapGrid, null)
    placeBuilding(hangar, mapGrid, null)
    mapGrid[8][11].type = 'water'
    const state = { mapGrid, buildings: [hangar, strip], humanPlayer }
    const plan = planHangarStreet(state, hangar)
    expect(plan.status).toBe('buildable')
    const start = hangarExitPosition(hangar, 40, 28)
    expect(plan.tiles[0]).toEqual(start)
    for (const tile of plan.tiles) {
      expect(mapGrid[tile.y][tile.x].type).toBe('land')
      placeBuilding(createBuilding('street', tile.x, tile.y), mapGrid, null)
    }
    ensureAirstripOperations(strip)
    expect(strip.f22ParkingSpots.some(spot =>
      findPathForOwner(start, spot, mapGrid, null, humanPlayer, {
        streetOnly: true, strictDestination: true, cardinalOnly: true
      }).length > 0
    )).toBe(true)
    expect(planHangarStreet(state, hangar).status).toBe('connected')
  })
})

import { TILE_SIZE } from '../../src/config.js'
import { buildOccupancyMap, createUnit } from '../../src/units.js'
import { updateUnitMovement } from '../../src/game/unitMovement.js'
import { handleMovementCommand } from '../../src/input/unitCommands/movementCommands.js'
import { gameState } from '../../src/gameState.js'
import { initSpatialQuadtree, rebuildSpatialQuadtree } from '../../src/game/spatialQuadtree.js'

export function travel(x = 32, y = 20, redirect = false) {
  const grid = Array.from({ length: 48 }, () => Array.from({ length: 48 }, () => ({ type: 'water' })))
  const owner = 'player1'
  const ship = createUnit({ owner, type: 'shipyard' }, 'supplyShip', 10, 20, { id: 'ordinary' })
  ship.direction = redirect ? 0 : Math.PI
  const units = [ship]
  const occupancy = buildOccupancyMap(units, grid)
  const state = {
    humanPlayer: owner,
    units,
    mapGrid: grid,
    occupancyMap: occupancy,
    buildings: [],
    unitWrecks: []
  }
  Object.assign(gameState, state)
  initSpatialQuadtree(48 * TILE_SIZE, 48 * TILE_SIZE)
  const order = (tx, ty) => handleMovementCommand({}, units, (tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE, grid)
  if (redirect) order(40, 20)
  else order(x, y)
  if (!ship.path.length) throw Error('missing path')
  ship.lastPathCalcTime = 1
  let dodges = 0,
    steps = 0
  for (; steps < 4000 && ship.path.length; steps++) {
    state.simulationTime = (steps * 1000) / 60
    rebuildSpatialQuadtree(units)
    if (redirect && steps === 240) {
      if (ship.x % TILE_SIZE === 0) throw Error('Expected a fractional departure position')
      order(x, y)
    }
    updateUnitMovement(units, grid, occupancy, state, state.simulationTime)
    if (ship.isDodging) dodges++
    if (
      ship.tileX !== Math.floor(ship.x / TILE_SIZE + 0.5) ||
      ship.tileY !== Math.floor(ship.y / TILE_SIZE + 0.5)
    )
      throw Error('center mismatch')
  }
  return { dodges, steps, x: ship.tileX, y: ship.tileY }
}

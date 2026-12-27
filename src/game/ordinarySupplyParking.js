import { TILE_SIZE } from '../config.js'
import { findPath } from '../units.js'
import { getNavalHullDimensions, getNavalPathOptions, isWaterPassableTile } from '../utils/navalUtils.js'
import { normalizeServiceOwner } from './serviceUnitIndex.js'
import {
  planOrdinarySupplyClearing,
  planOrdinarySupplyDelivery,
  ORDINARY_DELIVERY_GAP
} from './ordinaryShipyardDeliveryPlan.js'

// Snapshot physical obstacles only at production events. The planner already
// checks live friendly supply hulls. Their destinations reserve parking until
// arrival or cancellation, with no separate reservation lifetime to persist.
function scene(state, units) {
  const owner = state.humanPlayer
  const grid = state.mapGrid
  const radius = getNavalHullDimensions('supplyShip').length / 2
  const obstacles = []
  for (const unit of units) {
    if (unit.health <= 0 || unit.embarkedOnId || (unit.isAirUnit && unit.flightState !== 'grounded')) continue
    if (unit.type === 'supplyShip' && normalizeServiceOwner(unit.owner) === normalizeServiceOwner(owner)) {
      if (unit.moveTarget && unit.path?.length) {
        obstacles.push({
          x: unit.moveTarget.x * TILE_SIZE,
          y: unit.moveTarget.y * TILE_SIZE,
          radius: radius + ORDINARY_DELIVERY_GAP,
          unit
        })
      }
      obstacles.push({ x: unit.x, y: unit.y, radius, unit })
      continue
    }
    obstacles.push({
      x: unit.x,
      y: unit.y,
      radius: unit.isNaval ? getNavalHullDimensions(unit.type).length / 2 : TILE_SIZE
    })
  }
  for (const wreck of state.unitWrecks || []) {
    if (wreck.health > 0) obstacles.push({ x: wreck.x, y: wreck.y, radius: TILE_SIZE })
  }
  function clearAt(tileX, tileY, mover) {
    const x = tileX * TILE_SIZE
    const y = tileY * TILE_SIZE
    // Identical half-tile center offsets cancel in the distance.
    return !obstacles.some(
      (o) => (!mover || mover !== o.unit) && Math.hypot(x - o.x, y - o.y) < radius + o.radius
    )
  }
  function free(tile, mover) {
    // A ship can fit along a narrow river without room to spawn at an
    // arbitrary heading. Require water across the entire turning circle.
    const reach = Math.ceil(radius / TILE_SIZE)
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const distance = Math.hypot(Math.max(0, Math.abs(dx) - 0.5), Math.max(0, Math.abs(dy) - 0.5))
        if (distance * TILE_SIZE < radius && !isWaterPassableTile(grid, tile.x + dx, tile.y + dy))
          return false
      }
    }
    return clearAt(tile.x, tile.y, mover)
  }
  return { owner, grid, units, free, clearAt }
}

export function reserveSupplySpot(state, yard, units) {
  const context = scene(state, units)
  return planOrdinarySupplyDelivery({ ...context, yard, accept: (tile) => context.free(tile) }).spot
}

export function clearSupplyLaunch(state, yard, units) {
  const context = scene(state, units)
  const { grid } = context
  const movers = new Map()
  function pathTo(unit, tile) {
    if (unit.currentCommand || unit.commandQueue?.length || unit.isDodging || !context.free(tile, unit))
      return null
    movers.set(unit.id, unit)
    const start = {
      x: Math.floor(unit.x / TILE_SIZE + 0.5),
      y: Math.floor(unit.y / TILE_SIZE + 0.5),
      type: unit.type
    }
    return findPath(start, tile, grid, state.occupancyMap, undefined, {
      ...getNavalPathOptions(unit),
      strictDestination: true,
      tileFilter: (x, y) => context.clearAt(x, y, unit)
    })
  }
  for (const plan of planOrdinarySupplyClearing({ ...context, yard, pathTo })) {
    const unit = movers.get(plan.id)
    unit.path = plan.path
    unit.moveTarget = plan.spot
    unit.movePatienceResetRequested = true
  }
}

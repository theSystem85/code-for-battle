import { isCrewlessOffline } from './crewlessRetrofits.js'
import { getQuadcopterRechargeSite, isQuadcopterRechargeSite } from './quadcopterRecharge.js'
import { TILE_SIZE } from '../config.js'
import { findPathForOwner } from '../units.js'
import { hasBlockingBuilding } from '../utils/buildingPassability.js'
import { isQuadcopterType } from '../production/aircraftProductionRules.js'
import { normalizeServiceOwner } from './serviceUnitIndex.js'
import { getSimulationTime } from './time.js'

export const QUAD_RECOVERY_CAPACITY = 5
const CARDINAL = [[0, -1], [1, 0], [0, 1], [-1, 0]]
const tileCoord = px => Math.floor((px + TILE_SIZE / 2) / TILE_SIZE)
const sameOwner = (a, b) => Boolean(a && b && normalizeServiceOwner(a) === normalizeServiceOwner(b))

function canOperate(tank) {
  return tank?.type === 'recoveryTank' && tank.health > 0 && !isCrewlessOffline(tank) && !tank.crewlessRetrofit &&
    !tank.factoryExit && !tank.embarkedOnId &&
    !tank.transportTransfer && !tank.towedUnit && !tank.towedWreck && !tank.recoveryTask &&
    (!tank.crew || (tank.crew.commander && tank.crew.loader))
}

export function canPickUpQuadcopter(tank, drone) {
  return canOperate(tank) && (tank.quadRecoveryCargo?.length || 0) < QUAD_RECOVERY_CAPACITY &&
    isQuadcopterType(drone?.type) && drone.health > 0 && sameOwner(tank.owner, drone.owner) &&
    drone.flightState === 'grounded' && drone.quadcopterBattery === 0 && !drone.embarkedOnId
}

export function canDeliverQuadcopters(tank, building) {
  return canOperate(tank) && tank.quadRecoveryCargo?.length > 0 && isQuadcopterRechargeSite(building, tank.owner)
}

function eachSiteTile(building, visit) {
  const { x, y, width, height } = building
  for (let dy = -1; dy <= height; dy++) {
    for (let dx = -1; dx <= width; dx++) {
      if ((dx === -1 || dx === width) === (dy === -1 || dy === height)) continue
      if (visit(x + dx, y + dy)) return true
    }
  }
  return false
}

function isLegalTile(x, y, context) {
  const tile = context.mapGrid?.[y]?.[x]
  if (!tile || tile.type === 'water' || tile.type === 'rock' || tile.seedCrystal || hasBlockingBuilding(tile)) return false
  if (context.occupancyMap?.[y]?.[x] > 0) return false
  return true
}

function isOccupiedGroundTile(context, x, y) {
  return context.units.some(unit => unit.health > 0 && !unit.embarkedOnId &&
    (!unit.isAirUnit || unit.flightState === 'grounded') && tileCoord(unit.x) === x && tileCoord(unit.y) === y)
}

function placeDrone(drone, x, y) {
  drone.x = x * TILE_SIZE
  drone.y = y * TILE_SIZE
  drone.tileX = x
  drone.tileY = y
}

function unloadAt(drone, x, y) {
  placeDrone(drone, x, y)
  drone.quadcopterLandingMs = 0
  drone.embarkedOnId = null
  drone.quadRecoveryCarrierId = null
}

function approach(tank, target, type, context) {
  const from = { x: tileCoord(tank.x), y: tileCoord(tank.y) }
  let best = null
  const visit = (x, y) => {
    if (x === from.x && y === from.y) {
      best = { x, y, path: [] }
      return true
    }
    if (!isLegalTile(x, y, context)) return false
    const path = findPathForOwner(from, { x, y }, context.mapGrid, context.occupancyMap, tank.owner, { requireExact: true })
    const last = path?.at(-1)
    if (last?.x === x && last?.y === y && (!best || path.length - 1 < best.path.length)) best = { x, y, path: path.slice(1) }
    return false
  }
  if (type === 'pickup') {
    for (const [dx, dy] of CARDINAL) if (visit(tileCoord(target.x) + dx, tileCoord(target.y) + dy)) break
  } else {
    eachSiteTile(target, visit)
  }
  return best
}

// FEAT-7d7409d693774203b0d356b3e27a9cf7: shared by direct map clicks, authoritative map actions and replay.
export function orderQuadcopterRecovery(tank, target, type, context) {
  if (type === 'pickup' ? !canPickUpQuadcopter(tank, target) : !canDeliverQuadcopters(tank, target)) return false
  const plan = approach(tank, target, type, context)
  if (!plan) return false
  tank.quadRecoveryOrder = { type, targetId: target.id, owner: tank.owner, x: plan.x, y: plan.y, retryAt: 0 }
  if (type === 'deliver') { tank.quadRecoveryOrder.siteX = target.x; tank.quadRecoveryOrder.siteY = target.y }
  tank.path = plan.path
  tank.moveTarget = plan.path.length ? { x: plan.x, y: plan.y } : null
  tank.target = tank.guardTarget = tank.guardTargets = tank.patrol = tank.currentCommand = null
  tank.guardMode = false
  tank.commandQueue = []
  tank.repairTarget = tank.repairTargetUnit = tank.repairData = null
  tank.repairStarted = false
  return true
}

export function cancelQuadcopterRecovery(tank) {
  if (!tank?.quadRecoveryOrder) return false
  tank.quadRecoveryOrder = null
  return true
}

export function tickQuadcopterRecovery(tank, context, byId) {
  const cargo = tank.quadRecoveryCargo
  if (cargo) {
    for (let i = cargo.length - 1; i >= 0; i--) {
      const drone = byId.get(cargo[i])
      if (!drone || drone.health <= 0 || !sameOwner(drone.owner, tank.owner) || drone.quadRecoveryCarrierId !== tank.id) cargo.splice(i, 1)
    }
  }
  const order = tank.quadRecoveryOrder
  if (!order) return false
  const target = order.type === 'pickup' ? byId.get(order.targetId) : context.mapGrid[order.siteY]?.[order.siteX]?.building
  const valid = target?.id === order.targetId && sameOwner(order.owner, tank.owner) &&
    (order.type === 'pickup' ? canPickUpQuadcopter(tank, target) : canDeliverQuadcopters(tank, target))
  if (!valid) {
    tank.path = []
    tank.moveTarget = null
    cancelQuadcopterRecovery(tank)
    return false
  }
  const now = getSimulationTime(context.state)
  if (tileCoord(tank.x) !== order.x || tileCoord(tank.y) !== order.y) {
    if (!tank.path?.length && now >= order.retryAt) {
      const plan = approach(tank, target, order.type, context)
      if (!plan) {
        cancelQuadcopterRecovery(tank)
        return false
      }
      Object.assign(order, { x: plan.x, y: plan.y, retryAt: now + 500 })
      tank.path = plan.path
      tank.moveTarget = { x: plan.x, y: plan.y }
    }
    return true
  }
  const isAdjacent = order.type === 'pickup'
    ? Math.abs(order.x - tileCoord(target.x)) + Math.abs(order.y - tileCoord(target.y)) === 1
    : eachSiteTile(target, (x, y) => x === order.x && y === order.y)
  if (!isAdjacent) {
    cancelQuadcopterRecovery(tank)
    return false
  }
  tank.path = []
  tank.moveTarget = null
  if (order.type === 'pickup') {
    target.quadRecoveryCarrierId = tank.id
    target.embarkedOnId = tank.id
    target.selected = false
    const selectionIndex = context.selectedUnits?.indexOf(target) ?? -1
    if (selectionIndex >= 0) context.selectedUnits.splice(selectionIndex, 1)
    target.path = []
    target.moveTarget = target.scoutSupplyOrder = target.quadcopterStrikeOrder = null
    placeDrone(target, tileCoord(tank.x), tileCoord(tank.y))
    tank.quadRecoveryCargo ||= []
    tank.quadRecoveryCargo.push(target.id)
    cancelQuadcopterRecovery(tank)
    return true
  }
  if (now < order.retryAt) return true
  order.retryAt = now + 500
  eachSiteTile(target, (x, y) => {
    if (!isLegalTile(x, y, context) || !getQuadcopterRechargeSite(context.mapGrid, x, y, tank.owner, target.id) ||
        isOccupiedGroundTile(context, x, y)) return false
    const drone = byId.get(cargo.shift())
    unloadAt(drone, x, y)
    return !cargo.length
  })
  if (!cargo.length) cancelQuadcopterRecovery(tank)
  return true
}

// Carried drones share the regular embarked visibility/targeting policy. A lost
// carrier drops them at the nearest legal free ground tile, without recharging.
export function updateCarriedQuadcopter(drone, byId, context) {
  const tank = byId.get(drone.quadRecoveryCarrierId)
  if (tank?.type === 'recoveryTank' && tank.health > 0 && sameOwner(tank.owner, drone.owner) &&
    tank.quadRecoveryCargo?.includes(drone.id)) {
    placeDrone(drone, tileCoord(tank.x), tileCoord(tank.y))
    return true
  }
  const ox = tileCoord(tank?.x ?? drone.x), oy = tileCoord(tank?.y ?? drone.y)
  for (let d = 0; d <= 8; d++) {
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.abs(dx) + Math.abs(dy) !== d || !isLegalTile(ox + dx, oy + dy, context) || isOccupiedGroundTile(context, ox + dx, oy + dy)) continue
        unloadAt(drone, ox + dx, oy + dy)
        return true
      }
    }
  }
  // No safe tile on this part of the map: remove stranded cargo with the carrier.
  drone.quadRecoveryCarrierId = drone.embarkedOnId = null
  drone.health = 0
  return true
}

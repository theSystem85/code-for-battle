import { findQuadcopterShore, isQuadcopterLandingPoint, reserveQuadcopterShore } from './quadcopterShore.js'
import { getQuadcopterRechargeSite, rechargeGroundedQuadcopter } from './quadcopterRecharge.js'
import { advanceQuadcopterLanding, beginQuadcopterLanding, canOrderQuadcopter, canQuadcopterFly, clearQuadcopterOrders, getQuadcopterBattery, spendQuadcopterTravel } from './quadcopterBattery.js'
import { completeWaitAttackApproach, updateQuadcopterWaitAttackGround } from './quadcopterWaitAttack.js'
import { getSimulationTime } from './time.js'
import { updateUnitSpeedModifier } from '../utils.js'
import { TILE_SIZE } from '../config.js'
import { normalizeServiceOwner } from './serviceUnitIndex.js'
import { areAllied } from './diplomacy.js'
import { isAircraftProducer } from '../production/aircraftProduction.js'

export const SCOUT_FUEL_CAPACITY = 700
export const SCOUT_AMMO_CAPACITY = 60
export const SCOUT_SUPPLY_ACTIONS = Object.freeze({ scoutFuelUnit: 'fuel', scoutAmmoUnit: 'ammo' })
const SUPPLY_RADIUS = TILE_SIZE * 1.5

function getSupplyFields(target, service) {
  if (service === 'fuel') return FUEL_FIELDS
  if (service === 'ammo') return Number.isFinite(target.maxRocketAmmo) ? ROCKET_FIELDS : AMMO_FIELDS
  return null
}

const FUEL_FIELDS = { stock: 'supplyFuel', value: 'gas', capacity: 'maxGas', rate: 0.35 }
const AMMO_FIELDS = { stock: 'supplyAmmo', value: 'ammunition', capacity: 'maxAmmunition', rate: 0.03 }
const ROCKET_FIELDS = { stock: 'supplyAmmo', value: 'rocketAmmo', capacity: 'maxRocketAmmo', rate: 0.03 }

export function canScoutSupply(unit, target, service, state) {
  if (unit?.type !== 'supplyQuadcopter' || !(unit.health > 0) || !canOrderQuadcopter(unit) || !(target?.health > 0) || target.id === unit.id ||
      target.isBuilding || target.embarkedOnId || target.transportTransfer || target.factoryExit ||
      !target.owner || (normalizeServiceOwner(unit.owner) !== normalizeServiceOwner(target.owner) && !areAllied(state, unit.owner, target.owner))) return false
  const fields = getSupplyFields(target, service)
  return Boolean(fields && unit[fields.stock] > 0 && Number.isFinite(target[fields.value]) &&
    Number.isFinite(target[fields.capacity]) && target[fields.value] < target[fields.capacity])
}

// FEAT-1cd54ae1f99b4359ab7f2c23bc5641f4: same order path for local, host and replay.
export function orderScoutSupply(unit, target, service, state) {
  if (!canScoutSupply(unit, target, service, state)) return false
  unit.scoutSupplyOrder = { targetId: target.id, service }
  unit.quadcopterRechargeOrder = null
  unit.moveTarget = null
  unit.path = []
  unit.target = null
  unit.guardTarget = null
  unit.guardTargets = null
  unit.commandQueue = []
  unit.currentCommand = null
  unit.patrol = null
  return true
}

export function canQuadcopterStrikeTarget(unit, target, state) {
  return unit?.type === 'strikeQuadcopter' && unit.health > 0 && target?.health > 0 &&
    !target.isBuilding && !target.isNaval && !target.isAirUnit && !target.factoryExit &&
    !target.embarkedOnId && !target.transportTransfer && target.owner &&
    normalizeServiceOwner(unit.owner) !== normalizeServiceOwner(target.owner) &&
    !areAllied(state, unit.owner, target.owner) && Number.isFinite(target.tileX) && Number.isFinite(target.tileY)
}

export function canQuadcopterStrike(unit, target, state) {
  return canQuadcopterStrikeTarget(unit, target, state) && canOrderQuadcopter(unit)
}

export function orderQuadcopterStrike(unit, target, state) {
  if (!canQuadcopterStrike(unit, target, state)) return false
  unit.quadcopterWaitAttack = null
  unit.quadcopterStrikeOrder = target.id
  unit.quadcopterRechargeOrder = null
  unit.moveTarget = null
  unit.target = null
  unit.path = []
  unit.patrol = null
  return true
}

function updateArcadeStrike(unit, target, state, deltaMs, mapGrid) {
  if (!canQuadcopterStrike(unit, target, state)) {
    unit.quadcopterStrikeOrder = null
    return
  }
  if (!flyTowards(unit, target.x, target.y, deltaMs, mapGrid)) return
  unit.quadcopterStrikeOrder = null
  unit.health = 0
  const maxHealth = Math.max(1, target.maxHealth || target.health)
  target.health = Math.max(0, target.health - Math.round(maxHealth * 0.9))
  if (target.crew && typeof target.crew === 'object') {
    for (const role of Object.keys(target.crew)) {
      if (typeof target.crew[role] === 'boolean') target.crew[role] = false
    }
  }
  updateUnitSpeedModifier(target)
  target.lastAttacker = unit
  const now = getSimulationTime(state)
  unit.lastDamageTime = target.lastDamageTime = now
  if (state.explosions) state.explosions.push({
    x: target.x + TILE_SIZE / 2, y: target.y + TILE_SIZE / 2,
    maxRadius: TILE_SIZE * 0.6, startTime: now, duration: 350
  })
}

function flyTowards(unit, x, y, deltaMs, mapGrid, diverting = false) {
  const dx = x - unit.x
  const dy = y - unit.y
  const distance = Math.hypot(dx, dy)
  if (distance === 0) return true
  unit.direction = Math.atan2(dy, dx)
  const battery = getQuadcopterBattery(unit)
  const travelled = Math.min(distance, unit.speed * deltaMs * 0.06, battery)
  const nextX = travelled === distance ? x : unit.x + dx * travelled / distance
  const nextY = travelled === distance ? y : unit.y + dy * travelled / distance
  if (!diverting) {
    const shore = reserveQuadcopterShore(unit, mapGrid, nextX, nextY, battery, travelled)
    if (shore) {
      clearQuadcopterOrders(unit)
      unit.quadcopterDiversion = shore
      return false
    }
  }
  unit.x = nextX
  unit.y = nextY
  unit.tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  unit.tileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  spendQuadcopterTravel(unit, travelled)
  return travelled === distance && canQuadcopterFly(unit)
}

function updateSupply(unit, recipient, service, state, deltaMs, mapGrid) {
  if (!canScoutSupply(unit, recipient, service, state)) {
    unit.scoutSupplyOrder = null
    return
  }
  if (Math.hypot(recipient.x - unit.x, recipient.y - unit.y) > SUPPLY_RADIUS) {
    flyTowards(unit, recipient.x, recipient.y, deltaMs, mapGrid)
    return
  }
  const fields = getSupplyFields(recipient, service)
  const amount = Math.min(unit[fields.stock], recipient[fields.capacity] - recipient[fields.value], deltaMs * fields.rate)
  unit[fields.stock] -= amount
  recipient[fields.value] += amount
  if (service === 'fuel') {
    recipient.outOfGasPlayed = false
    recipient.needsEmergencyFuel = false
  } else if (recipient.rocketAmmo >= 1) {
    recipient.apacheAmmoEmpty = false
  }
  if (unit[fields.stock] <= 0 || recipient[fields.value] >= recipient[fields.capacity]) unit.scoutSupplyOrder = null
}

// Deliberately uses the RTS simulation's existing tile moveTarget; no ground path or occupancy.
export function updateScoutQuadcopter(unit, mapGrid, deltaMs, unitsById, state) {
  const width = mapGrid[0]?.length
  if (!width || deltaMs <= 0 || unit.quadRecoveryCarrierId) return
  if (!canQuadcopterFly(unit)) {
    const holdingWaitAttack = unit.quadcopterWaitAttack && unit.type === 'strikeQuadcopter'
    if (!holdingWaitAttack && (unit.moveTarget || unit.currentCommand || unit.scoutSupplyOrder || unit.quadcopterStrikeOrder)) {
      clearQuadcopterOrders(unit)
    }
    if (holdingWaitAttack) updateQuadcopterWaitAttackGround(unit, mapGrid, deltaMs, state)
    if (unit.flightState === 'landing') advanceQuadcopterLanding(unit, deltaMs)
    if (unit.flightState === 'grounded') rechargeGroundedQuadcopter(unit, mapGrid, deltaMs)
    return
  }
  if (unit.quadcopterDiversion) {
    let shore = unit.quadcopterDiversion
    if (!isQuadcopterLandingPoint(mapGrid, shore.x, shore.y)) {
      shore = findQuadcopterShore(mapGrid, unit.x, unit.y, getQuadcopterBattery(unit))
      unit.quadcopterDiversion = shore
    }
    if (!shore || flyTowards(unit, shore.x, shore.y, deltaMs, mapGrid, true)) {
      unit.quadcopterBattery = 0
      beginQuadcopterLanding(unit)
    }
    return
  }
  const dock = unit.quadcopterRechargeOrder
  if (dock) {
    if (state?.occupancyMap?.[dock.y]?.[dock.x] > 0 || !getQuadcopterRechargeSite(mapGrid, dock.x, dock.y, unit.owner, dock.siteId)) {
      unit.quadcopterRechargeOrder = null
    } else if (flyTowards(unit, dock.x * TILE_SIZE, dock.y * TILE_SIZE, deltaMs, mapGrid)) {
      beginQuadcopterLanding(unit)
    }
    return
  }
  if (unit.quadcopterStrikeOrder) {
    updateArcadeStrike(unit, unitsById.get(unit.quadcopterStrikeOrder), state, deltaMs, mapGrid)
    return
  }
  if (unit.scoutSupplyOrder) {
    updateSupply(unit, unitsById.get(unit.scoutSupplyOrder.targetId), unit.scoutSupplyOrder.service, state, deltaMs, mapGrid)
    return
  }
  const target = unit.moveTarget
  if (target) {
    if (!Number.isFinite(target.x) || !Number.isFinite(target.y)) {
      unit.moveTarget = null
      return
    }
    const x = Math.max(0, Math.min(width - 1, target.x)) * TILE_SIZE
    const y = Math.max(0, Math.min(mapGrid.length - 1, target.y)) * TILE_SIZE
    const arrived = flyTowards(unit, x, y, deltaMs, mapGrid)
    if (arrived) {
      unit.moveTarget = null
      if (unit.quadcopterWaitAttack?.phase === 'approach') completeWaitAttackApproach(unit, mapGrid, state)
    }
    return
  }
  if (unit.quadcopterWaitAttack?.phase === 'approach') {
    const order = unit.quadcopterWaitAttack
    unit.moveTarget = { x: order.tileX, y: order.tileY }
    return
  }
  // An idle scout recharges only over its own completed factory footprint.
  if (unit.type !== 'supplyQuadcopter') return
  if (unit.supplyFuel >= unit.maxSupplyFuel && unit.supplyAmmo >= unit.maxSupplyAmmo) return
  const tile = mapGrid[unit.tileY]?.[unit.tileX]
  if (tile?.building && isAircraftProducer(tile.building, unit.type, unit.owner)) {
    unit.supplyFuel = Math.min(unit.maxSupplyFuel, unit.supplyFuel + deltaMs * 0.35)
    unit.supplyAmmo = Math.min(unit.maxSupplyAmmo, unit.supplyAmmo + deltaMs * 0.03)
  }
}

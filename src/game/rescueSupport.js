// TODO: FEAT-a01662e901494939b64e1253646f4d20 — fictional crew-resource support.
import { planServiceAssignments } from './serviceTaskAllocation.js'
import { TILE_SIZE } from '../config.js'
import { isCommandPerkActive } from '../perks/perkState.js'
import { addMovableOccupancy, hasFixedOccupancy, hasMovableOccupancy, movableOccupancyCount } from './occupancyTags.js'
import { hasBlockingBuilding } from '../utils/buildingPassability.js'
import { getHospitalLandingCenter } from '../utils/hospitalLandingUtils.js'
import { isHelipadAvailableForUnit } from '../utils/helipadUtils.js'
import { isLocalRescueFacilityScope, isRescueFacility, getRescueFacilityCenter } from './rescueFacilityUtils.js'
import { startWorkshopRepair, advanceWorkshopRepair, finishOrdinaryRepair } from './serviceRepairAccounting.js'

export const RESCUE_HELICOPTER = 'rescueHelicopter'
export const RESCUE_AUTO_PERK = 'cc.unit.do.service'
export const RESCUE_SERVICE_MS = 1000
const FLIGHT_LIFT = 32
const AUTO_SCAN_MS = 1000
const NEIGHBORS = [[0,-1],[-1,0],[1,0],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]]
const sameOwner = (a, b) => (a === 'player' ? 'player1' : a) === (b === 'player' ? 'player1' : b)

export function createRescueSupportState() {
  return { allotment: 1, queue: [], auto: false, phase: 'idle', targetId: null, hospitalId: null, serviceMs: 0, nextScanAt: 0, facilityId: null, facilityPhase: null }
}

export function readRescueSupportState(unit) {
  const data = unit?.rescueSupport
  const defaults = createRescueSupportState()
  if (!data) return defaults
  return { ...defaults, queue: Array.isArray(data.queue) ? data.queue.filter(id => typeof id === 'string').slice(0, 256) : [],
    allotment: data.allotment === 0 ? 0 : 1, auto: data.auto === true,
    phase: ['idle', 'service', 'return'].includes(data.phase) ? data.phase : 'idle',
    targetId: typeof data.targetId === 'string' ? data.targetId : null, hospitalId: typeof data.hospitalId === 'string' ? data.hospitalId : null,
    serviceMs: Number.isFinite(data.serviceMs) ? Math.max(0, data.serviceMs) : 0,
    nextScanAt: Number.isFinite(data.nextScanAt) ? Math.max(0, data.nextScanAt) : 0,
    facilityId: typeof data.facilityId === 'string' ? data.facilityId : null,
    facilityPhase: ['approach', 'repair', 'parked'].includes(data.facilityPhase) ? data.facilityPhase : null }
}

export function canRescueCrew(provider, recipient) {
  return provider?.type === RESCUE_HELICOPTER && provider.health > 0 && recipient?.health > 0 &&
    provider.id !== recipient.id && sameOwner(provider.owner, recipient.owner) && !recipient.isAirUnit && !recipient.isNaval &&
    !recipient.isBuilding && !recipient.factoryExit && !recipient.embarkedOnId && !recipient.transportOperation && !recipient.crewlessInstalled && !recipient.crewlessRetrofit &&
    recipient.crew && Object.values(recipient.crew).some(value => value === false)
}

export function isRescueHospital(building, owner) {
  return building?.type === 'hospital' && sameOwner(building.owner, owner) && building.health > 0 &&
    !building.isBeingSold && !building.destroyed && building.constructionFinished !== false && building.powered !== false && building.isPowered !== false && !building.lowPower
}

export function setRescueAuto(unit, enabled) {
  if (unit?.type !== RESCUE_HELICOPTER || unit.health <= 0 || (enabled && !isCommandPerkActive(unit.owner, RESCUE_AUTO_PERK))) return false
  unit.rescueSupport ||= createRescueSupportState()
  unit.rescueSupport.auto = enabled === true
  unit.rescueSupport.nextScanAt = 0
  unit.alertMode = unit.rescueSupport.auto
  return true
}

export function orderRescueGroup(providers, recipients) {
  const { assignments: plans } = planServiceAssignments(providers, recipients, (provider, target, position) => {
    if (!canRescueCrew(provider, target)) return null
    const from = position || { x: provider.tileX, y: provider.tileY }
    return { cost: Math.hypot(target.tileX - from.x, target.tileY - from.y), destinationTile: { x: target.tileX, y: target.tileY } }
  })
  const assignments = []
  for (const { unit: provider, targets } of plans) {
    const state = provider.rescueSupport ||= createRescueSupportState()
    clearRescueFacilityOrder(provider, state)
    state.queue = targets.map(target => target.id)
    state.targetId = null
    state.phase = state.allotment ? 'idle' : 'return'
    state.serviceMs = 0
    provider.moveTarget = null
    provider.path = []
    provider.target = null
    assignments.push({ provider, targets })
  }
  return assignments
}

export function cancelRescueSupport(unit) {
  if (unit?.type !== RESCUE_HELICOPTER) return false
  setRescueMove(unit, null)
  setRescueAuto(unit, false)
  return true
}

export function setRescueMove(unit, tile) {
  if (unit.type !== RESCUE_HELICOPTER) return false
  const state = unit.rescueSupport ||= createRescueSupportState()
  if (!tile && state.facilityId && unit.flightState === 'grounded' && ['repair', 'parked'].includes(state.facilityPhase)) {
    finishOrdinaryRepair(unit); state.facilityPhase = 'parked'
  } else clearRescueFacilityOrder(unit, state)
  state.queue = []
  state.targetId = null
  state.hospitalId = null
  state.phase = 'idle'
  state.serviceMs = 0
  unit.moveTarget = tile
  unit.path = []
  unit.target = null
  return true
}

function legalTile(unit, mapGrid, occupancy, x, y) {
  const tile = mapGrid?.[y]?.[x]
  if (!tile || (tile.type === 'water' || tile.type === 'rock') || tile.seedCrystal || hasBlockingBuilding(tile) || tile.impassable) return false
  const occupied = occupancy?.[y]?.[x]
  return !hasFixedOccupancy(occupied) && (!hasMovableOccupancy(occupied) ||
    (unit.groundedOccupancyApplied && unit.tileX === x && unit.tileY === y))
}

function adjacentTile(unit, target, mapGrid, occupancy) {
  let best = null, bestDistance = Infinity
  const x = target.tileX ?? target.x, y = target.tileY ?? target.y
  const width = target.tileX !== undefined ? 1 : target.width || 1
  const height = target.tileY !== undefined ? 1 : target.height || 1
  const consider = (tx, ty) => {
    if (!legalTile(unit, mapGrid, occupancy, tx, ty)) return
    const distance = (unit.tileX - tx) ** 2 + (unit.tileY - ty) ** 2
    if (distance < bestDistance) { bestDistance = distance; best = { x: tx, y: ty } }
  }
  if (width === 1 && height === 1) {
    for (const [dx, dy] of NEIGHBORS) consider(x + dx, y + dy)
  } else {
    for (let tx = x - 1; tx <= x + width; tx++) { consider(tx, y - 1); consider(tx, y + height) }
    for (let ty = y; ty < y + height; ty++) { consider(x - 1, ty); consider(x + width, ty) }
  }
  return best
}

function setGrounded(unit, grounded, occupancy) {
  const row = occupancy?.[unit.tileY]
  if (row && unit.tileX >= 0 && unit.tileX < row.length) {
    if (grounded && !unit.groundedOccupancyApplied) row[unit.tileX] = addMovableOccupancy(row[unit.tileX], 1)
    if (!grounded && unit.groundedOccupancyApplied) row[unit.tileX] = addMovableOccupancy(row[unit.tileX], -1)
  }
  unit.groundedOccupancyApplied = grounded
  unit.flightState = grounded ? 'grounded' : 'airborne'
  unit.altitude = grounded ? 0 : FLIGHT_LIFT
}

function flyToTile(unit, tile, occupancy, deltaMs) {
  if (!tile) return false
  const dx = tile.x * TILE_SIZE - unit.x, dy = tile.y * TILE_SIZE - unit.y
  const distance = Math.hypot(dx, dy)
  if (distance > 0.001) {
    setGrounded(unit, false, occupancy)
    unit.direction = Math.atan2(dy, dx)
    const step = Math.min(distance, (unit.speed || 2.5) * deltaMs / (1000 / 60))
    unit.x += dx / distance * step
    unit.y += dy / distance * step
    unit.tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
    unit.tileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
    if (step < distance) return false
  }
  unit.x = tile.x * TILE_SIZE
  unit.y = tile.y * TILE_SIZE
  unit.tileX = tile.x
  unit.tileY = tile.y
  setGrounded(unit, true, occupancy)
  return true
}

// Reserve only the unarmed hospital return point. Fixed occupancy on the owned
// roof is intentional; a different movable occupant must never be overwritten.
function flyToHospitalPad(unit, hospital, unitsById, mapGrid, occupancy, deltaMs) {
  return flyToServicePoint(unit, getHospitalLandingCenter(hospital), unitsById, mapGrid, occupancy, deltaMs)
}

function flyToServicePoint(unit, pad, unitsById, mapGrid, occupancy, deltaMs) {
  if (!pad) return false
  const tileX = Math.floor(pad.x / TILE_SIZE), tileY = Math.floor(pad.y / TILE_SIZE)
  if (!mapGrid?.[tileY]?.[tileX] || !occupancy?.[tileY]) return false
  const selfCount = unit.groundedOccupancyApplied && unit.tileX === tileX && unit.tileY === tileY ? 1 : 0
  if (movableOccupancyCount(occupancy[tileY][tileX]) > selfCount) return false
  for (const other of unitsById.values()) {
    if (other !== unit && other?.type === RESCUE_HELICOPTER && other.health > 0 && other.flightState === 'grounded' &&
      Math.abs(other.x + TILE_SIZE / 2 - pad.x) < 1 && Math.abs(other.y + TILE_SIZE / 2 - pad.y) < 1) return false
  }
  const x = pad.x - TILE_SIZE / 2, y = pad.y - TILE_SIZE / 2
  const dx = x - unit.x, dy = y - unit.y
  const distance = Math.hypot(dx, dy)
  if (distance > 0.001) {
    // Release the prior occupied tile before changing its coordinates, including
    // when the entire final approach fits inside one update tick.
    setGrounded(unit, false, occupancy)
    unit.direction = Math.atan2(dy, dx)
    const step = Math.min(distance, (unit.speed || 2.5) * deltaMs / (1000 / 60))
    if (step < distance) {
      unit.x += dx / distance * step
      unit.y += dy / distance * step
      unit.tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
      unit.tileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
      return false
    }
  } else if (unit.groundedOccupancyApplied && (unit.tileX !== tileX || unit.tileY !== tileY)) {
    setGrounded(unit, false, occupancy)
  }
  unit.x = x
  unit.y = y
  unit.tileX = tileX
  unit.tileY = tileY
  setGrounded(unit, true, occupancy)
  return true
}

// A full, idle helicopter may remain parked for inspection, but must give up
// its one-place roof pad for another empty owned medical helicopter. Use the
// existing legal adjacent-parking helper and normal idle movement path; no
// additional persistent reservation state is required.
function findHospitalParkingForWaitingRescue(unit, unitsById, state, mapGrid, occupancy, hospitalsById) {
  if (unit.flightState !== 'grounded' || !unit.groundedOccupancyApplied) return null
  for (const other of unitsById.values()) {
    if (other === unit || other?.type !== RESCUE_HELICOPTER || other.health <= 0 || !sameOwner(other.owner, unit.owner) ||
      other.rescueSupport?.allotment !== 0 || !other.rescueSupport.hospitalId) continue
    const hospitalId = other.rescueSupport.hospitalId
    const hospital = hospitalsById?.get(hospitalId) || state.buildings?.find(b => b.id === hospitalId)
    if (!isRescueHospital(hospital, unit.owner)) continue
    const pad = getHospitalLandingCenter(hospital)
    if (!pad || Math.abs(unit.x + TILE_SIZE / 2 - pad.x) >= 1 || Math.abs(unit.y + TILE_SIZE / 2 - pad.y) >= 1) continue
    return adjacentTile(unit, hospital, mapGrid, occupancy)
  }
  return null
}

function clearRescueFacilityOrder(unit, service) {
  if (service.facilityId) finishOrdinaryRepair(unit)
  service.facilityId = null
  service.facilityPhase = null
  service.serviceMs = 0
}

export function orderRescueFacility(unit, building, state) {
  if (unit?.type !== RESCUE_HELICOPTER || unit.health <= 0 || !sameOwner(unit.owner, state.humanPlayer) ||
      !isLocalRescueFacilityScope(state) || !isRescueFacility(building, unit.owner) || !getRescueFacilityCenter(building)) return false
  const service = unit.rescueSupport ||= createRescueSupportState()
  if (service.facilityId === building.id && service.facilityPhase !== 'parked') return true
  clearRescueFacilityOrder(unit, service)
  service.queue = []
  service.phase = 'idle'
  service.targetId = null
  service.hospitalId = null
  service.facilityId = building.id
  service.facilityPhase = 'approach'
  unit.path = []
  unit.moveTarget = null
  unit.target = null
  return true
}

function advanceRescueFacility(unit, service, unitsById, state, mapGrid, occupancy, deltaMs) {
  if (!service.facilityId) return false
  const building = state.buildings?.find(b => b.id === service.facilityId)
  const pad = getRescueFacilityCenter(building)
  if (!isLocalRescueFacilityScope(state) || !isRescueFacility(building, unit.owner) || !pad) {
    clearRescueFacilityOrder(unit, service)
    setGrounded(unit, false, occupancy)
    return true
  }
  const units = [...unitsById.values()]
  if (service.facilityPhase === 'parked') {
    // Do not permanently block a one-place shared facility after servicing.
    const waiting = units.some(other => other !== unit && other.health > 0 && other.rescueSupport?.facilityId === building.id && other.rescueSupport?.facilityPhase === 'approach') ||
      (building.type === 'hospital' && units.some(other => other !== unit && other.health > 0 && sameOwner(other.owner, unit.owner) && other.rescueSupport?.allotment === 0 && other.rescueSupport?.hospitalId === building.id)) ||
      (building.type === 'vehicleWorkshop' && (building.restorationQueue?.length || building.repairQueue?.length || units.some(other => other.ordinaryWorkshopService?.workshopId === building.id)))
    if (waiting || service.auto) {
      const parking = adjacentTile(unit, building, mapGrid, occupancy)
      if (parking) {
        clearRescueFacilityOrder(unit, service)
        unit.moveTarget = parking
        flyToTile(unit, parking, occupancy, deltaMs)
      }
    }
    return true
  }
  if (building.type === 'helipad' && !isHelipadAvailableForUnit(building, units, unit.id)) return true
  if (building.type === 'vehicleWorkshop' && (building.currentRestoration || building.restorationQueue?.length || building.repairSlots?.some(slot => slot.unit) ||
      units.some(other => other.ordinaryWorkshopService?.workshopId === building.id && other.ordinaryWorkshopService.phase !== 'waiting'))) return true
  const cell = mapGrid?.[Math.floor(pad.y / TILE_SIZE)]?.[Math.floor(pad.x / TILE_SIZE)]
  if (!cell || cell.building !== building || !flyToServicePoint(unit, pad, unitsById, mapGrid, occupancy, deltaMs)) return true
  if (building.type === 'hospital') {
    if (service.allotment === 0) {
      service.serviceMs += deltaMs
      if (service.serviceMs < RESCUE_SERVICE_MS) return true
      service.allotment = 1
    }
  } else if (unit.health < unit.maxHealth) {
    if (service.facilityPhase !== 'repair') {
      startWorkshopRepair(unit)
      service.facilityPhase = 'repair'
      return true
    }
    if (!advanceWorkshopRepair(unit, deltaMs, state)) return true
  }
  finishOrdinaryRepair(unit)
  service.serviceMs = 0
  service.facilityPhase = 'parked'
  return true
}

export function updateRescueSupport(unit, unitsById, state, mapGrid, occupancy, deltaMs, now, hospitalsById = null) {
  if (unit.health <= 0 || deltaMs <= 0) return
  const service = unit.rescueSupport ||= createRescueSupportState()
  unit.target = null
  unit.canFire = false
  if (service.auto && !isCommandPerkActive(unit.owner, RESCUE_AUTO_PERK)) {
    service.auto = false
    unit.alertMode = false
  }
  if (advanceRescueFacility(unit, service, unitsById, state, mapGrid, occupancy, deltaMs)) return
  if (!service.allotment) {
    service.phase = 'return'
    let hospital = service.hospitalId && (hospitalsById ? hospitalsById.get(service.hospitalId) : state.buildings?.find(b => b.id === service.hospitalId))
    if (!isRescueHospital(hospital, unit.owner)) hospital = null
    if (!hospital) {
      service.serviceMs = 0
      let distance = Infinity
      for (const building of hospitalsById ? hospitalsById.values() : state.buildings || []) {
        if (!isRescueHospital(building, unit.owner)) continue
        const d = (building.x - unit.tileX) ** 2 + (building.y - unit.tileY) ** 2
        if (d < distance) { distance = d; hospital = building }
      }
      service.hospitalId = hospital?.id || null
    }
    if (hospital && flyToHospitalPad(unit, hospital, unitsById, mapGrid, occupancy, deltaMs)) {
      service.serviceMs += deltaMs
      if (service.serviceMs >= RESCUE_SERVICE_MS) {
        service.allotment = 1
        service.serviceMs = 0
        service.hospitalId = null
        service.phase = 'idle'
      }
    } else service.serviceMs = 0
    return
  }
  while (service.queue.length && !canRescueCrew(unit, unitsById.get(service.queue[0]))) service.queue.shift()
  if (!service.queue.length && !unit.moveTarget && service.auto && now >= service.nextScanAt) {
    service.nextScanAt = now + AUTO_SCAN_MS
    let nearest = null, distance = Infinity
    const reserved = new Set()
    for (const provider of unitsById.values()) if (provider !== unit && provider.health > 0) {
      if (provider.type === RESCUE_HELICOPTER) {
        for (const item of provider.rescueSupport?.queue || []) reserved.add(item)
      } else if (provider.type === 'ambulance' && provider.utilityQueue?.mode === 'heal') {
        if (provider.utilityQueue.currentTargetId) reserved.add(provider.utilityQueue.currentTargetId)
        for (const item of provider.utilityQueue.targets || []) reserved.add(typeof item === 'string' ? item : item.id)
      }
    }
    for (const target of unitsById.values()) {
      if (reserved.has(target.id) || !canRescueCrew(unit, target)) continue
      const d = (target.tileX - unit.tileX) ** 2 + (target.tileY - unit.tileY) ** 2
      if (d < distance) { distance = d; nearest = target }
    }
    if (nearest) service.queue.push(nearest.id)
  }
  const target = unitsById.get(service.queue[0])
  if (!target) {
    service.phase = 'idle'
    service.targetId = null
    service.serviceMs = 0
    if (!unit.moveTarget) {
      const parking = findHospitalParkingForWaitingRescue(unit, unitsById, state, mapGrid, occupancy, hospitalsById)
      if (parking) unit.moveTarget = parking
    }
    if (unit.moveTarget && legalTile(unit, mapGrid, occupancy, unit.moveTarget.x, unit.moveTarget.y) &&
      flyToTile(unit, unit.moveTarget, occupancy, deltaMs)) unit.moveTarget = null
    return
  }
  if (service.targetId !== target.id) service.serviceMs = 0
  service.targetId = target.id
  service.phase = 'service'
  const landing = adjacentTile(unit, target, mapGrid, occupancy)
  if (!landing || !flyToTile(unit, landing, occupancy, deltaMs)) { service.serviceMs = 0; return }
  service.serviceMs += deltaMs
  if (service.serviceMs < RESCUE_SERVICE_MS) return
  for (const key of Object.keys(target.crew)) if (target.crew[key] === false) target.crew[key] = true
  service.queue.shift()
  service.allotment = 0
  service.targetId = null
  service.serviceMs = 0
  service.phase = 'return'
}

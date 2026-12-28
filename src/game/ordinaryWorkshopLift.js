import { hasOrdinaryRescueOnWorkshop } from './rescueFacilityUtils.js'
import { TILE_SIZE } from '../config.js'
import { findPath, updateUnitOccupancy } from '../units.js'
import { projectBuildingSourcePoint } from '../rendering/buildingPerspective.js'
import { fixedOccupancyCount, movableOccupancyCount } from './occupancyTags.js'
import { isOrdinaryLocalGameScope } from './scopedProductionLedger.js'
import { isMultiplayerActive } from '../pwa/liveUpdate.js'
import { isOrdinaryCivilianBuildingOperational } from './buildingPowerDisconnect.js'
import { isOrdinaryAttachedServiceWreck, OPEN_WRECK_TOW_TILES } from './ordinaryRecoveryTow.js'
import { setOrdinaryWorkshopWreckPose, updateWreckPositionFromTank } from './unitWreckManager.js'

const ordinaryTypes = new Set(['harvester', 'tankerTruck', 'ambulance', 'fireEngine', 'recoveryTank'])
const half = TILE_SIZE / 2
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const center = entity => ({ x: entity.x + half, y: entity.y + half })
const tileAt = point => ({ x: Math.floor(point.x / TILE_SIZE), y: Math.floor(point.y / TILE_SIZE) })
const towGap = TILE_SIZE * OPEN_WRECK_TOW_TILES
const along = (point, vector, n) => ({ x: point.x + vector.x * n, y: point.y + vector.y * n })

// Ramp mouth and lift centre measured on vehicle_workshop.webp, raw 192px art.
// Mapping uses the same ground projection as the building renderer.
export function getOrdinaryWorkshopGeometry(workshop) {
  const at = (x, y) => {
    const p = projectBuildingSourcePoint('vehicleWorkshop', workshop.width * TILE_SIZE, workshop.height * TILE_SIZE, x, y)
    return { x: workshop.x * TILE_SIZE + p.x, y: workshop.y * TILE_SIZE + p.y }
  }
  const lift = at(95, 106), mouth = at(52, 130)
  const n = distance(lift, mouth)
  const outward = { x: (mouth.x - lift.x) / n, y: (mouth.y - lift.y) / n }
  const entryX = workshop.x * TILE_SIZE - half
  const entry = along(lift, outward, (entryX - lift.x) / outward.x)
  return { lift, entry, entryTile: tileAt(entry), outward, angle: Math.atan2(outward.y, outward.x) }
}

function localScope(state) {
  if (isOrdinaryLocalGameScope(state)) return true
  // Dormant invites regenerated on loading are not connected humans. This
  // check accepts only plain local AI seats, not any live peer/automation.
  const session = state?.multiplayerSession
  if (!state || isMultiplayerActive(state) || state.replayMode || state.replay?.recordingActive || state.mapEditMode || state.isSpectator ||
    !Array.isArray(state.partyStates) || (session && (session.localRole !== 'host' || session.isRemote || session.status !== 'idle'))) return false
  const own = state.partyStates.find(p => p.partyId === state.humanPlayer)
  return own?.aiActive === false && !own.localAutomationEnabled && !own.llmControlled && typeof own.owner === 'string' && own.owner && own.owner !== 'AI' &&
    state.partyStates.every(p => p.partyId === state.humanPlayer || (p.owner === 'AI' && p.aiActive === true && p.lastConnectedAt == null && !p.localAutomationEnabled && !p.llmControlled))
}

export function isOrdinaryWorkshopEligible(unit, workshop, state) {
  return Boolean(localScope(state) && ordinaryTypes.has(unit?.type) && unit.owner === state.humanPlayer &&
    workshop?.owner === unit.owner && workshop.id && workshop.constructionFinished !== false && workshop.type === 'vehicleWorkshop' && workshop.width === 3 && workshop.height === 3 &&
    isOrdinaryCivilianBuildingOperational(workshop) && unit.health > 0 && !unit.factoryExit && !unit.transportOperation && !unit.embarkedOnId && !unit.repairSlot && !unit.kamikazeMode && !unit.remoteControlActive)
}

const stop = unit => {
  unit.path = []
  unit.moveTarget = null
  if (unit.movement) {
    unit.movement.velocity = { x: 0, y: 0 }
    unit.movement.targetVelocity = { x: 0, y: 0 }
    unit.movement.currentSpeed = 0
    unit.movement.isMoving = false
  }
}

function route(unit, goal, state) {
  const path = findPath({ x: unit.tileX, y: unit.tileY, owner: unit.owner }, goal, state.mapGrid, state.occupancyMap, undefined, { unitOwner: unit.owner })
  if (!path?.length) return false
  unit.path = path.slice(1)
  unit.moveTarget = path.length > 1 ? { ...goal } : null
  return true
}

export function requestOrdinaryWorkshopService(unit, workshop, state, wreck = null, returnTile = null) {
  if (!isOrdinaryWorkshopEligible(unit, workshop, state) || (wreck && !isOrdinaryAttachedServiceWreck(unit, wreck))) return false
  if (unit.ordinaryWorkshopService) return true
  if (!wreck && unit.health >= unit.maxHealth) return true
  delete unit.ordinaryWorkshopCancelledAt
  stop(unit)
  const geom = getOrdinaryWorkshopGeometry(workshop)
  if (wreck) unit.speed = unit.loadedSpeed || 0.33
  unit.ordinaryWorkshopService = {
    workshopId: workshop.id, kind: wreck ? 'tow' : 'repair', phase: 'waiting', wreckId: wreck?.id ?? null,
    returnTile: returnTile || null, entry: geom.entry, outward: geom.outward, angle: geom.angle, lift: geom.lift
  }
  unit.targetWorkshop = workshop
  return true
}

export function cancelOrdinaryWorkshopService(unit, destination = null) {
  if (!unit?.ordinaryWorkshopService) return false
  unit.ordinaryWorkshopService.cancelled = true
  unit.ordinaryWorkshopService.returnTile = destination
  return true
}

function canPose(entity, pos, workshop, state, other = null) {
  const t = tileAt(pos), old = tileAt(center(entity)), peer = other && tileAt(center(other))
  const tile = state.mapGrid?.[t.y]?.[t.x]
  const cell = state.occupancyMap?.[t.y]?.[t.x]
  const ownsWorkshop = workshop != null && tile?.building === workshop
  // Check all touched logical cells for fixed obstacles; only this workshop's
  // existing fixed footprint may be crossed during its own booked service.
  for (let y = Math.floor((pos.y - half) / TILE_SIZE); y <= Math.ceil((pos.y + half) / TILE_SIZE) - 1; y++) {
    for (let x = Math.floor((pos.x - half) / TILE_SIZE); x <= Math.ceil((pos.x + half) / TILE_SIZE) - 1; x++) {
      const part = state.mapGrid?.[y]?.[x], count = state.occupancyMap?.[y]?.[x]
      if (!part || !Number.isFinite(count) || part.type === 'water' || part.type === 'rock' || part.seedCrystal ||
          ((part.building && part.building !== workshop) || fixedOccupancyCount(count) > (part.building === workshop && workshop ? 1 : 0))) return false
    }
  }
  // Neighboring centers can still overlap the operation's logical hull even
  // if their occupancy belongs to a different cell. Only ignore the attached pair.
  if ((state.units || []).some(u => u !== entity && u !== other && u.health > 0 && !u.isAirUnit && distance(center(u), pos) < TILE_SIZE * 0.8) ||
      (state.unitWrecks || []).some(w => w !== entity && w !== other && w.health > 0 && distance(center(w), pos) < TILE_SIZE * 0.8)) return false
  return Boolean(tile && Number.isFinite(cell) && tile.type !== 'water' && tile.type !== 'rock' && !tile.seedCrystal &&
    (!tile.building || ownsWorkshop) && fixedOccupancyCount(cell) <= (ownsWorkshop ? 1 : 0) &&
    movableOccupancyCount(cell) <= Number(t.x === old.x && t.y === old.y) + Number(peer && t.x === peer.x && t.y === peer.y))
}

function putUnit(unit, pos, state) {
  const old = tileAt(center(unit)), next = tileAt(pos)
  unit.x = pos.x - half; unit.y = pos.y - half
  unit.tileX = next.x; unit.tileY = next.y
  if (old.x !== next.x || old.y !== next.y) updateUnitOccupancy(unit, old.x, old.y, state.occupancyMap)
}

function stepToward(from, goal, amount) {
  const d = distance(from, goal)
  return d <= amount ? goal : { x: from.x + (goal.x - from.x) * amount / d, y: from.y + (goal.y - from.y) * amount / d }
}

// A saved repair can resume with updated terrain/occupancy (or a new obstacle
// at the painted ramp). A blocked straight exit must not permanently reserve
// the lift. Try nearby free outside poses and check the whole straight corridor
// at sub-tile intervals, using the same collision rules as the actual motion.
function findAlternativeWorkshopExit(unit, workshop, state, entry) {
  if (!workshop) return null
  const from = center(unit)
  const candidates = []
  const minX = workshop.x - 1, maxX = workshop.x + workshop.width
  const minY = workshop.y - 1, maxY = workshop.y + workshop.height
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (x !== minX && x !== maxX && y !== minY && y !== maxY) continue
      candidates.push({ x: (x + 0.5) * TILE_SIZE, y: (y + 0.5) * TILE_SIZE })
    }
  }
  candidates.sort((a, b) => distance(a, entry) - distance(b, entry))
  for (const candidate of candidates) {
    const length = distance(from, candidate)
    const steps = Math.max(1, Math.ceil(length / 2))
    let safe = true
    for (let i = 1; i <= steps; i++) {
      if (!canPose(unit, stepToward(from, candidate, length * i / steps), workshop, state)) {
        safe = false
        break
      }
    }
    if (safe) return candidate
  }
  return null
}

function release(unit, state, hooks) {
  const service = unit.ordinaryWorkshopService
  const wreck = state.unitWrecks?.find(w => w.id === service.wreckId)
  if (wreck?.towedBy === unit.id) {
    wreck.towedBy = null; wreck.assignedTankId = null
    unit.towedWreck = null; unit.recoveryTask = null; unit.recoveryProgress = 0
  }
  if (service.kind === 'tow') unit.speed = unit.currentSpeed || 0.525
  if (service.kind === 'repair') {
    hooks.finish(unit)
    if (service.cancelled) unit.ordinaryWorkshopCancelledAt = service.workshopId
  }
  delete unit.ordinaryWorkshopService
  delete unit.ordinaryWorkshopMotionLocked
  delete unit.targetWorkshop
  stop(unit)
  if (unit.health > 0 && service.returnTile) {
    // A movement cancellation may itself have been saved while on the ramp.
    // Reconstruct the player's harvester order from the deferred destination
    // rather than allowing economy automation to replace it on the next tick.
    if (service.cancelled && unit.type === 'harvester') {
      const tile = state.mapGrid?.[service.returnTile.y]?.[service.returnTile.x]
      if (tile) {
        const ore = tile.ore && !tile.seedCrystal
        unit.manualHoldPosition = ore ? null : { ...service.returnTile }
        unit.manualOreTarget = ore ? { ...service.returnTile } : null
      }
    }
    route(unit, service.returnTile, state)
  }
}

/** Single painted lift. Only ordinary own local service; no general pathfinding change. */
export function advanceOrdinaryWorkshopServices(units, buildings, state, delta, hooks) {
  for (const unit of units) {
    const s = unit.ordinaryWorkshopService
    if (!s) continue
    if (!(unit.health > 0)) { release(unit, state, hooks); continue }
    const ws = buildings.find(b => b.id === s.workshopId)
    const geom = ws ? getOrdinaryWorkshopGeometry(ws) : { entry: s.entry, outward: s.outward, angle: s.angle, lift: s.lift }
    const wreck = s.kind === 'tow' && state.unitWrecks?.find(w => w.id === s.wreckId && w.towedBy === unit.id)
    if (!ws || !isOrdinaryWorkshopEligible(unit, ws, state) || (s.kind === 'tow' && !wreck && s.phase !== 'exiting')) s.cancelled = true
    if (s.cancelled) {
      if (s.phase === 'waiting' || s.phase === 'approach') { release(unit, state, hooks); continue }
      // Finish the bounded turning movement before pulling an attached pair
      // back out. Never snap the wreck to the opposite side on cancellation.
      if (s.phase !== 'align' || !wreck) s.phase = 'exiting'
      if (s.kind === 'repair') hooks.finish(unit)
    }
    if (s.phase === 'waiting') {
      const head = units.find(u => u.health > 0 && u.ordinaryWorkshopService?.workshopId === s.workshopId && u.ordinaryWorkshopService.phase !== 'waiting')
      if (head || hasOrdinaryRescueOnWorkshop(ws, units) || ws.currentRestoration || ws.restorationQueue?.length || ws.repairSlots?.some(slot => slot.unit)) continue
      if (!canPose(unit, geom.entry, ws, state, wreck)) continue
      if (!route(unit, geom.entryTile, state)) continue
      s.phase = 'approach'
    }
    if (s.phase === 'approach') {
      if (wreck) updateWreckPositionFromTank(wreck, unit, state.occupancyMap)
      if (distance(center(unit), { x: (geom.entryTile.x + 0.5) * TILE_SIZE, y: (geom.entryTile.y + 0.5) * TILE_SIZE }) > TILE_SIZE / 3) {
        if (!unit.path?.length && !unit.moveTarget) route(unit, geom.entryTile, state)
        continue
      }
      stop(unit)
      unit.ordinaryWorkshopMotionLocked = true
      s.phase = 'align'
    }
    const amount = Math.min(4, Math.max(0, delta) * 0.038)
    if (!amount) continue
    if (s.phase === 'repairing') {
      if (!hooks.repair(unit, delta)) continue
      hooks.finish(unit); s.phase = 'exiting'
    }
    if (s.phase === 'align') {
      // Shift to the measured ramp line, then turn toward the exit before reversing.
      const pos = stepToward(center(unit), geom.entry, amount)
      if (!canPose(unit, pos, ws, state, wreck)) continue
      const displacement = { x: pos.x - center(unit).x, y: pos.y - center(unit).y }
      const shiftWreck = wreck && { x: center(wreck).x + displacement.x, y: center(wreck).y + displacement.y }
      if (shiftWreck && !canPose(wreck, shiftWreck, ws, state, unit)) continue
      putUnit(unit, pos, state)
      if (shiftWreck) setOrdinaryWorkshopWreckPose(wreck, shiftWreck, wreck.direction, state.occupancyMap)
      if (distance(pos, geom.entry) > 0.1) continue
      const angleDelta = Math.atan2(Math.sin(geom.angle - unit.direction), Math.cos(geom.angle - unit.direction))
      unit.direction += Math.sign(angleDelta) * Math.min(Math.abs(angleDelta), amount / 10)
      if (Math.abs(angleDelta) > 0.02) continue
      if (wreck) {
        const goal = along(geom.entry, geom.outward, -towGap)
        const current = center(wreck), carrier = center(unit)
        const a = Math.atan2(current.y - carrier.y, current.x - carrier.x)
        const b = Math.atan2(goal.y - carrier.y, goal.x - carrier.x)
        const da = Math.atan2(Math.sin(b - a), Math.cos(b - a))
        const r = Math.max(half * 1.6, distance(current, carrier))
        const nextAngle = a + Math.sign(da) * Math.min(Math.abs(da), amount / r)
        const nextRadius = r + Math.sign(towGap - r) * Math.min(Math.abs(towGap - r), amount)
        const wp = distance(current, goal) <= amount ? goal : { x: carrier.x + Math.cos(nextAngle) * nextRadius, y: carrier.y + Math.sin(nextAngle) * nextRadius }
        if (!canPose(wreck, wp, ws, state, unit)) continue
        setOrdinaryWorkshopWreckPose(wreck, wp, unit.direction, state.occupancyMap)
        if (distance(wp, goal) > 0.1) continue
      }
      s.phase = s.cancelled ? 'exiting' : 'entering'
    }
    if (s.phase === 'entering' || s.phase === 'exiting') {
      let goal = s.phase === 'exiting' ? (wreck ? along(s.entry, s.outward, towGap) : s.exitGoal || s.entry) : wreck ? along(geom.lift, geom.outward, towGap) : geom.lift
      let pos = stepToward(center(unit), goal, amount)
      if (s.kind === 'repair' && s.phase === 'exiting' && !canPose(unit, pos, ws, state)) {
        s.exitRetryMs = Math.max(0, (s.exitRetryMs || 0) - delta)
        if (s.exitRetryMs > 0) continue
        const alternative = findAlternativeWorkshopExit(unit, ws, state, s.entry)
        if (!alternative) {
          s.exitRetryMs = 500
          continue
        }
        delete s.exitRetryMs
        s.exitGoal = goal = alternative
        pos = stepToward(center(unit), goal, amount)
      }
      const wp = wreck && geom ? along(pos, geom.outward, -towGap) : null
      if (!canPose(unit, pos, ws, state, wreck) || (wp && !canPose(wreck, wp, ws, state, unit))) continue
      putUnit(unit, pos, state)
      if (wp) setOrdinaryWorkshopWreckPose(wreck, wp, unit.direction, state.occupancyMap)
      if (distance(pos, goal) > 0.1) continue
      if (s.phase === 'exiting') { release(unit, state, hooks); continue }
      if (wreck) {
        hooks.deliver(ws, unit, wreck)
        s.phase = 'exiting'
      } else {
        hooks.start(unit)
        s.phase = 'repairing'
      }
    }
  }
}

// Save records contain only IDs, coordinates and numeric progress. Rebind the
// actual references once the canonical map entities and occupancy exist.
export function restoreOrdinaryWorkshopServices(units, buildings, state) {
  for (const unit of units) {
    const s = unit.ordinaryWorkshopService
    if (!s) continue
    const ws = buildings.find(b => b.id === s.workshopId && b.owner === unit.owner && b.type === 'vehicleWorkshop')
    const wreck = state.unitWrecks?.find(w => w.id === s.wreckId && w.towedBy === unit.id && w.owner === unit.owner)
    if (!ordinaryTypes.has(unit.type) || !s.entry || !s.outward || ![s.entry.x, s.entry.y, s.outward.x, s.outward.y].every(Number.isFinite) ||
      !['waiting', 'approach', 'align', 'entering', 'repairing', 'exiting'].includes(s.phase) || !['repair', 'tow'].includes(s.kind)) {
      delete unit.ordinaryWorkshopService; delete unit.ordinaryWorkshopMotionLocked; unit.repairingAtWorkshop = false; continue
    }
    if (s.exitGoal && ![s.exitGoal.x, s.exitGoal.y].every(Number.isFinite)) delete s.exitGoal
    unit.targetWorkshop = ws || null
    unit.ordinaryWorkshopMotionLocked = !['waiting', 'approach'].includes(s.phase)
    if (!ws || !isOrdinaryWorkshopEligible(unit, ws, state)) s.cancelled = true
    if (wreck) unit.towedWreck = wreck
    if (s.kind === 'tow' && !wreck && s.phase !== 'exiting') s.cancelled = true
  }
}

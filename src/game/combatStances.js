import { HOWITZER_MIN_RANGE, TILE_SIZE } from '../config.js'
import { hasFixedOccupancy } from './occupancyTags.js'
import { getSpatialQuadtree } from './spatialQuadtree.js'
import { getAircraftAltitudeLift } from './aircraftTargeting.js'
import { canBattleshipTargetEntity } from './navalTargeting.js'
import { getEffectiveFireRange } from './unitCombat/fireRange.js'
import { canUnitTargetEntity } from './unitCombat/combatHelpers.js'
import { COMBAT_CONFIG } from './unitCombat/combatConfig.js'
import { DESTROYER_AIR_DEFENCE, isAirDefenceTarget } from './unitCombat/destroyerCombat.js'
import { isPositionVisibleToPlayer } from './shadowOfWar.js'
import { commandCarrierStrike, recallCarrierAircraft } from './navalFleetSystem.js'
import { ownersAreEnemies } from './movementHelpers.js'
import { activeCombatStance, canSetCombatStance, COMBAT_STANCES, isStanceTarget } from './combatStanceState.js'
import { withoutUnitCommandBroadcast } from '../network/commandBroadcastScope.js'
import { runAsPolicy } from '../policies/policyIssuer.js'

const AIR = new Set(['apache', 'f22Raptor', 'f35'])
const BASES = new Set(['constructionYard', 'commandCenter', 'vehicleFactory', 'vehicleWorkshop'])
const SEARCH_INTERVAL_MS = 350
const HIT_WINDOW_MS = 2000
const CELL_SIZE = 8 * TILE_SIZE
const runtimeByUnit = new WeakMap()
const structuresByCell = new Map()
const basesByOwner = new Map()
let indexGrid = null
let indexAt = -Infinity

function ownerKey(owner) {
  return owner === 'player' ? 'player1' : owner
}

function centerX(entity) {
  return entity.tileX !== undefined ? entity.x + TILE_SIZE / 2 : (entity.x + (entity.width || 1) / 2) * TILE_SIZE
}

function centerY(entity) {
  return entity.tileY !== undefined ? entity.y + TILE_SIZE / 2 - getAircraftAltitudeLift(entity) : (entity.y + (entity.height || 1) / 2) * TILE_SIZE
}

function slotKey(x, y) {
  return x + y * 65536
}

function updateStructureIndex(state, grid, now) {
  if (indexGrid === grid && now >= indexAt && now - indexAt < SEARCH_INTERVAL_MS) return
  if (indexGrid !== grid || now < indexAt) {
    structuresByCell.clear()
    basesByOwner.clear()
  } else {
    for (const cell of structuresByCell.values()) cell.length = 0
    for (const bases of basesByOwner.values()) bases.length = 0
  }
  indexGrid = grid
  indexAt = now
  for (const building of state.buildings || []) {
    if (!(building.health > 0) || building.isBeingSold || building.type === 'street' || !building.owner) continue
    const key = slotKey(Math.floor(centerX(building) / CELL_SIZE), Math.floor(centerY(building) / CELL_SIZE))
    let cell = structuresByCell.get(key)
    if (!cell) { cell = []; structuresByCell.set(key, cell) }
    cell.push(building)
    if (!BASES.has(building.type) && !['airstrip', 'helipad', 'shipyard'].includes(building.type)) continue
    const owner = ownerKey(building.owner)
    let bases = basesByOwner.get(owner)
    if (!bases) { bases = []; basesByOwner.set(owner, bases) }
    bases.push(building)
  }
}

function weaponRange(unit, target, grid) {
  if (unit.type === 'apache') return getEffectiveFireRange(unit) * COMBAT_CONFIG.RANGE_MULTIPLIER.ROCKET
  if (unit.type === 'destroyer' && isAirDefenceTarget(target)) return DESTROYER_AIR_DEFENCE.range
  return getEffectiveFireRange(unit, target, grid)
}

function distanceSquared(unitX, unitY, target) {
  return (unitX - centerX(target)) ** 2 + (unitY - centerY(target)) ** 2
}

function validEnemy(unit, target) {
  return target?.health > 0 && !target.isBeingSold && !target.invulnerable && !target.carrierOperation &&
    ownersAreEnemies(unit.owner, target.owner) && canUnitTargetEntity(unit, target) &&
    (unit.type !== 'battleship' || canBattleshipTargetEntity(target))
}

function withinRange(unit, target, distance, grid) {
  return distance <= weaponRange(unit, target, grid) ** 2 &&
    (unit.type !== 'howitzer' || distance >= (HOWITZER_MIN_RANGE * TILE_SIZE) ** 2)
}

function chooseTarget(unit, state, grid, now) {
  const x = unit.x + TILE_SIZE / 2
  const y = unit.y + TILE_SIZE / 2
  const tree = getSpatialQuadtree()
  const radius = Math.max(weaponRange(unit, null, grid), unit.type === 'destroyer' ? DESTROYER_AIR_DEFENCE.range : 0)
  let best = null
  let bestDistance = Infinity
  function consider(candidates) {
    for (const target of candidates || []) {
      if (!validEnemy(unit, target)) continue
      const distance = distanceSquared(x, y, target)
      if (distance >= bestDistance || !withinRange(unit, target, distance, grid) ||
          state.shadowOfWarEnabled && unit.owner === state.humanPlayer && !isPositionVisibleToPlayer(state, grid, centerX(target), centerY(target))) continue
      best = target
      bestDistance = distance
    }
  }
  consider(tree?.queryNearbyGround(x, y, radius, unit.id))
  consider(tree?.queryNearbyAir(x, y, radius, unit.id))
  updateStructureIndex(state, grid, now)
  for (let row = Math.max(0, Math.floor((y - radius) / CELL_SIZE)); row <= Math.floor((y + radius) / CELL_SIZE); row++) {
    for (let column = Math.max(0, Math.floor((x - radius) / CELL_SIZE)); column <= Math.floor((x + radius) / CELL_SIZE); column++) {
      consider(structuresByCell.get(slotKey(column, row)))
    }
  }
  return best
}

function nearbyTile(unit, target, grid, occupancy, water) {
  const tileX = Math.floor(centerX(target) / TILE_SIZE)
  const tileY = Math.floor(centerY(target) / TILE_SIZE)
  let best = null
  let distance = Infinity
  const radius = Math.max(target.width || 1, target.height || 1) + 2
  for (let y = tileY - radius; y <= tileY + radius; y++) {
    for (let x = tileX - radius; x <= tileX + radius; x++) {
      const tile = grid[y]?.[x]
      if (!tile || (tile.type === 'water') !== water || tile.type === 'rock' || tile.building || tile.seedCrystal ||
          hasFixedOccupancy(occupancy?.[y]?.[x]) || x === unit.tileX && y === unit.tileY) continue
      const targetDistance = (x - tileX) ** 2 + (y - tileY) ** 2
      const score = targetDistance + 0.1 * Math.hypot(x - unit.tileX, y - unit.tileY)
      if (score < distance) { best = tile; distance = score; targetTile.x = x; targetTile.y = y }
    }
  }
  return best ? targetTile : null
}

const targetTile = { x: 0, y: 0 }

function issueMovement(unit, x, y, commands, grid) {
  withoutUnitCommandBroadcast(() => runAsPolicy(() => commands.handleMovementCommand([unit], x, y, grid)))
}

function fleeToBase(unit, state, grid, commands, now) {
  if (!commands?.handleMovementCommand) return
  updateStructureIndex(state, grid, now)
  const bases = basesByOwner.get(ownerKey(unit.owner))
  let best = null
  let nearest = Infinity
  const landingType = unit.type === 'apache' ? 'helipad' : AIR.has(unit.type) ? 'airstrip' : null
  for (const base of bases || []) {
    if (base.health <= 0 || base.isBeingSold || (unit.isNaval ? base.type !== 'shipyard' : base.type === 'shipyard')) continue
    if (!BASES.has(base.type) && base.type !== landingType && !unit.isNaval) continue
    const distance = distanceSquared(unit.x + TILE_SIZE / 2, unit.y + TILE_SIZE / 2, base) +
      (landingType && base.type !== landingType ? 1e9 : 0)
    if (distance < nearest) { best = base; nearest = distance }
  }
  if (!best) return
  if (landingType) issueMovement(unit, centerX(best), centerY(best), commands, grid)
  else {
    const point = nearbyTile(unit, best, grid, state.occupancyMap, Boolean(unit.isNaval))
    if (point) issueMovement(unit, (point.x + 0.5) * TILE_SIZE, (point.y + 0.5) * TILE_SIZE, commands, grid)
  }
}

function clearStanceTarget(unit, units, now) {
  const id = unit.stanceTargetId
  if (id == null) return
  if (isStanceTarget(unit)) {
    unit.target = null
    if (unit.combatStance === 'pursueAttacker' || unit.combatStance === 'pursueEnemies') {
      unit.path = []
      unit.moveTarget = null
      if (unit.flightPlan?.mode === 'combat') unit.flightPlan = null
    }
    if (unit.lastHullTargetId === id) {
      unit.lastHullTargetId = null
      for (const battery of Object.values(unit.batteries || {})) if (battery.targetId === id) battery.targetId = null
    }
  }
  if (unit.type === 'aircraftCarrier' && unit.carrierStrikeTargetIds?.includes(id)) recallCarrierAircraft(unit, units, now)
  unit.stanceTargetId = null
}

export function setCombatStance(unit, stance, units, now) {
  if (!canSetCombatStance(unit) || !Object.hasOwn(COMBAT_STANCES, stance)) return false
  if (unit.combatStance !== stance) {
    clearStanceTarget(unit, units, now)
    unit.combatStance = stance
    runtimeByUnit.delete(unit)
  }
  return true
}

function applyStanceTarget(unit, target, units, commands, grid, chase, now) {
  if (unit.type === 'aircraftCarrier') {
    if (commandCarrierStrike(unit, target, units, false, now)) unit.stanceTargetId = target.id
    return
  }
  if (chase && AIR.has(unit.type) && commands?.handleAttackCommand) {
    withoutUnitCommandBroadcast(() => runAsPolicy(() => commands.handleAttackCommand([unit], target, grid)))
    if (unit.target !== target) return
  } else {
    unit.target = target
    unit.canFire = true
    unit.forcedAttack = false
  }
  unit.stanceTargetId = target.id
}

// FEAT-be65cfdb9069419b815d92076238a293. Reuse the unit quadtree and a shared structure index. Enemy acquisition and
// naval replanning run at most once per search interval for each idle reactor.
export function updateCombatStances(units, state, grid, commands, now) {
  for (const unit of units) {
    if (!unit.combatStance || !canSetCombatStance(unit)) continue
    const stance = activeCombatStance(unit)
    if (!stance) {
      clearStanceTarget(unit, units, now)
      continue
    }
    if (unit.factoryExit || unit.aircraftDelivery || unit.embarkedOnId || unit.transportOperation || unit.transportTransfer ||
        unit.carrierOperation || unit.remoteControlActive || unit.crew?.commander === false) continue
    if (stance === 'passive') continue

    let runtime = runtimeByUnit.get(unit)
    if (!runtime) {
      runtime = { scanAt: 0, lastFleeHit: null }
      runtimeByUnit.set(unit, runtime)
    }
    const hit = unit.lastHit
    const recentHit = hit && now - hit.time <= HIT_WINDOW_MS && ownersAreEnemies(unit.owner, hit.attacker?.owner)
    if (stance === 'flee') {
      if (recentHit && runtime.lastFleeHit !== hit.time && now >= runtime.scanAt) {
        runtime.lastFleeHit = hit.time
        runtime.scanAt = now + HIT_WINDOW_MS
        fleeToBase(unit, state, grid, commands, now)
      }
      continue
    }

    const autonomous = isStanceTarget(unit)
    const hasOrder = !autonomous && (unit.target?.health > 0 || unit.moveTarget || unit.path?.length || unit.flightPlan?.mode === 'move')
    if (hasOrder || unit.patrol || unit.isRetreating || unit.mapArrivalAction ||
        unit.guardTarget || unit.type === 'aircraftCarrier' && unit.carrierStrikeTargetIds?.length) continue
    const chase = stance === 'pursueAttacker' || stance === 'pursueEnemies'
    const target = unit.target
    const x = unit.x + TILE_SIZE / 2
    const y = unit.y + TILE_SIZE / 2
    if (autonomous && validEnemy(unit, target) && (chase || withinRange(unit, target, distanceSquared(x, y, target), grid))) {
      if (chase && unit.type === 'battleship' && commands?.handleMovementCommand && now >= runtime.scanAt &&
          !withinRange(unit, target, distanceSquared(x, y, target), grid)) {
        runtime.scanAt = now + SEARCH_INTERVAL_MS
        const point = nearbyTile(unit, target, grid, state.occupancyMap, true)
        if (point) {
          issueMovement(unit, (point.x + 0.5) * TILE_SIZE, (point.y + 0.5) * TILE_SIZE, commands, grid)
          unit.target = target
          unit.stanceTargetId = target.id
        }
      }
      continue
    }
    if (autonomous) clearStanceTarget(unit, units, now)
    if (now < runtime.scanAt) continue
    runtime.scanAt = now + SEARCH_INTERVAL_MS
    const attacker = recentHit ? hit.attacker : null
    const retaliation = stance === 'returnFire' || stance === 'pursueAttacker'
    const candidate = retaliation
      ? validEnemy(unit, attacker) && (chase || withinRange(unit, attacker, distanceSquared(x, y, attacker), grid)) && attacker
      : chooseTarget(unit, state, grid, now)
    if (candidate) applyStanceTarget(unit, candidate, units, commands, grid, chase, now)
  }
}

import { activeCombatStance, isHoldingStance } from './combatStanceState.js'
import { HOWITZER_MIN_RANGE, TILE_SIZE } from '../config.js'
import { EVASIVE_MOVEMENT_PERK_ID, STRAFE_PERK_ID } from '../perks/perkCatalog.js'
import { isPurchasedCommandPerkActive } from '../perks/perkState.js'
import { hasFixedOccupancy, hasMovableOccupancy } from './occupancyTags.js'
import { getAircraftAltitudeLift } from './aircraftTargeting.js'
import { getEffectiveFireRange } from './unitCombat/fireRange.js'
import { ownersAreEnemies } from './movementHelpers.js'

const AIRCRAFT = new Set(['apache', 'f22Raptor', 'f35', 'c5Galaxy'])
const ARMED_GROUND_UNITS = new Set(['tank', 'tank_v1', 'tank-v2', 'tank-v3', 'lightTank', 'rocketTank', 'howitzer'])
const EVADE = 1
const STRAFE = 2
const SIDESTEP = TILE_SIZE * 0.8
const RECENT_HIT_MS = 1400
const ownerPerks = new Map()
const incoming = new Map()
const maneuvers = new WeakMap()
const intendedTargets = new WeakMap()
let movementPass = 0

export function trackCombatProjectile(projectile, target) {
  if (target && ownerPerks.get(target.owner) & EVADE) intendedTargets.set(projectile, target)
}

// Called at simulation frequency. Cache permissions once per owner, examine each
// projectile once only when evasion is available, and do no render/DPR work.
export function prepareCombatManeuvers(units, bullets) {
  movementPass++
  ownerPerks.clear()
  incoming.clear()
  let evade = false
  for (const unit of units) {
    if (ownerPerks.has(unit.owner)) continue
    const perks = (isPurchasedCommandPerkActive(unit.owner, EVASIVE_MOVEMENT_PERK_ID) ? EVADE : 0) |
      (isPurchasedCommandPerkActive(unit.owner, STRAFE_PERK_ID) ? STRAFE : 0)
    ownerPerks.set(unit.owner, perks)
    evade ||= Boolean(perks & EVADE)
  }
  if (!evade) return
  for (const bullet of bullets || []) {
    if (bullet.active === false) continue
    const shooter = bullet.shooter
    const intended = bullet.target || intendedTargets.get(bullet)
    const target = intended || shooter?.target
    if (!target || target.isBuilding || !(ownerPerks.get(target.owner) & EVADE) ||
        !ownersAreEnemies(target.owner, shooter?.owner) || incoming.has(target)) continue
    const aim = bullet.targetPosition
    if (!intended && (!aim || Math.abs(aim.x - target.x - TILE_SIZE / 2) > TILE_SIZE * 1.5 ||
        Math.abs(aim.y - target.y - TILE_SIZE / 2) > TILE_SIZE * 1.5)) continue
    incoming.set(target, bullet)
  }
}

function clearTile(grid, occupancy, x, y, ownX, ownY) {
  const tile = grid[y]?.[x]
  const count = occupancy?.[y]?.[x]
  return tile && tile.type !== 'water' && tile.type !== 'rock' && !tile.building && !tile.seedCrystal &&
    !hasFixedOccupancy(count) && (x === ownX && y === ownY || !hasMovableOccupancy(count))
}

function tryWaypoint(plan, grid, occupancy, x, y, nextX, nextY) {
  const ownX = Math.floor(x / TILE_SIZE)
  const ownY = Math.floor(y / TILE_SIZE)
  const tileX = Math.floor(nextX / TILE_SIZE)
  const tileY = Math.floor(nextY / TILE_SIZE)
  if (!clearTile(grid, occupancy, tileX, tileY, ownX, ownY)) return false
  if (tileX !== ownX && tileY !== ownY &&
      (!clearTile(grid, occupancy, tileX, ownY, ownX, ownY) || !clearTile(grid, occupancy, ownX, tileY, ownX, ownY))) return false
  plan.x = nextX - TILE_SIZE / 2
  plan.y = nextY - TILE_SIZE / 2
  plan.activeAt = movementPass
  return true
}

export function combatManeuverActive(unit) {
  return maneuvers.get(unit)?.activeAt === movementPass
}

export function getCombatManeuver(unit, grid, occupancy, now) {
  const perks = ownerPerks.get(unit.owner)
  if (!perks || unit.isNaval || unit.isAirUnit || AIRCRAFT.has(unit.type) || unit.isRetreating ||
      unit.remoteControlActive || unit.crew?.driver === false || unit.gas === 0) return null

  const projectile = incoming.get(unit)
  const hit = unit.lastHit
  const attacker = projectile?.shooter || (hit && now - hit.time <= RECENT_HIT_MS && hit.attacker)
  const stance = unit.combatStance && activeCombatStance(unit)
  if (isHoldingStance(unit) || stance === 'flee') return null
  const evade = Boolean(stance !== 'passive' && perks & EVADE && ownersAreEnemies(unit.owner, attacker?.owner))
  const target = unit.target
  const strafe = Boolean(perks & STRAFE && ARMED_GROUND_UNITS.has(unit.type) && target?.health > 0 &&
    !target.isBeingSold && unit.canFire !== false && ownersAreEnemies(unit.owner, target.owner))
  if (!evade && !strafe) return null

  const x = unit.x + TILE_SIZE / 2
  const y = unit.y + TILE_SIZE / 2
  const reference = strafe ? target : attacker
  const referenceIsUnit = reference.tileX !== undefined
  const tx = referenceIsUnit ? reference.x + TILE_SIZE / 2 : (reference.x + (reference.width || 1) / 2) * TILE_SIZE
  const ty = referenceIsUnit ? reference.y + TILE_SIZE / 2 - (strafe && unit.type === 'rocketTank' ? getAircraftAltitudeLift(reference) : 0)
    : (reference.y + (reference.height || 1) / 2) * TILE_SIZE
  const dx = x - tx
  const dy = y - ty
  const distance = Math.hypot(dx, dy)
  const range = strafe ? getEffectiveFireRange(unit) : 0
  const minRange = strafe && unit.type === 'howitzer' ? HOWITZER_MIN_RANGE * TILE_SIZE : 0
  const orbit = strafe && distance <= range
  if (!evade && !orbit) return null

  const towardX = distance > 1 ? dx / distance : Math.cos(unit.direction || 0)
  const towardY = distance > 1 ? dy / distance : Math.sin(unit.direction || 0)
  let plan = maneuvers.get(unit)
  if (!plan) {
    plan = { x: 0, y: 0, activeAt: -1, side: 1 }
    maneuvers.set(unit, plan)
  }
  // An arc aims just inside maximum range so the next lateral step stays
  // inside the firing window. At a blocked flank, try the other direction.
  const radial = orbit ? Math.max(-SIDESTEP / 2, Math.min(SIDESTEP / 2, range - TILE_SIZE / 3 - distance)) : 0
  const baseX = x + towardX * radial
  const baseY = y + towardY * radial
  for (let attempt = 0; attempt < 2; attempt++) {
    const side = plan.side
    const nextX = baseX - towardY * SIDESTEP * side
    const nextY = baseY + towardX * SIDESTEP * side
    const nextDistanceSq = (nextX - tx) ** 2 + (nextY - ty) ** 2
    if ((!orbit || nextDistanceSq <= Math.max(range - 1, distance - 1) ** 2 && nextDistanceSq >= Math.min(minRange, distance) ** 2) &&
        tryWaypoint(plan, grid, occupancy, x, y, nextX, nextY)) return plan
    plan.side = -side
  }
  return null
}

import { TILE_SIZE, TANK_FIRE_RANGE, HOWITZER_FIRE_RANGE, ROCKET_TANK_RANGE_MULTIPLIER, APACHE_RANGE_REDUCTION, BATTLESHIP_FIRE_RANGE } from '../../config.js'
import { isQuadcopterType } from '../../production/aircraftProductionRules.js'

// FEAT-625588329f874b449e6f4cd0bd7c24c4 — terraces; land relief adds signed integer steps on the same tile scale.
// One map tile is 10 m; each plateau terrace is 5 m (ramps 2.5 m as cliffLevel 0.5). Each landLevel step is one tile of range.
const groundUnits = new Set(['tank', 'tank_v1', 'lightTank', 'tank-v2', 'tank-v3', 'rocketTank', 'howitzer'])

const DEFENSIVE_GROUND_RANGE_BUILDINGS = new Set(['rocketTurret', 'teslaCoil', 'artilleryTurret'])

export function isDefensiveGroundRangeBuilding(entity) {
  if (!entity?.type || typeof entity.fireRange !== 'number') return false
  if (DEFENSIVE_GROUND_RANGE_BUILDINGS.has(entity.type)) return true
  return entity.type.startsWith('turretGun')
}

function usesGroundElevationRange(shooter) {
  if (!shooter || shooter.flightState || shooter.isAirUnit) return false
  if (groundUnits.has(shooter.type)) return true
  return isDefensiveGroundRangeBuilding(shooter)
}

function signedLandLevel(tile) {
  if (!tile || !Object.hasOwn(tile, 'landLevel')) return 0
  return tile.landLevel
}

function ignoreElevationForTarget(target) {
  if (!target) return false
  if (target.flightState || target.isAirUnit) return true
  if (isQuadcopterType(target.type) || target.type === 'apache' || target.type === 'f22Raptor' || target.type === 'f35') {
    return target.flightState !== 'grounded'
  }
  return false
}

/** Combined plateau terrace (cliffLevel, including 0.5 ramps) plus ordinary land relief in tile units. */
export function combatHeightAt(entity, grid) {
  if (!entity || !grid) return 0
  const isStructure = entity.tileX === undefined && entity.width && entity.height
  const tileX = isStructure
    ? entity.x + entity.width / 2
    : entity.x / TILE_SIZE + 0.5
  const tileY = isStructure
    ? entity.y + entity.height / 2
    : entity.y / TILE_SIZE + 0.5
  const tile = grid[Math.floor(tileY)]?.[Math.floor(tileX)]
  if (!tile) return 0
  const cliff = typeof tile.cliffLevel === 'number' ? tile.cliffLevel : 0
  return cliff + signedLandLevel(tile)
}

export function applyElevationFireRangeModifier(baseRange, shooter, target, grid) {
  if (!grid || !usesGroundElevationRange(shooter)) return baseRange
  if (target && ignoreElevationForTarget(target)) return baseRange
  const targetHeight = target ? combatHeightAt(target, grid) : 0
  const difference = combatHeightAt(shooter, grid) - targetHeight
  return Math.max(0, baseRange + TILE_SIZE * difference)
}

export function getEffectiveFireRange(attacker, target, grid, baseRangeOverride) {
  if (attacker?.type === 'flareTank') return 5 * TILE_SIZE
  const base = typeof baseRangeOverride === 'number' ? baseRangeOverride : baseFireRange(attacker)
  if (attacker?.type === 'lightTank' && isQuadcopterType(target?.type) && target.flightState !== 'grounded') {
    return Math.min(base, 5.5 * TILE_SIZE)
  }
  if (!grid || attacker?.flightState || attacker?.isAirUnit) return base
  if (!usesGroundElevationRange(attacker)) return base
  if (target?.flightState || target?.isAirUnit) return base
  return applyElevationFireRangeModifier(base, attacker, target, grid)
}

function baseFireRange(unit) {
  if (isDefensiveGroundRangeBuilding(unit)) {
    return unit.fireRange * TILE_SIZE
  }

  if (unit.type === 'howitzer') {
    let baseRange = HOWITZER_FIRE_RANGE * TILE_SIZE
    if (unit.rangeMultiplier) {
      baseRange *= unit.rangeMultiplier
    }
    return baseRange
  }

  let baseRange = TANK_FIRE_RANGE * TILE_SIZE

  if (unit.type === 'rocketTank') {
    baseRange *= ROCKET_TANK_RANGE_MULTIPLIER
  } else if (unit.type === 'apache') {
    baseRange *= APACHE_RANGE_REDUCTION
  } else if (unit.type === 'f22Raptor') {
    baseRange = 16 * TILE_SIZE
  } else if (unit.type === 'f35') {
    baseRange = 14 * TILE_SIZE
  } else if (unit.type === 'destroyer') {
    baseRange = 18 * TILE_SIZE
  } else if (unit.type === 'battleship') {
    baseRange = BATTLESHIP_FIRE_RANGE
  } else if (unit.type === 'submarine') {
    baseRange = 12 * TILE_SIZE
  }

  if (unit.level >= 1) {
    baseRange *= (unit.rangeMultiplier || 1.2)
  }

  if (unit.type === 'f22Raptor') {
    baseRange = Math.min(baseRange, 20 * TILE_SIZE)
  }

  return baseRange
}

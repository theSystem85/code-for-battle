import { TILE_SIZE, TANK_FIRE_RANGE, HOWITZER_FIRE_RANGE, ROCKET_TANK_RANGE_MULTIPLIER, APACHE_RANGE_REDUCTION, BATTLESHIP_FIRE_RANGE } from '../../config.js'
import { isQuadcopterType } from '../../production/aircraftProductionRules.js'

// FEAT-625588329f874b449e6f4cd0bd7c24c4
// One game tile represents 10 m. Each terrace rises 5 m, ramps halfway.
// Each relative tier changes range by one tile. Ramps contribute half.
const groundUnits = new Set(['tank', 'tank_v1', 'lightTank', 'tank-v2', 'tank-v3', 'rocketTank', 'howitzer'])

function levelAt(entity, grid) {
  if (!entity) return 0
  const structure = entity.tileX === undefined && entity.width && entity.height
  const x = structure ? entity.x + entity.width / 2 : (entity.x / TILE_SIZE + 0.5)
  const y = structure ? entity.y + entity.height / 2 : (entity.y / TILE_SIZE + 0.5)
  return grid[Math.floor(y)]?.[Math.floor(x)]?.cliffLevel || 0
}

export function getEffectiveFireRange(unit, target, grid) {
  if (unit.type === 'flareTank') return 5 * TILE_SIZE
  const base = baseFireRange(unit)
  if (unit.type === 'lightTank' && isQuadcopterType(target?.type) && target.flightState !== 'grounded') {
    return Math.min(base, 5.5 * TILE_SIZE)
  }
  if (!grid || unit.flightState || target?.flightState || unit.isAirUnit || target?.isAirUnit) return base
  if (!groundUnits.has(unit.type)) return base
  const difference = levelAt(unit, grid) - levelAt(target, grid)
  return Math.max(0, base + TILE_SIZE * difference)
}

function baseFireRange(unit) {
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

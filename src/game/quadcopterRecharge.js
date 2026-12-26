import { TILE_SIZE } from '../config.js'
import { normalizeServiceOwner } from './serviceUnitIndex.js'
import { isQuadcopterType } from '../production/aircraftProductionRules.js'
import {
  canOrderQuadcopter, clearQuadcopterOrders, getQuadcopterBattery,
  QUADCOPTER_BATTERY_DISTANCE, QUADCOPTER_FLIGHT_ALTITUDE
} from './quadcopterBattery.js'

const RECHARGE_DURATION_MS = 4000
const SIDE_OFFSETS = [[0, -1], [1, 0], [0, 1], [-1, 0]]

export function isQuadcopterRechargeSite(site, owner) {
  return Boolean(site && (site.type === 'droneFactory' || site.type === 'vehicleWorkshop') &&
    site.health > 0 && !site.destroyed && !site.isBeingSold && site.constructionFinished === true &&
    owner && normalizeServiceOwner(site.owner) === normalizeServiceOwner(owner))
}

function isDockTile(grid, x, y, occupancy = null) {
  const tile = grid?.[y]?.[x]
  return Boolean(tile && (tile.type === 'land' || tile.type === 'street') && !tile.building && !tile.seedCrystal &&
    !tile.impassable && !(occupancy?.[y]?.[x] > 0))
}

export function getQuadcopterRechargeSite(grid, x, y, owner, requiredId = null) {
  if (!isDockTile(grid, x, y)) return null
  for (const [dx, dy] of SIDE_OFFSETS) {
    const site = grid?.[y + dy]?.[x + dx]?.building
    if ((!requiredId || site?.id === requiredId) && isQuadcopterRechargeSite(site, owner)) return site
  }
  return null
}

export function findQuadcopterDock(unit, site, grid, occupancy = null) {
  if (!isQuadcopterType(unit.type) || unit.health <= 0 || !canOrderQuadcopter(unit) ||
      getQuadcopterBattery(unit) >= QUADCOPTER_BATTERY_DISTANCE || !isQuadcopterRechargeSite(site, unit.owner)) return null
  let nearest = null
  let bestDistance = Infinity
  function consider(x, y) {
    if (!isDockTile(grid, x, y, occupancy) || !getQuadcopterRechargeSite(grid, x, y, unit.owner, site.id)) return
    const distance = Math.hypot(unit.x - x * TILE_SIZE, unit.y - y * TILE_SIZE)
    if (distance <= getQuadcopterBattery(unit) && distance < bestDistance) {
      nearest = { siteId: site.id, x, y, distance }
      bestDistance = distance
    }
  }
  for (let x = site.x; x < site.x + site.width; x++) {
    consider(x, site.y - 1)
    consider(x, site.y + site.height)
  }
  for (let y = site.y; y < site.y + site.height; y++) {
    consider(site.x - 1, y)
    consider(site.x + site.width, y)
  }
  return nearest
}

export function orderQuadcopterRecharge(unit, site, grid, occupancy) {
  const dock = findQuadcopterDock(unit, site, grid, occupancy)
  if (!dock) return false
  clearQuadcopterOrders(unit)
  unit.quadcopterRechargeOrder = dock
  return true
}

export function rechargeGroundedQuadcopter(unit, grid, deltaMs) {
  if (unit.flightState !== 'grounded') return
  const site = getQuadcopterRechargeSite(grid, unit.tileX, unit.tileY, unit.owner)
  unit.quadcopterCharging = Boolean(site)
  if (!site) return
  unit.quadcopterBattery = Math.min(QUADCOPTER_BATTERY_DISTANCE,
    getQuadcopterBattery(unit) + deltaMs * QUADCOPTER_BATTERY_DISTANCE / RECHARGE_DURATION_MS)
  if (unit.quadcopterBattery < QUADCOPTER_BATTERY_DISTANCE) return
  if (unit.quadcopterManualWait === true || unit.quadcopterWaitAttack?.phase === 'holding') {
    unit.quadcopterCharging = false
    return
  }
  unit.flightState = 'airborne'
  unit.altitude = QUADCOPTER_FLIGHT_ALTITUDE
  unit.quadcopterLandingMs = null
  unit.quadcopterCharging = false
  unit.quadcopterRechargeOrder = null
}

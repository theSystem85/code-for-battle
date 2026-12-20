import { findQuadcopterDock, orderQuadcopterRecharge } from '../game/quadcopterRecharge.js'
import { canOrderQuadcopter, canQuadcopterFly, getQuadcopterBattery, QUADCOPTER_BATTERY_DISTANCE } from '../game/quadcopterBattery.js'
import { TILE_SIZE } from '../config.js'
import { QUADCOPTER_TYPES } from '../production/aircraftProductionRules.js'
import { findAircraftProducer } from '../production/aircraftProduction.js'
import { canQuadcopterStrike, canScoutSupply, orderQuadcopterStrike, orderScoutSupply } from '../game/scoutQuadcopter.js'

export function nextQuadcopterForAI(owner, units, buildings) {
  if (!findAircraftProducer(buildings, 'scoutQuadcopter', owner)) return null
  for (const type of QUADCOPTER_TYPES) {
    let stranded = 0
    let flying = false
    for (const unit of units) {
      if (unit.owner !== owner || unit.type !== type || unit.health <= 0) continue
      if (canQuadcopterFly(unit)) { flying = true; break }
      stranded++
    }
    // A replacement is useful, but a long match must not create an unbounded stockpile.
    if (!flying && stranded < 2) return type
  }
  return null
}

function idleUnit(units, owner, type) {
  return units.find(unit => unit.owner === owner && unit.type === type && unit.health > 0 && canOrderQuadcopter(unit) &&
    !unit.moveTarget && !unit.scoutSupplyOrder && !unit.quadcopterStrikeOrder && !unit.quadcopterRechargeOrder)
}

export function assignAIQuadcopterOrders(owner, units, buildings, map, state, report) {
  const producer = findAircraftProducer(buildings, 'scoutQuadcopter', owner)
  for (const type of QUADCOPTER_TYPES) {
    const unit = idleUnit(units, owner, type)
    if (!unit || getQuadcopterBattery(unit) >= QUADCOPTER_BATTERY_DISTANCE * 0.25) continue
    let bestSite = null
    let bestDistance = Infinity
    for (const site of buildings) {
      const dock = findQuadcopterDock(unit, site, map, state.occupancyMap)
      if (dock && dock.distance < bestDistance) { bestSite = site; bestDistance = dock.distance }
    }
    if (bestSite && orderQuadcopterRecharge(unit, bestSite, map, state.occupancyMap)) report(unit, 'quad_recharge', bestSite)
  }
  const scout = idleUnit(units, owner, 'scoutQuadcopter')
  if (scout && producer) {
    // Look beyond the current base from two deterministic fictional map lookouts.
    const centerX = (map[0].length - 1) / 2
    const centerY = (map.length - 1) / 2
    const baseX = producer.x + Math.floor(producer.width / 2)
    const baseY = producer.y + Math.floor(producer.height / 2)
    const x = Math.floor((baseX + centerX) / 2)
    const y = Math.floor((baseY + centerY) / 2)
    const alternateY = Math.max(0, Math.min(map.length - 1, y + (baseY <= centerY ? 6 : -6)))
    scout.moveTarget = { x, y: scout.tileX === x && scout.tileY === y ? alternateY : y }
    report(scout, 'move', scout.moveTarget)
  }

  const supply = idleUnit(units, owner, 'supplyQuadcopter')
  if (supply) {
    let candidate = null
    let bestDistance = Infinity
    let resource
    for (const recipient of units) {
      if (recipient.owner !== owner || recipient.health <= 0) continue
      const fuelNeedy = recipient.gas < recipient.maxGas / 2 && canScoutSupply(supply, recipient, 'fuel', state)
      const ammoLow = recipient.ammunition < recipient.maxAmmunition / 2 || recipient.rocketAmmo < recipient.maxRocketAmmo / 2
      const service = fuelNeedy ? 'fuel' : ammoLow && canScoutSupply(supply, recipient, 'ammo', state) ? 'ammo' : null
      if (!service) continue
      const distance = Math.hypot(recipient.x - supply.x, recipient.y - supply.y)
      if (distance < bestDistance && distance - TILE_SIZE * 1.5 < getQuadcopterBattery(supply)) {
        bestDistance = distance
        candidate = recipient
        resource = service
      }
    }
    if (candidate && orderScoutSupply(supply, candidate, resource, state)) {
      report(supply, 'scout_supply', candidate, resource)
    } else if (producer && (supply.supplyFuel < supply.maxSupplyFuel * 0.3 || supply.supplyAmmo < supply.maxSupplyAmmo * 0.3)) {
      const x = producer.x + Math.floor(producer.width / 2)
      const y = producer.y + Math.floor(producer.height / 2)
      if (supply.tileX !== x || supply.tileY !== y) {
        supply.moveTarget = { x, y }
        report(supply, 'move', supply.moveTarget)
      }
    }
  }

  const strike = idleUnit(units, owner, 'strikeQuadcopter')
  if (!strike) return
  const lookout = units.find(unit => unit.owner === owner && unit.type === 'scoutQuadcopter' && unit.health > 0 && canQuadcopterFly(unit))
  let target = null
  let nearest = Infinity
  for (const unit of units) {
    if (!canQuadcopterStrike(strike, unit, state)) continue
    const distance = Math.hypot(unit.x - strike.x, unit.y - strike.y)
    const visible = distance <= 2 * TILE_SIZE || (lookout && Math.hypot(unit.x - lookout.x, unit.y - lookout.y) <= 9 * TILE_SIZE)
    if (visible && distance < nearest && distance < getQuadcopterBattery(strike)) {
      nearest = distance
      target = unit
    }
  }
  if (target && orderQuadcopterStrike(strike, target, state)) report(strike, 'attack', target)
}

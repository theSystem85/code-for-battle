import { describe, expect, it } from 'vitest'
import { findQuadcopterShore } from '../../src/game/quadcopterShore.js'
import { orderQuadcopterRecharge } from '../../src/game/quadcopterRecharge.js'

import { TILE_SIZE } from '../../src/config.js'
import { createUnit, moveBlockingUnits } from '../../src/units.js'
import { updateUnitPosition } from '../../src/game/movementCore.js'
import { canQuadcopterFly, QUADCOPTER_BATTERY_DISTANCE } from '../../src/game/quadcopterBattery.js'
import { orderQuadcopterStrike, orderScoutSupply, updateScoutQuadcopter } from '../../src/game/scoutQuadcopter.js'
import { getUnitVisionRange, initializeShadowOfWar, updateShadowOfWar } from '../../src/game/shadowOfWar.js'
import { QUADCOPTER_TYPES } from '../../src/production/aircraftProductionRules.js'
import { nextQuadcopterForAI } from '../../src/ai/quadcopterStrategy.js'

const FRAME = 1000 / 60
const player = { id: 'player1', owner: 'player1' }
const opponent = { id: 'player2', owner: 'player2' }
const grid = (width = 180, height = 8) => Array.from({ length: height }, () =>
  Array.from({ length: width }, () => ({ type: 'land' })))

describe('quadcopter flight battery', () => {
  it('[U07930] starts at 100 tiles, spends actual travel, and does not drain in a stationary hover', () => {
    const map = grid()
    for (const type of QUADCOPTER_TYPES) {
      const unit = createUnit(player, type, 3, 3)
      expect(unit.quadcopterBattery).toBe(100 * TILE_SIZE)
      expect(unit.maxGas).toBeUndefined()
      updateScoutQuadcopter(unit, map, 100000)
      expect(unit.quadcopterBattery).toBe(QUADCOPTER_BATTERY_DISTANCE)
      unit.moveTarget = { x: 6, y: 7 }
      updateScoutQuadcopter(unit, map, 100000)
      expect(unit.quadcopterBattery).toBeCloseTo(95 * TILE_SIZE, 8)
      expect(unit).toMatchObject({ tileX: 6, tileY: 7, moveTarget: null })
      unit.moveTarget = { x: 150, y: 7 }
      updateScoutQuadcopter(unit, map, 100000)
      expect(unit).toMatchObject({ tileX: 101, tileY: 7, quadcopterBattery: 0, flightState: 'landing', moveTarget: null })
    }
  })

  it('[U07931] uses in-place descent only if there is no reachable legal land', () => {
    const map = grid()
    for (const tile of [{ type: 'water' }, { type: 'rock' }, { type: 'land', building: { type: 'vehicleFactory' } }]) {
      for (const row of map) row.fill(tile)
      const scout = createUnit(player, 'scoutQuadcopter', 5, 4)
      Object.assign(scout, { quadcopterBattery: 4, moveTarget: { x: 10, y: 4 } })
      updateScoutQuadcopter(scout, map, 1000)
      const position = { x: 5 * TILE_SIZE + 4, y: 4 * TILE_SIZE }
      expect(scout).toMatchObject({ ...position, altitude: 35, quadcopterBattery: 0, flightState: 'landing', health: scout.maxHealth })
      updateScoutQuadcopter(scout, map, 160)
      expect(scout).toMatchObject({ ...position, altitude: 17.5, flightState: 'landing' })
      updateScoutQuadcopter(scout, map, 160)
      scout.moveTarget = { x: 0, y: 0 }
      updateScoutQuadcopter(scout, map, 3000)
      expect(scout).toMatchObject({ ...position, health: scout.maxHealth, altitude: 0, flightState: 'grounded', moveTarget: null })
      expect(moveBlockingUnits(5, 4, [scout], map)).toBe(true)
      expect(canQuadcopterFly(scout)).toBe(false)
    }
  })

  it('[U07932] keeps discovered fog but disables live recon, supply, strike and factory charging on depletion away from a legal adjacent charger', () => {
    const map = grid(40, 30)
    const state = { shadowOfWarEnabled: true, humanPlayer: 'player1', buildings: [], mapGrid: map }
    const scout = createUnit(player, 'scoutQuadcopter', 15, 15)
    initializeShadowOfWar(state, map)
    updateShadowOfWar(state, [scout], map)
    expect(state.visibilityMap[15][23]).toMatchObject({ visible: true, discovered: true })
    scout.quadcopterBattery = 0
    updateShadowOfWar(state, [scout], map)
    expect(state.visibilityMap[15][23]).toMatchObject({ visible: false, discovered: true })
    expect(getUnitVisionRange(scout)).toBe(0)
    const ally = createUnit(player, 'tank_v1', 17, 15)
    ally.gas = 0
    const supply = createUnit(player, 'supplyQuadcopter', 15, 15)
    const strike = createUnit(player, 'strikeQuadcopter', 15, 15)
    supply.quadcopterBattery = strike.quadcopterBattery = 0
    supply.supplyFuel = 20
    const factory = { type: 'droneFactory', owner: player.owner, constructionFinished: true, health: 100 }
    map[15][15].building = factory
    updateScoutQuadcopter(supply, map, 1000)
    expect(supply.supplyFuel).toBe(20)
    expect(orderScoutSupply(supply, ally, 'fuel', state)).toBe(false)
    expect(orderQuadcopterStrike(strike, createUnit(opponent, 'tank_v1', 16, 15), state)).toBe(false)
    expect(nextQuadcopterForAI(player.owner, [scout], [factory])).toBe('scoutQuadcopter')
  })

  it('[U07933] cannot resolve a strike if reaching the target empties the battery', () => {
    const map = grid()
    const attacker = createUnit(player, 'strikeQuadcopter', 5, 4)
    const target = createUnit(opponent, 'tank_v1', 6, 4)
    attacker.quadcopterBattery = TILE_SIZE
    expect(orderQuadcopterStrike(attacker, target, {})).toBe(true)
    updateScoutQuadcopter(attacker, map, 1000, new Map([[target.id, target]]), {})
    expect(attacker).toMatchObject({ tileX: 6, flightState: 'landing', health: attacker.maxHealth, quadcopterStrikeOrder: null })
    expect(target.health).toBe(target.maxHealth)
  })

  it('[U07934] measures quadcopter cruise against the actual ground and Apache movement paths on the same plain tiles', () => {
    const map = grid()
    const measure = (type, quad = false) => {
      const unit = createUnit(player, type, 5, 4)
      if (type === 'apache') Object.assign(unit, { altitude: 35, flightState: 'airborne', manualFlightState: 'hover', flightPlan: {
        x: 140 * TILE_SIZE + TILE_SIZE / 2, y: 4 * TILE_SIZE + TILE_SIZE / 2, mode: 'move'
      } })
      if (quad) unit.moveTarget = { x: 140, y: 4 }
      else if (type !== 'apache') unit.path = [{ x: 140, y: 4 }]
      const step = frame => quad ? updateScoutQuadcopter(unit, map, FRAME) : updateUnitPosition(unit, map, null, frame * FRAME)
      for (let frame = 1; frame <= 180; frame++) step(frame)
      const x = unit.x
      for (let frame = 181; frame <= 240; frame++) step(frame)
      return (unit.x - x) / TILE_SIZE
    }
    const ground = Object.fromEntries(['ambulance', 'lightTank', 'tank_v1', 'rocketTank', 'fireEngine', 'tankerTruck'].map(type => [type, measure(type)]))
    const air = Object.fromEntries([...QUADCOPTER_TYPES.map(type => [type, measure(type, true)]), ['apache', measure('apache')]])
    process.stdout.write(`Steady movement measured in tiles/s on plain terrain: ${JSON.stringify({ ground, air })}\n`)
    const fastestGround = Math.max(...Object.values(ground))
    for (const type of QUADCOPTER_TYPES) {
      expect(air[type] / fastestGround).toBeGreaterThan(1.05)
      expect(air[type] / fastestGround).toBeLessThan(1.10)
      expect(air[type]).toBeLessThan(air.apache)
    }
  })
})

describe('quadcopter charging sites', () => {
  function placeSite(map, type, owner = player.owner, constructionFinished = true) {
    const site = { id: type, type, x: 8, y: 3, width: 3, height: 3, health: 100, owner, constructionFinished }
    for (let y = 3; y < 6; y++) for (let x = 8; x < 11; x++) map[y][x].building = site
    return site
  }

  it('[U07935] lands and recharges only beside an owned Drone Factory or Vehicle Workshop', () => {
    for (const type of ['droneFactory', 'vehicleWorkshop']) {
      const map = grid()
      const unit = createUnit(player, 'scoutQuadcopter', 5, 4)
      unit.quadcopterBattery = 3 * TILE_SIZE
      const site = placeSite(map, type)
      expect(orderQuadcopterRecharge(unit, site, map)).toBe(true)
      updateScoutQuadcopter(unit, map, 2000, new Map(), {})
      expect(unit).toMatchObject({ tileX: 7, tileY: 4, quadcopterBattery: TILE_SIZE, flightState: 'landing' })
      updateScoutQuadcopter(unit, map, 320)
      expect(unit.flightState).toBe('grounded')
      updateScoutQuadcopter(unit, map, 2000)
      expect(unit).toMatchObject({ flightState: 'grounded', quadcopterCharging: true })
      updateScoutQuadcopter(unit, map, 2000)
      expect(unit).toMatchObject({ flightState: 'airborne', quadcopterBattery: QUADCOPTER_BATTERY_DISTANCE,
        quadcopterCharging: false, quadcopterRechargeOrder: null })
    }
  })

  it('[U07936] rejects airport buildings, foreign or incomplete sites, occupied docking tiles and zero-range travel', () => {
    for (const [type, owner, finished] of [
      ['airstrip', player.owner, true], ['planeFactory', player.owner, true], ['helipad', player.owner, true],
      ['vehicleWorkshop', opponent.owner, true], ['droneFactory', player.owner, false]
    ]) {
      const map = grid()
      const site = placeSite(map, type, owner, finished)
      const unit = createUnit(player, 'supplyQuadcopter', 7, 4)
      unit.quadcopterBattery = TILE_SIZE
      expect(orderQuadcopterRecharge(unit, site, map)).toBe(false)
      Object.assign(unit, { quadcopterBattery: 0, flightState: 'grounded' })
      updateScoutQuadcopter(unit, map, 6000)
      expect(unit).toMatchObject({ flightState: 'grounded', quadcopterBattery: 0, quadcopterCharging: false })
    }
    const map = grid()
    const site = placeSite(map, 'droneFactory')
    const unit = createUnit(player, 'scoutQuadcopter', 6, 4)
    unit.quadcopterBattery = 0
    unit.flightState = 'grounded'
    expect(orderQuadcopterRecharge(unit, site, map)).toBe(false)
    updateScoutQuadcopter(unit, map, 6000)
    expect(unit).toMatchObject({ tileX: 6, quadcopterBattery: 0 })
    unit.tileX = 7
    unit.x = 7 * TILE_SIZE
    updateScoutQuadcopter(unit, map, 6000)
    expect(unit).toMatchObject({ tileX: 7, quadcopterBattery: QUADCOPTER_BATTERY_DISTANCE, flightState: 'airborne' })
    unit.quadcopterBattery = 1
    const occupied = grid().map(row => row.map(() => 1))
    expect(orderQuadcopterRecharge(unit, site, map, occupied)).toBe(false)
  })
})

it('[U07937] reserves flight distance and diverts to a reachable coast without exceeding 100 tiles of total flight', () => {
  const map = grid(230, 15)
  for (const row of map) for (let x = 70; x < row.length; x++) row[x] = { type: 'water' }
  const unit = createUnit(player, 'scoutQuadcopter', 5, 6)
  unit.moveTarget = { x: 205, y: 6 }
  let travelled = 0
  let diverted = false
  let overWater = false
  for (let frame = 0; frame < 6000 && unit.flightState !== 'grounded'; frame++) {
    const x = unit.x
    const y = unit.y
    updateScoutQuadcopter(unit, map, FRAME)
    travelled += Math.hypot(unit.x - x, unit.y - y)
    diverted ||= Boolean(unit.quadcopterDiversion)
    overWater ||= map[unit.tileY][unit.tileX].type === 'water'
  }
  expect(overWater).toBe(true)
  expect(diverted).toBe(true)
  expect(unit.flightState).toBe('grounded')
  expect(map[unit.tileY][unit.tileX].type).toBe('land')
  expect(travelled).toBeLessThanOrEqual(QUADCOPTER_BATTERY_DISTANCE + 1e-8)
  expect(travelled).toBeCloseTo(QUADCOPTER_BATTERY_DISTANCE, -1)
  expect(findQuadcopterShore([[{ type: 'land' }, { type: 'water' }, { type: 'land' }]], TILE_SIZE, 0, TILE_SIZE))
    .toEqual({ x: 0, y: 0 })
})

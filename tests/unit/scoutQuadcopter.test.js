import { describe, expect, it } from 'vitest'
import { assignAIQuadcopterOrders, nextQuadcopterForAI } from '../../src/ai/quadcopterStrategy.js'

import { TILE_SIZE, UNIT_PROPERTIES } from '../../src/config.js'
import { orderScoutSupply, orderQuadcopterStrike, updateScoutQuadcopter } from '../../src/game/scoutQuadcopter.js'
import { getUnitVisionRange, initializeShadowOfWar, updateShadowOfWar } from '../../src/game/shadowOfWar.js'
import { findAircraftProducer } from '../../src/production/aircraftProduction.js'
import { catalogForBuilding } from '../../src/ui/productionRadial/productionCatalog.js'
import { isAirborneCombatTarget } from '../../src/game/aircraftTargeting.js'

describe('Scout Quadcopter', () => {
  it('[U07569] only uses a completed living friendly Drone Factory and its build menu', () => {
    const owner = 'player1'
    const factory = { type: 'droneFactory', owner, health: 100, constructionFinished: true }
    const incomplete = { ...factory, constructionFinished: false }
    const enemy = { ...factory, owner: 'player2' }
    const sold = { ...factory, isBeingSold: true }
    const planeFactory = { ...factory, type: 'planeFactory' }
    const buildings = [incomplete, enemy, sold, planeFactory]
    expect(findAircraftProducer(buildings, 'scoutQuadcopter', owner)).toBeNull()
    expect(findAircraftProducer([...buildings, factory], 'scoutQuadcopter', owner)).toBe(factory)
    expect(catalogForBuilding('droneFactory').types).toEqual(['scoutQuadcopter', 'supplyQuadcopter', 'strikeQuadcopter'])
    expect(catalogForBuilding('planeFactory').types).not.toContain('scoutQuadcopter')
  })

  it('[U07570] flies directly over impassable terrain, caps its destination and holds on arrival', () => {
    const grid = [[{ type: 'land' }, { type: 'water' }, { type: 'rock' }]]
    const unit = { x: 0, y: 0, tileX: 0, tileY: 0, speed: UNIT_PROPERTIES.scoutQuadcopter.speed, moveTarget: { x: 99, y: -1 } }
    updateScoutQuadcopter(unit, grid, 0)
    expect(unit.x).toBe(0)
    for (let i = 0; i < 24; i++) updateScoutQuadcopter(unit, grid, 1000 / 60)
    expect(unit.tileX).toBe(1)
    for (let i = 0; i < 55; i++) updateScoutQuadcopter(unit, grid, 1000 / 60)
    expect(unit).toMatchObject({ x: TILE_SIZE * 2, y: 0, tileX: 2, tileY: 0, moveTarget: null })
  })

  it('[U07571] uses the owner’s standard fog system with a scouting vision radius', () => {
    expect(getUnitVisionRange({ type: 'scoutQuadcopter' })).toBe(9)
    expect(isAirborneCombatTarget({ type: 'scoutQuadcopter', flightState: 'airborne' })).toBe(true)
    const grid = Array.from({ length: 40 }, () => Array(40).fill({ type: 'land' }))
    const state = { shadowOfWarEnabled: true, humanPlayer: 'player1', buildings: [], mapGrid: grid }
    const unit = { type: 'scoutQuadcopter', owner: 'player2', health: 30, x: TILE_SIZE * 20, y: TILE_SIZE * 20 }
    initializeShadowOfWar(state, grid)
    updateShadowOfWar(state, [unit], grid)
    expect(state.visibilityMap[20][20].visible).toBe(false)
    unit.owner = 'player1'
    updateShadowOfWar(state, [unit], grid)
    expect(state.visibilityMap[20][28].visible).toBe(true)
    unit.x = TILE_SIZE * 4
    updateShadowOfWar(state, [unit], grid)
    expect(state.visibilityMap[20][28]).toEqual({ visible: false, discovered: true })
  })
})

describe('Quadcopter role separation', () => {
  const grid = Array.from({ length: 32 }, () => Array(32).fill({ type: 'land' }))
  const owner = 'player2'
  const state = { simulationTime: 0, explosions: [] }
  const quad = (type, id, extra = {}) => ({ id, type, owner, x: TILE_SIZE * 3, y: TILE_SIZE * 5, tileX: 3, tileY: 5, speed: 3, health: 35, ...extra })
  const supply = () => quad('supplyQuadcopter', 'supply', { supplyFuel: 700, maxSupplyFuel: 700, supplyAmmo: 60, maxSupplyAmmo: 60 })
  const receiver = (id = 'friendly') => ({ ...quad('tank_v3', id), gas: 0, maxGas: 1000, ammunition: 10, maxAmmunition: 100 })

  it('[U07572] switches supply tasks without double delivery and rejects enemy units and non-supply quadcopters', () => {
    const drone = supply()
    const ally = receiver()
    const enemy = { ...receiver('enemy'), owner: 'player1' }
    const units = new Map([[ally.id, ally], [enemy.id, enemy]])
    const recon = quad('scoutQuadcopter', 'recon', { supplyFuel: 10 })
    expect(orderScoutSupply(recon, ally, 'fuel', state)).toBe(false)
    expect(orderScoutSupply(drone, enemy, 'fuel', state)).toBe(false)
    expect(orderScoutSupply(drone, ally, 'fuel', state)).toBe(true)
    updateScoutQuadcopter(drone, grid, 100, units, state)
    expect(ally.gas).toBe(35)
    expect(ally.ammunition).toBe(10)
    expect(drone.supplyFuel).toBe(665)
    expect(orderScoutSupply(drone, ally, 'ammo', state)).toBe(true)
    updateScoutQuadcopter(drone, grid, 100, units, state)
    expect(drone.scoutSupplyOrder).toEqual({ targetId: ally.id, service: 'ammo' })
    expect(ally.gas).toBe(35)
    expect(ally.ammunition).toBe(13)
    expect(drone.supplyAmmo).toBe(57)
  })

  it('[U07573] consumes only the strike unit and applies its effect once to an enemy ground unit', () => {
    const drone = quad('strikeQuadcopter', 'strike')
    const ally = receiver()
    const enemy = { ...receiver('enemy'), owner: 'player1', health: 100, maxHealth: 100, crew: { driver: true, gunner: true } }
    const aircraft = { ...enemy, id: 'enemy-air', isAirUnit: true }
    const neutrals = { ...enemy, id: 'no-owner', owner: null }
    expect(orderQuadcopterStrike(drone, ally, state)).toBe(false)
    expect(orderQuadcopterStrike(drone, aircraft, state)).toBe(false)
    expect(orderQuadcopterStrike(drone, neutrals, state)).toBe(false)
    expect(orderQuadcopterStrike(quad('scoutQuadcopter', 'recon'), enemy, state)).toBe(false)
    expect(orderQuadcopterStrike(drone, enemy, state)).toBe(true)
    const byId = new Map([[enemy.id, enemy]])
    updateScoutQuadcopter(drone, grid, 100, byId, state)
    updateScoutQuadcopter(drone, grid, 100, byId, state)
    expect(drone.health).toBe(0)
    expect(enemy.health).toBe(10)
    expect(enemy.crew).toEqual({ driver: false, gunner: false })
    expect(ally.health).toBe(35)
  })

  it('[U07574] plans all three opposing-AI builds and uses recon, a delivery and a visible ground strike', () => {
    const factory = { type: 'droneFactory', owner, health: 100, constructionFinished: true, x: 2, y: 4, width: 3, height: 3 }
    const scouts = quad('scoutQuadcopter', 'recon')
    const provider = supply()
    const strike = quad('strikeQuadcopter', 'strike')
    const ally = receiver()
    const enemy = { ...receiver('enemy'), owner: 'player1', x: TILE_SIZE * 6, tileX: 6, health: 100 }
    expect(nextQuadcopterForAI(owner, [], [factory])).toBe('scoutQuadcopter')
    expect(nextQuadcopterForAI(owner, [scouts], [factory])).toBe('supplyQuadcopter')
    expect(nextQuadcopterForAI(owner, [scouts, provider], [factory])).toBe('strikeQuadcopter')
    expect(nextQuadcopterForAI(owner, [scouts, provider, strike], [factory])).toBeNull()
    const reported = []
    assignAIQuadcopterOrders(owner, [scouts, provider, strike, ally, enemy], [factory], grid, state,
      (unit, order) => reported.push([unit.id, order]))
    expect(reported).toEqual([['recon', 'move'], ['supply', 'scout_supply'], ['strike', 'attack']])
    expect(provider.scoutSupplyOrder).toEqual({ targetId: ally.id, service: 'fuel' })
    expect(strike.quadcopterStrikeOrder).toBe(enemy.id)
  })
})

import { describe, expect, it, vi } from 'vitest'
import { TILE_SIZE, UNIT_PROPERTIES } from '../../src/config.js'
import { advanceQuadcopterLanding, QUADCOPTER_BATTERY_DISTANCE } from '../../src/game/quadcopterBattery.js'
import { orderQuadcopterStrike, updateScoutQuadcopter } from '../../src/game/scoutQuadcopter.js'
import {
  findWaitAttackThreat, launchWaitAttackEngagement, orderQuadcopterWaitAttack, waitAttackTriggerDistance
} from '../../src/game/quadcopterWaitAttack.js'
import { applyMapAction } from '../../src/ui/mapActions/mapActionCommands.js'
import { getEffectiveFireRange } from '../../src/game/unitCombat/fireRange.js'

vi.mock('../../src/replaySystem.js', () => ({
  createReplayEntityReference: unit => ({ id: unit.id }), createReplayUnitReferences: ids => ids.map(id => ({ id })), recordReplayCommand: vi.fn()
}))

function grid(size = 40) {
  return Array.from({ length: size }, () => Array.from({ length: size }, () => ({ type: 'land' })))
}

function strike(id, owner, tileX, tileY, extra = {}) {
  return {
    id, type: 'strikeQuadcopter', owner, health: 35, maxHealth: 35,
    x: tileX * TILE_SIZE, y: tileY * TILE_SIZE, tileX, tileY,
    speed: UNIT_PROPERTIES.strikeQuadcopter.speed, flightState: 'airborne', altitude: 35,
    quadcopterBattery: QUADCOPTER_BATTERY_DISTANCE, ...extra
  }
}

function enemy(id, tileX, tileY, extra = {}) {
  return {
    id, type: 'tank', owner: 'player2', health: 100, maxHealth: 100,
    x: tileX * TILE_SIZE, y: tileY * TILE_SIZE, tileX, tileY,
    speed: UNIT_PROPERTIES.tank.speed, ...extra
  }
}

describe('strike quadcopter wait and attack', () => {
  const state = { simulationTime: 0, explosions: [], units: [] }

  it('[U15217] orders fly, land, and hold at the chosen tile', () => {
    const mapGrid = grid()
    const drone = strike('s1', 'player1', 5, 5)
    expect(orderQuadcopterWaitAttack(drone, 12, 10, mapGrid)).toBe(true)
    expect(drone).toMatchObject({ quadcopterWaitAttack: { tileX: 12, tileY: 10, phase: 'approach' }, moveTarget: { x: 12, y: 10 } })
    const unitsById = new Map([[drone.id, drone]])
    for (let i = 0; i < 240; i++) updateScoutQuadcopter(drone, mapGrid, 1000 / 60, unitsById, { ...state, units: [drone] })
    expect(drone).toMatchObject({ tileX: 12, tileY: 10, quadcopterWaitAttack: { tileX: 12, tileY: 10 } })
    expect(['landing', 'grounded']).toContain(drone.flightState)
    if (drone.flightState === 'landing') advanceQuadcopterLanding(drone, 400)
    expect(drone).toMatchObject({ flightState: 'grounded', quadcopterWaitAttack: { phase: 'holding', tileX: 12, tileY: 10 } })
  })

  it('[U15218] lifts off before the drone enters an approaching tank weapon range', () => {
    const mapGrid = grid()
    const drone = strike('s2', 'player1', 10, 10, { flightState: 'grounded', altitude: 0, quadcopterWaitAttack: { tileX: 10, tileY: 10, phase: 'holding' } })
    const farTank = enemy('far', 30, 10)
    state.units = [drone, farTank]
    const farRange = getEffectiveFireRange(farTank, drone, mapGrid)
    const farTrigger = waitAttackTriggerDistance(farTank, drone, mapGrid)
    const farDist = Math.hypot(farTank.x - drone.x, farTank.y - drone.y)
    expect(farDist).toBeGreaterThan(farRange)
    expect(farDist).toBeGreaterThan(farTrigger)
    expect(findWaitAttackThreat(drone, state, mapGrid)).toBeNull()

    const closeTank = enemy('close', 20, 10)
    state.units.push(closeTank)
    const closeDist = Math.hypot(closeTank.x - drone.x, closeTank.y - drone.y)
    const closeRange = getEffectiveFireRange(closeTank, drone, mapGrid)
    const closeTrigger = waitAttackTriggerDistance(closeTank, drone, mapGrid)
    expect(closeDist).toBeGreaterThan(closeRange)
    expect(closeDist).toBeLessThanOrEqual(closeTrigger)
    expect(findWaitAttackThreat(drone, state, mapGrid)).toBe(closeTank)

    const rocket = enemy('rocket', 18, 10, { type: 'rocketTank' })
    state.units.push(rocket)
    const rocketTrigger = waitAttackTriggerDistance(rocket, drone, mapGrid)
    expect(rocketTrigger).toBeGreaterThan(waitAttackTriggerDistance(closeTank, drone, mapGrid))
  })

  it('[U15219] engages with a normal strike after takeoff and cancels on manual move', () => {
    const mapGrid = grid()
    const drone = strike('s3', 'player1', 8, 8, { flightState: 'grounded', altitude: 0, quadcopterWaitAttack: { tileX: 8, tileY: 8, phase: 'holding' } })
    const foe = enemy('foe', 11, 8)
    state.units = [drone, foe]
    expect(launchWaitAttackEngagement(drone, foe, state)).toBe(true)
    expect(drone).toMatchObject({ flightState: 'airborne', quadcopterStrikeOrder: 'foe', quadcopterWaitAttack: null })
    const unitsById = new Map([[foe.id, foe], [drone.id, drone]])
    for (let i = 0; i < 80; i++) updateScoutQuadcopter(drone, mapGrid, 1000 / 60, unitsById, { ...state, units: [drone, foe] })
    expect(drone.health).toBe(0)
    expect(foe.health).toBeLessThan(100)

    const mover = strike('s4', 'player1', 4, 4)
    orderQuadcopterWaitAttack(mover, 6, 4, mapGrid)
    mover.moveTarget = { x: 20, y: 4 }
    mover.quadcopterWaitAttack = null
    expect(mover.quadcopterWaitAttack).toBeNull()
    expect(orderQuadcopterStrike(mover, foe, state)).toBe(true)
    expect(mover.quadcopterWaitAttack).toBeNull()
  })

  it('[U15220] rejects invalid tiles and wrong owners for map actions', () => {
    const mapGrid = grid()
    mapGrid[3][3].type = 'water'
    const drone = strike('s5', 'player1', 2, 2)
    const ctx = { units: [drone], buildings: [], mapGrid }
    expect(orderQuadcopterWaitAttack(drone, 3, 3, mapGrid)).toBe(false)
    expect(applyMapAction({ action: 'quadWaitAttackAt', x: 5 * TILE_SIZE, y: 5 * TILE_SIZE, entityIds: [drone.id] }, 'player2', ctx)).toBe(false)
    expect(applyMapAction({ action: 'quadWaitAttackAt', x: 5 * TILE_SIZE, y: 5 * TILE_SIZE, entityIds: [drone.id] }, 'player1', ctx)).toBe(true)
    expect(drone.quadcopterWaitAttack).toMatchObject({ tileX: 5, tileY: 5 })
  })
})

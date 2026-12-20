import { describe, expect, it, vi } from 'vitest'

vi.mock('../../src/units.js', () => ({
  findPathForOwner: (start, end) => [start, end]
}))

import { TILE_SIZE } from '../../src/config.js'
import { canDeliverQuadcopters, canPickUpQuadcopter, cancelQuadcopterRecovery, orderQuadcopterRecovery, orderQuadcopterRecoveryGroup, tickQuadcopterRecovery, updateCarriedQuadcopter } from '../../src/game/quadcopterRecovery.js'

const position = (unit, x, y) => Object.assign(unit, { x: x * TILE_SIZE, y: y * TILE_SIZE, tileX: x, tileY: y })

function fixture(type = 'droneFactory') {
  const tank = position({ id: 'tank', type: 'recoveryTank', owner: 'player1', health: 100 }, 2, 1)
  const drones = Array.from({ length: 6 }, (_v, i) => position({
    id: 'd' + i, type: 'scoutQuadcopter', isAirUnit: true, owner: 'player1',
    health: 100, flightState: 'grounded', quadcopterBattery: 0
  }, 2, 2))
  const site = { id: 'shop', type, owner: 'player1', health: 100,
    constructionFinished: true, x: 5, y: 5, width: 2, height: 2 }
  const mapGrid = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ type: 'land' })))
  for (let y = 5; y < 7; y++) for (let x = 5; x < 7; x++) mapGrid[y][x].building = site
  const context = { units: [tank, ...drones], buildings: [site], mapGrid, state: { simulationTime: 0 } }
  const byId = new Map(context.units.map(unit => [unit.id, unit]))
  const tick = () => tickQuadcopterRecovery(tank, context, byId)
  const pickup = drone => {
    expect(orderQuadcopterRecovery(tank, drone, 'pickup', context)).toBe(true)
    tick()
  }
  return { tank, drones, site, context, byId, tick, pickup }
}

describe('quadcopter recovery', () => {
  it('[U07942] collects five of six landed drones and unloads them uncharged onto unique orthogonal site tiles', () => {
    const { tank, drones, site, context, tick, pickup } = fixture()
    for (const drone of drones.slice(0, 5)) pickup(drone)
    expect(tank.quadRecoveryCargo).toHaveLength(5)
    expect(drones.slice(0, 5).every(drone => drone.embarkedOnId === tank.id)).toBe(true)
    expect(orderQuadcopterRecovery(tank, drones[5], 'pickup', context)).toBe(false)
    expect(drones[5].embarkedOnId).toBeUndefined()
    expect(orderQuadcopterRecovery(tank, site, 'deliver', context)).toBe(true)
    position(tank, tank.quadRecoveryOrder.x, tank.quadRecoveryOrder.y)
    tick()
    expect(tank.quadRecoveryCargo).toEqual([])
    expect(tank.quadRecoveryOrder).toBeNull()
    const unloaded = drones.slice(0, 5)
    expect(new Set(unloaded.map(drone => drone.tileX + ':' + drone.tileY)).size).toBe(5)
    for (const drone of unloaded) {
      expect(drone.embarkedOnId).toBeNull()
      expect(drone.quadcopterBattery).toBe(0)
      const dx = Math.max(site.x - drone.tileX, drone.tileX - (site.x + site.width - 1), 0)
      const dy = Math.max(site.y - drone.tileY, drone.tileY - (site.y + site.height - 1), 0)
      expect(dx + dy).toBe(1)
      expect([drone.tileX, drone.tileY]).not.toEqual([tank.tileX, tank.tileY])
    }
  })

  it('[U07943] rejects foreign or airborne cargo and nonoperational, airport or foreign sites', () => {
    const { tank, drones: [drone], pickup, site } = fixture()
    expect(canPickUpQuadcopter(tank, { ...drone, owner: 'player2' })).toBe(false)
    expect(canPickUpQuadcopter(tank, { ...drone, quadcopterBattery: 1 })).toBe(true)
    expect(canPickUpQuadcopter(tank, { ...drone, flightState: 'airborne' })).toBe(false)
    pickup(drone)
    expect(canDeliverQuadcopters(tank, { ...site, type: 'airstrip' })).toBe(false)
    expect(canDeliverQuadcopters(tank, { ...site, owner: 'player2' })).toBe(false)
    expect(canDeliverQuadcopters(tank, { ...site, isBeingSold: true })).toBe(false)
    expect(canDeliverQuadcopters(tank, { ...site, constructionFinished: false })).toBe(false)
  })

  it('[U07960] recovers a charged owned drone diagonally in reach without moving or draining it', () => {
    const { tank, drones: [drone], context, tick } = fixture()
    position(tank, 1, 1)
    drone.quadcopterBattery = 30
    expect(orderQuadcopterRecovery(tank, drone, 'pickup', context)).toBe(true)
    expect(tank.path).toEqual([])
    tick()
    expect(tank.quadRecoveryCargo).toEqual([drone.id])
    expect(drone.quadcopterBattery).toBe(30)
  })

  it('[U07961] resumes a deterministic batch through serialization and skips a target that takes off', () => {
    const { tank, drones, context, tick } = fixture()
    drones.forEach((drone, i) => position(drone, 2 + i, 2))
    expect(orderQuadcopterRecoveryGroup([tank], drones.toReversed(), context)).toHaveLength(1)
    expect(tank.quadRecoveryOrder.nextTargetIds).toEqual(drones.slice(1, 5).map(drone => drone.id))
    Object.assign(tank, JSON.parse(JSON.stringify(tank)))
    drones[1].flightState = 'airborne'
    while (tank.quadRecoveryOrder) {
      position(tank, tank.quadRecoveryOrder.x, tank.quadRecoveryOrder.y)
      tick()
    }
    expect(tank.quadRecoveryCargo).toEqual([drones[0], ...drones.slice(2, 5)].map(drone => drone.id))
    expect(drones[1].embarkedOnId).toBeUndefined()
    expect(drones[5].embarkedOnId).toBeUndefined()
  })

  it('[U07962] excludes crewless-offline and queued retrofit tanks from recovery groups', () => {
    const { tank, drones, context } = fixture()
    tank.crewlessInstalled = true
    expect(orderQuadcopterRecoveryGroup([tank], drones, context)).toEqual([])
    tank.crewlessActive = true
    tank.crewlessRetrofit = { factoryId: 'refit' }
    expect(orderQuadcopterRecoveryGroup([tank], drones, context)).toEqual([])
  })

  it('[U07944] keeps cargo through cancellation then drops it on carrier destruction or owner change', () => {
    const { tank, drones: [drone], pickup, site, context, byId, tick } = fixture('vehicleWorkshop')
    pickup(drone)
    expect(orderQuadcopterRecovery(tank, site, 'deliver', context)).toBe(true)
    expect(cancelQuadcopterRecovery(tank)).toBe(true)
    expect(tank.quadRecoveryCargo).toEqual([drone.id])
    tank.health = 0
    updateCarriedQuadcopter(drone, byId, context)
    tick()
    expect(drone.embarkedOnId).toBeNull()
    expect(tank.quadRecoveryCargo).toEqual([])
    tank.health = 100
    position(drone, 2, 2)
    pickup(drone)
    tank.owner = 'player2'
    updateCarriedQuadcopter(drone, byId, context)
    tick()
    expect(drone.quadRecoveryCarrierId).toBeNull()
    expect(drone.owner).toBe('player1')
    expect(tank.quadRecoveryCargo).toEqual([])
  })

  it('[U07945] preserves an in-progress delivery through DTO roundtrip and retries blocked unloading in sim time', () => {
    const { tank, drones: [drone], pickup, site, context, byId, tick } = fixture()
    pickup(drone)
    expect(orderQuadcopterRecovery(tank, site, 'deliver', context)).toBe(true)
    Object.assign(tank, JSON.parse(JSON.stringify(tank)))
    Object.assign(drone, JSON.parse(JSON.stringify(drone)))
    position(tank, tank.quadRecoveryOrder.x, tank.quadRecoveryOrder.y)
    for (const [x, y] of [[5, 4], [6, 4], [7, 5], [7, 6], [5, 7], [6, 7], [4, 5], [4, 6]]) {
      context.mapGrid[y][x].type = 'rock'
    }
    tick()
    expect(drone.embarkedOnId).toBe(tank.id)
    context.mapGrid[5][4].type = 'land'
    context.state.simulationTime = 500
    updateCarriedQuadcopter(drone, byId, context)
    tick()
    expect(drone.embarkedOnId).toBeNull()
    expect([drone.tileX, drone.tileY]).toEqual([4, 5])
  })
})

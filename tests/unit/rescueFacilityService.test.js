import { describe, expect, it, vi } from 'vitest'
import { addFixedOccupancy, addMovableOccupancy, movableOccupancyCount } from '../../src/game/occupancyTags.js'
import { createRescueSupportState, orderRescueFacility, updateRescueSupport, setRescueMove, readRescueSupportState } from '../../src/game/rescueSupport.js'
import { getRescueFacilityCenter, isRescueParkedAtFacility } from '../../src/game/rescueFacilityUtils.js'
import { isHelipadAvailableForUnit } from '../../src/utils/helipadUtils.js'
import { getUnitCost } from '../../src/utils.js'
vi.mock('../../src/sound.js', async importOriginal => ({ ...await importOriginal(), playSound: vi.fn() }))
const T = 32
function fixture(type = 'helipad') {
  const mapGrid = Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => ({ type: 'land' })))
  const occupancyMap = mapGrid.map(row => row.map(() => 0))
  const size = type === 'helipad' ? 2 : 3
  const facility = { id: 'facility', type, owner: 'player1', x: 8, y: 8, width: size, height: size, health: 100, constructionFinished: true }
  for (let y = facility.y; y < facility.y + size; y++) for (let x = facility.x; x < facility.x + size; x++) {
    mapGrid[y][x].building = facility; occupancyMap[y][x] = addFixedOccupancy(0, 1)
  }
  const unitsById = new Map()
  const state = { humanPlayer: 'player1', partyStates: [{ partyId: 'player1', owner: 'Owner', aiActive: false }, { partyId: 'player2', owner: 'AI', aiActive: true, lastConnectedAt: null, inviteToken: 'dormant' }], buildings: [facility], money: 10000 }
  const rescue = { id: 'rescue', type: 'rescueHelicopter', owner: 'player1', health: 40, maxHealth: 100, x: 5 * T, y: 5 * T, tileX: 5, tileY: 5, speed: 20, flightState: 'airborne', rescueSupport: createRescueSupportState(), isAirUnit: true }
  unitsById.set(rescue.id, rescue)
  let now = 0
  const tick = (count = 1) => { for (let i = 0; i < count; i++) { now += 100; for (const unit of unitsById.values()) if (unit.type === 'rescueHelicopter') updateRescueSupport(unit, unitsById, state, mapGrid, occupancyMap, 100, now) } }
  return { mapGrid, occupancyMap, facility, state, rescue, unitsById, tick }
}

describe('ordinary owned rescue service destinations', () => {
  it('[U15210] rejects unowned, unfinished, offline and connected-game new service orders', () => {
    const { facility, rescue, state } = fixture()
    expect(orderRescueFacility(rescue, { ...facility, owner: 'player2' }, state)).toBe(false)
    expect(orderRescueFacility(rescue, { ...facility, constructionFinished: false }, state)).toBe(false)
    expect(orderRescueFacility(rescue, { ...facility, powerDisconnected: true }, state)).toBe(false)
    expect(orderRescueFacility(rescue, facility, { ...state, multiplayerSession: { status: 'connected' } })).toBe(false)
    expect(orderRescueFacility(rescue, facility, state)).toBe(true)
  })
  it.each(['helipad', 'vehicleWorkshop'])('[U15211] charges only when landed and matches the existing paid repair rule on %s', type => {
    const { facility, rescue, state, tick, occupancyMap } = fixture(type)
    expect(orderRescueFacility(rescue, facility, state)).toBe(true)
    for (let i = 0; i < 80 && rescue.rescueSupport.facilityPhase !== 'repair'; i++) {
      tick()
      expect(rescue.health).toBe(40); expect(state.money).toBe(10000)
    }
    expect(isRescueParkedAtFacility(rescue, facility)).toBe(true)
    const pad = getRescueFacilityCenter(facility)
    expect(rescue.x + 16).toBeCloseTo(pad.x); expect(rescue.y + 16).toBeCloseTo(pad.y)
    for (let i = 0; i < 200 && rescue.rescueSupport.facilityPhase !== 'parked'; i++) tick()
    expect(rescue.health).toBe(100)
    expect(10000 - state.money).toBeCloseTo(Math.ceil(getUnitCost(rescue.type) * 0.3 * 0.6))
    expect(movableOccupancyCount(occupancyMap[rescue.tileY][rescue.tileX])).toBe(1)
  })
  it('[U15212] preserves the Hospital crew refill without charging repair and never overwrites an occupied pad', () => {
    const { facility, rescue, state, tick, occupancyMap, unitsById } = fixture('hospital')
    const pad = getRescueFacilityCenter(facility), tx = Math.floor(pad.x / T), ty = Math.floor(pad.y / T)
    rescue.rescueSupport.allotment = 0
    occupancyMap[ty][tx] = addMovableOccupancy(occupancyMap[ty][tx], 1)
    expect(orderRescueFacility(rescue, facility, state)).toBe(true)
    tick(50)
    expect(rescue.rescueSupport.allotment).toBe(0)
    expect(movableOccupancyCount(occupancyMap[ty][tx])).toBe(1)
    occupancyMap[ty][tx] = addMovableOccupancy(occupancyMap[ty][tx], -1)
    tick(50)
    expect(rescue.rescueSupport.allotment).toBe(1)
    expect(rescue.health).toBe(40); expect(state.money).toBe(10000)
    expect(unitsById.size).toBe(1)
  })
  it('[U15213] lets an occupied shared helipad become available only after ordinary rescue departure', () => {
    const { facility, rescue, state, tick, occupancyMap } = fixture()
    orderRescueFacility(rescue, facility, state)
    tick(200)
    expect(isHelipadAvailableForUnit(facility, [rescue], 'other-aircraft')).toBe(false)
    const old = { x: rescue.tileX, y: rescue.tileY }
    expect(setRescueMove(rescue, { x: 6, y: 6 })).toBe(true)
    tick(20)
    expect(isHelipadAvailableForUnit(facility, [rescue], 'other-aircraft')).toBe(true)
    expect(movableOccupancyCount(occupancyMap[old.y][old.x])).toBe(0)
  })
  it('[U15214] round trips the facility state and cancels safely if it loses power', () => {
    const { facility, rescue, state, tick, occupancyMap } = fixture('vehicleWorkshop')
    orderRescueFacility(rescue, facility, state)
    for (let i = 0; i < 80 && rescue.rescueSupport.facilityPhase !== 'repair'; i++) tick()
    tick(2)
    rescue.rescueSupport = readRescueSupportState({ rescueSupport: JSON.parse(JSON.stringify(rescue.rescueSupport)) })
    expect(rescue.rescueSupport.facilityPhase).toBe('repair')
    const health = rescue.health, paid = state.money, old = { x: rescue.tileX, y: rescue.tileY }
    facility.powerDisconnected = true
    tick(10)
    expect(rescue.rescueSupport.facilityId).toBeNull()
    expect(rescue.health).toBe(health); expect(state.money).toBe(paid)
    expect(movableOccupancyCount(occupancyMap[old.y][old.x])).toBe(0)
  })
  it('[U15215] does not land over an active workshop restoration or ordinary ground lift reservation', () => {
    const { facility, rescue, state, tick, unitsById } = fixture('vehicleWorkshop')
    facility.currentRestoration = { wreckId: 'ordinary-wreck' }
    orderRescueFacility(rescue, facility, state)
    tick(40)
    expect(rescue.flightState).toBe('airborne')
    delete facility.currentRestoration
    unitsById.set('ground', { id: 'ground', health: 100, type: 'tankerTruck', ordinaryWorkshopService: { workshopId: facility.id, phase: 'entering' } })
    tick(40)
    expect(rescue.flightState).toBe('airborne')
    unitsById.delete('ground')
    tick(100)
    expect(isRescueParkedAtFacility(rescue, facility)).toBe(true)
  })
  it('[U15216] a completed ordinary rescue vacates its one-place pad for the next own waiting rescue', () => {
    const { facility, rescue, state, tick, unitsById, occupancyMap } = fixture()
    orderRescueFacility(rescue, facility, state)
    tick(200)
    const second = { ...rescue, id: 'waiting-rescue', health: 50, tileX: 6, tileY: 6, x: 6 * T, y: 6 * T, flightState: 'airborne', groundedOccupancyApplied: false, rescueSupport: createRescueSupportState() }
    unitsById.set(second.id, second)
    orderRescueFacility(second, facility, state)
    tick(200)
    expect(isRescueParkedAtFacility(second, facility)).toBe(true)
    expect(isRescueParkedAtFacility(rescue, facility)).toBe(false)
    expect(movableOccupancyCount(occupancyMap[second.tileY][second.tileX])).toBe(1)
    expect(second.health).toBe(second.maxHealth)
  })

})

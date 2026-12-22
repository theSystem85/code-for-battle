import { describe, expect, it, vi } from 'vitest'
import { isCommandPerkActive } from '../../src/perks/perkState.js'
import { findAircraftProducer } from '../../src/production/aircraftProduction.js'
import { registerUnitWreck } from '../../src/game/unitWreckManager.js'
import { TILE_SIZE } from '../../src/config.js'
import { createRescueSupportState, canRescueCrew, orderRescueGroup, updateRescueSupport, setRescueAuto, readRescueSupportState } from '../../src/game/rescueSupport.js'
vi.mock('../../src/perks/perkState.js', () => ({ isCommandPerkActive: vi.fn(() => false) }))

function fixture() {
  const mapGrid = Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => ({ type: 'land' })))
  const occupancy = mapGrid.map(row => row.map(() => 0))
  const rescue = { id: 'rescue', type: 'rescueHelicopter', owner: 'player1', health: 100, x: TILE_SIZE, y: TILE_SIZE, tileX: 1, tileY: 1, speed: 20, rescueSupport: createRescueSupportState(), isAirUnit: true }
  const target = (id, x) => ({ id, owner: 'player1', health: 100, tileX: x, tileY: 4, crew: { driver: false, loader: true, commander: false } })
  const first = target('first', 8), second = target('second', 13)
  const hospital = { id: 'hospital', type: 'hospital', owner: 'player1', health: 100, constructionFinished: true, x: 2, y: 2, width: 2, height: 2 }
  const unitsById = new Map([rescue, first, second].map(unit => [unit.id, unit]))
  let now = 0
  const tick = (count = 1) => { for (let i = 0; i < count; i++) { now += 100; updateRescueSupport(rescue, unitsById, { buildings: [hospital] }, mapGrid, occupancy, 100, now) } }
  return { rescue, first, second, hospital, tick, unitsById, mapGrid, occupancy }
}

describe('unarmed fictional rescue support', () => {
  it('[U08971] serves exactly one queued friendly piece per allotment and lands at hospital before continuing', () => {
    const { rescue, first, second, tick } = fixture()
    expect(orderRescueGroup([rescue], [first, second])).toHaveLength(1)
    for (let i = 0; i < 80 && rescue.rescueSupport.allotment !== 0; i++) tick()
    expect(first.crew).toEqual({ driver: true, loader: true, commander: true })
    expect(second.crew.driver).toBe(false)
    expect(rescue.rescueSupport.allotment).toBe(0)
    expect(rescue.flightState).toBe('grounded')
    expect(rescue.canFire).toBe(false)
    for (let i = 0; i < 80 && rescue.rescueSupport.allotment === 0; i++) tick()
    expect(rescue.rescueSupport.allotment).toBe(1)
    expect(rescue.flightState).toBe('grounded')
    expect(second.crew.driver).toBe(false)
    for (let i = 0; i < 80 && !second.crew.driver; i++) tick()
    expect(second.crew.driver).toBe(true)
  })
  it('[U08972] defaults autonomous mode off, gates it on the perk, and rejects invalid service recipients', () => {
    const { rescue, first, tick } = fixture()
    expect(rescue.rescueSupport.auto).toBe(false)
    expect(setRescueAuto(rescue, true)).toBe(false)
    expect(canRescueCrew(rescue, { ...first, owner: 'other' })).toBe(false)
    expect(canRescueCrew(rescue, { ...first, crewlessInstalled: true })).toBe(false)
    tick(50)
    expect(first.crew.driver).toBe(false)
  })
  it('[U08973] round-trips the resource state without sharing mutable queue storage', () => {
    const { rescue, first } = fixture()
    orderRescueGroup([rescue], [first])
    const original = JSON.parse(JSON.stringify(rescue.rescueSupport))
    const read = readRescueSupportState({ rescueSupport: original })
    expect(read).toEqual(rescue.rescueSupport)
    read.queue.shift()
    expect(rescue.rescueSupport.queue).toEqual(['first'])
  })
  it('[U08976] only enables automatic resource service with the command perk and preserves its off default', () => {
    const { rescue, first, tick } = fixture()
    vi.mocked(isCommandPerkActive).mockReturnValue(true)
    try {
      expect(setRescueAuto(rescue, true)).toBe(true)
      expect(rescue.alertMode).toBe(true)
      for (let i = 0; i < 80 && !first.crew.driver; i++) tick()
      expect(first.crew.driver).toBe(true)
      expect(setRescueAuto(rescue, false)).toBe(true)
      expect(rescue.rescueSupport.auto).toBe(false)
    } finally { vi.mocked(isCommandPerkActive).mockReturnValue(false) }
  })
  it('[U08977] requires an operational owned helipad and hospital and creates no ground wreck', () => {
    const { rescue, hospital } = fixture()
    const helipad = { type: 'helipad', id: 'helipad', owner: rescue.owner, health: 100, constructionFinished: true }
    expect(findAircraftProducer([helipad], rescue.type, rescue.owner)).toBeNull()
    expect(findAircraftProducer([helipad, { ...hospital, powered: false }], rescue.type, rescue.owner)).toBeNull()
    expect(findAircraftProducer([helipad, hospital], rescue.type, rescue.owner)).toBe(helipad)
    const state = { unitWrecks: [] }
    expect(registerUnitWreck({ ...rescue, health: 0 }, state)).toBeNull()
    expect(state.unitWrecks).toEqual([])
  })

})

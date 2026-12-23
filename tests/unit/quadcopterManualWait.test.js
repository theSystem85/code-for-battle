import { describe, expect, it, vi } from 'vitest'
import { TILE_SIZE } from '../../src/config.js'
import { advanceQuadcopterLanding, parkQuadcopter, resumeParkedQuadcopter, QUADCOPTER_BATTERY_DISTANCE } from '../../src/game/quadcopterBattery.js'
import { rechargeGroundedQuadcopter } from '../../src/game/quadcopterRecharge.js'
import { applyMapAction } from '../../src/ui/mapActions/mapActionCommands.js'

vi.mock('../../src/replaySystem.js', () => ({
  createReplayEntityReference: unit => ({ id: unit.id }), createReplayUnitReferences: ids => ids.map(id => ({ id })), recordReplayCommand: vi.fn()
}))

function fixture() {
  const mapGrid = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => ({ type: 'land' })))
  const unit = { id: 'toy-quad', type: 'scoutQuadcopter', owner: 'player1', health: 100, x: TILE_SIZE, y: TILE_SIZE,
    tileX: 1, tileY: 1, flightState: 'airborne', altitude: 35, quadcopterBattery: 200, moveTarget: { x: 2, y: 1 } }
  return { unit, mapGrid }
}

describe('manual quadcopter parking', () => {
  it('[U09720] parks on its current land tile and only resumes when manually requested', () => {
    const { unit, mapGrid } = fixture()
    expect(parkQuadcopter(unit, mapGrid)).toBe(true)
    expect(unit).toMatchObject({ flightState: 'landing', quadcopterManualWait: true, moveTarget: null })
    expect(resumeParkedQuadcopter(unit)).toBe(false)
    advanceQuadcopterLanding(unit, 1000)
    expect(unit).toMatchObject({ flightState: 'grounded', altitude: 0, quadcopterBattery: 200 })
    rechargeGroundedQuadcopter(unit, mapGrid, 1000)
    expect(unit).toMatchObject({ flightState: 'grounded', quadcopterBattery: 200 })
    expect(resumeParkedQuadcopter(unit)).toBe(true)
    expect(unit).toMatchObject({ flightState: 'airborne', quadcopterManualWait: false, moveTarget: null, quadcopterBattery: 200 })
  })

  it('[U09721] rejects invalid terrain, carried units and depleted units', () => {
    const { unit, mapGrid } = fixture()
    mapGrid[1][1].type = 'water'
    expect(parkQuadcopter(unit, mapGrid)).toBe(false)
    mapGrid[1][1].type = 'land'
    unit.quadRecoveryCarrierId = 'truck'
    expect(parkQuadcopter(unit, mapGrid)).toBe(false)
    delete unit.quadRecoveryCarrierId
    unit.quadcopterBattery = 0
    expect(parkQuadcopter(unit, mapGrid)).toBe(false)
    unit.flightState = 'grounded'
    unit.quadcopterManualWait = true
    expect(resumeParkedQuadcopter(unit)).toBe(false)
  })

  it('[U09723] accepts a manual command only for the owning party', () => {
    const { unit, mapGrid } = fixture()
    const context = { units: [unit], buildings: [], mapGrid }
    const payload = { action: 'quadPark', entityIds: [unit.id] }
    expect(applyMapAction(payload, 'player2', context)).toBe(false)
    expect(unit.flightState).toBe('airborne')
    expect(applyMapAction(payload, 'player1', context)).toBe(true)
    advanceQuadcopterLanding(unit, 1000)
    expect(applyMapAction({ ...payload, action: 'quadResume' }, 'player2', context)).toBe(false)
    expect(unit.flightState).toBe('grounded')
    expect(applyMapAction({ ...payload, action: 'quadResume' }, 'player1', context)).toBe(true)
  })

  it('[U09722] does not automatically resume at a charging site when manually parked', () => {
    const { unit, mapGrid } = fixture()
    mapGrid[1][2].building = { id: 'shop', type: 'vehicleWorkshop', owner: 'player1', health: 100, constructionFinished: true }
    expect(parkQuadcopter(unit, mapGrid)).toBe(true)
    advanceQuadcopterLanding(unit, 1000)
    rechargeGroundedQuadcopter(unit, mapGrid, 10000)
    expect(unit).toMatchObject({ flightState: 'grounded', quadcopterBattery: QUADCOPTER_BATTERY_DISTANCE,
      quadcopterManualWait: true, quadcopterCharging: false })
    expect(resumeParkedQuadcopter(unit)).toBe(true)
  })
})

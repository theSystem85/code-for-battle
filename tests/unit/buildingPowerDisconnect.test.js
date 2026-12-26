import { describe, expect, it } from 'vitest'
import { updatePowerSupply } from '../../src/buildings.js'
import {
  applyRemoteBuildingPowerDisconnect,
  canToggleBuildingPowerDisconnect,
  effectiveBuildingGridPower,
  isOrdinaryCivilianBuildingOperational,
  applyLocalBuildingPowerDisconnect
} from '../../src/game/buildingPowerDisconnect.js'
import { updateGasStationLogic } from '../../src/game/gasStationLogic.js'

function baseState(buildings) {
  return {
    humanPlayer: 'player1',
    buildings,
    factories: [],
    simulationTime: 0,
    playerPowerSupply: 0,
    enemyPowerSupply: 0,
    powerSupplyByOwner: {}
  }
}

describe('building power disconnect', () => {
  it('[U11280] gates ordinary service buildings and grid contribution while disconnected', () => {
    const hospital = {
      id: 'h1',
      type: 'hospital',
      owner: 'player1',
      health: 100,
      width: 2,
      height: 2,
      x: 4,
      y: 4,
      constructionFinished: true,
      power: -20,
      serviceRadius: 3
    }
    const powerPlant = {
      id: 'p1',
      type: 'powerPlant',
      owner: 'player1',
      health: 100,
      width: 2,
      height: 2,
      x: 8,
      y: 8,
      constructionFinished: true,
      power: 200
    }
    const state = baseState([hospital, powerPlant])

    expect(applyLocalBuildingPowerDisconnect(hospital, 'player1', state, { notify: false })).toBe(true)
    updatePowerSupply(state.buildings, state)
    expect(hospital.powerDisconnected).toBe(true)
    expect(isOrdinaryCivilianBuildingOperational(hospital)).toBe(false)
    expect(hospital.powered).toBe(false)
    expect(effectiveBuildingGridPower(hospital)).toBe(0)
    expect(state.playerPowerSupply).toBe(200)

    expect(applyLocalBuildingPowerDisconnect(hospital, 'player1', state, { notify: false })).toBe(true)
    updatePowerSupply(state.buildings, state)
    expect(hospital.powerDisconnected).toBe(false)
    expect(isOrdinaryCivilianBuildingOperational(hospital)).toBe(true)
    expect(state.playerPowerSupply).toBe(180)
  })

  it('[U11281] rejects non-owned and ineligible buildings', () => {
    const turret = {
      id: 't1',
      type: 'turretGunV1',
      owner: 'player1',
      health: 100,
      constructionFinished: true,
      x: 0,
      y: 0,
      width: 1,
      height: 1
    }
    const hospital = {
      id: 'h2',
      type: 'hospital',
      owner: 'player2',
      health: 100,
      constructionFinished: true,
      x: 1,
      y: 1,
      width: 2,
      height: 2
    }
    const state = baseState([turret, hospital])
    expect(canToggleBuildingPowerDisconnect(turret, 'player1', state)).toBe(false)
    expect(canToggleBuildingPowerDisconnect(hospital, 'player1', state)).toBe(false)
  })

  it('[U11282] stops gas station service while offline and resumes after restore', () => {
    const station = {
      id: 'g1',
      type: 'gasStation',
      owner: 'player1',
      health: 100,
      width: 2,
      height: 2,
      x: 5,
      y: 5,
      constructionFinished: true,
      serviceRadius: 3
    }
    const unit = {
      id: 'u1',
      owner: 'player1',
      health: 100,
      maxGas: 100,
      gas: 10,
      x: 5 * 32 + 16,
      y: 5 * 32 + 16,
      tileX: 5,
      tileY: 5
    }
    const state = baseState([station])
    state.humanPlayer = 'player1'

    updateGasStationLogic([unit], state.buildings, state, 1000)
    expect(unit.gas).toBeGreaterThan(10)

    station.powerDisconnected = true
    applyRemoteBuildingPowerDisconnect(station, true)
    const gasAfterDisconnect = unit.gas
    updateGasStationLogic([unit], state.buildings, state, 1000)
    expect(unit.gas).toBe(gasAfterDisconnect)

    applyRemoteBuildingPowerDisconnect(station, false)
    updateGasStationLogic([unit], state.buildings, state, 1000)
    expect(unit.gas).toBeGreaterThan(gasAfterDisconnect)
  })

  it('[U11283] round-trips disconnected state through JSON save/load shape', () => {
    const building = {
      id: 'pp',
      type: 'powerPlant',
      owner: 'player1',
      health: 100,
      constructionFinished: true,
      powerDisconnected: true,
      x: 2,
      y: 2,
      width: 2,
      height: 2,
      power: 200
    }
    const restored = JSON.parse(JSON.stringify(building))
    const state = baseState([restored])
    updatePowerSupply(state.buildings, state)
    expect(restored.powerDisconnected).toBe(true)
    expect(restored.powered).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { updatePowerSupply } from '../../src/buildings.js'
import {
  applyRemoteBuildingPowerDisconnect,
  canToggleBuildingPowerDisconnect,
  effectiveBuildingGridPower,
  isOrdinaryCivilianBuildingOperational,
  isPowerDisconnectEligible,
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
  it('[U11284] gates ordinary service buildings and grid contribution while disconnected', () => {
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

  it('[U11285] rejects non-owned and ineligible buildings', () => {
    const wall = {
      id: 'w1',
      type: 'concreteWall',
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
    const street = { ...wall, id: 's1', type: 'street' }
    const state = baseState([wall, street, hospital])
    expect(canToggleBuildingPowerDisconnect(street, 'player1', state)).toBe(false)
    expect(canToggleBuildingPowerDisconnect(wall, 'player1', state)).toBe(false)
    expect(canToggleBuildingPowerDisconnect(hospital, 'player1', state)).toBe(false)
  })

  it('[U11286] stops gas station service while offline and resumes after restore', () => {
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

  it('[U11287] round-trips disconnected state through JSON save/load shape', () => {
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

it('[U13146] refreshes the desktop and mobile balance immediately using the real local click handler', async() => {
  const { buildingPowerDisconnectHandler } = await import('../../src/buildingPowerDisconnectHandler.js')
  const { addPowerIndicator } = await import('../../src/ui/energyBar.js')
  const hospital = { id: 'h-immediate', type: 'hospital', owner: 'player1', health: 100, constructionFinished: true, x: 2, y: 2, width: 2, height: 2, power: -20 }
  const plant = { id: 'p-immediate', type: 'powerPlant', owner: 'player1', health: 100, constructionFinished: true, x: 6, y: 6, width: 2, height: 2, power: 200 }
  const state = { ...baseState([hospital, plant]), powerDisconnectMode: true, scrollOffset: { x: 0, y: 0 } }
  const fixture = document.createElement('div')
  fixture.innerHTML = '<div id="energyBarContainer"></div><div id="mobileEnergyBar"></div><div id="mobileEnergyValue"></div>'
  document.body.append(fixture)
  try {
    updatePowerSupply(state.buildings, state)
    addPowerIndicator(state)
    const readBalance = () => [
      document.getElementById('energyText').textContent,
      document.getElementById('mobileEnergyValue').textContent
    ]
    expect(readBalance()).toEqual(['180 MW', '180 MW'])
    expect(state.playerTotalPowerProduction).toBe(200)
    expect(state.playerPowerConsumption).toBe(20)
    const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0 }) }
    const clickHospital = { clientX: 80, clientY: 80 }
    const clickPlant = { clientX: 208, clientY: 208 }
    expect(buildingPowerDisconnectHandler(clickHospital, state, canvas)).toBe(true)
    expect(readBalance()).toEqual(['200 MW', '200 MW'])
    expect(buildingPowerDisconnectHandler(clickHospital, state, canvas)).toBe(true)
    expect(readBalance()).toEqual(['180 MW', '180 MW'])
    expect(buildingPowerDisconnectHandler(clickPlant, state, canvas)).toBe(true)
    expect(readBalance()).toEqual(['-20 MW', '-20 MW'])
    expect(buildingPowerDisconnectHandler(clickPlant, state, canvas)).toBe(true)
    expect(readBalance()).toEqual(['180 MW', '180 MW'])
  } finally {
    fixture.remove()
  }
})

it('[U13160] allows ordinary zero-MW buildings and rejects roads, walls, unknown or incomplete structures', () => {
  const ordinary = { isBuilding: true, type: 'technologyResearchCenter', owner: 'player1', health: 100, constructionFinished: true, power: 0 }
  const state = baseState([ordinary])
  expect(isPowerDisconnectEligible(ordinary)).toBe(true)
  expect(isPowerDisconnectEligible({ type: 'street' })).toBe(false)
  expect(isPowerDisconnectEligible({ type: 'concreteWall' })).toBe(false)
  expect(isPowerDisconnectEligible({ type: 'unknown' })).toBe(false)
  expect(canToggleBuildingPowerDisconnect({ ...ordinary, constructionFinished: false }, 'player1', state)).toBe(false)
  expect(applyLocalBuildingPowerDisconnect(ordinary, 'player1', state, { notify: false })).toBe(true)
  expect(isOrdinaryCivilianBuildingOperational(ordinary)).toBe(false)
  expect(ordinary.powered).toBe(false)
  expect(effectiveBuildingGridPower(ordinary)).toBe(0)
  expect(applyLocalBuildingPowerDisconnect(ordinary, 'player1', state, { notify: false })).toBe(true)
  expect(isOrdinaryCivilianBuildingOperational(ordinary)).toBe(true)
  expect(ordinary.powered).toBe(true)
})

it('[U13161] preserves generic prerequisites, initial construction-yard accounting and workshop economy on restore', async() => {
  const { hasOperationalBuilding } = await import('../../src/production/researchCenterRequirements.js')
  const { getWorkshopUnitSalePrice } = await import('../../src/game/workshopUnitSales.js')
  const yard = { id: 'player1', isBuilding: true, type: 'constructionYard', owner: 'player1', health: 100, constructionFinished: true, power: 50 }
  const research = { id: 'research', isBuilding: true, type: 'technologyResearchCenter', owner: 'player1', health: 100, constructionFinished: true, power: 0 }
  const workshop = { id: 'workshop', type: 'vehicleWorkshop', owner: 'player1', health: 100, constructionFinished: true, power: -20, x: 2, y: 2, width: 3, height: 3 }
  const service = { type: 'harvester', owner: 'player1', health: 100, maxHealth: 100, x: 96, y: 96 }
  const state = baseState([yard, research, workshop])
  state.factories = [yard]
  const before = updatePowerSupply(state.buildings, state)
  const price = getWorkshopUnitSalePrice(service, [workshop], 'player1')
  expect(price).toBeGreaterThan(0)
  expect(hasOperationalBuilding(state.buildings, research.type, 'player1')).toBe(true)
  expect(applyLocalBuildingPowerDisconnect(yard, 'player1', state, { notify: false })).toBe(true)
  expect(applyLocalBuildingPowerDisconnect(research, 'player1', state, { notify: false })).toBe(true)
  expect(applyLocalBuildingPowerDisconnect(workshop, 'player1', state, { notify: false })).toBe(true)
  expect(updatePowerSupply(state.buildings, state)).toBe(0)
  expect(hasOperationalBuilding(state.buildings, research.type, 'player1')).toBe(false)
  expect(getWorkshopUnitSalePrice(service, [workshop], 'player1')).toBe(0)
  for (const building of state.buildings) expect(applyLocalBuildingPowerDisconnect(building, 'player1', state, { notify: false })).toBe(true)
  expect(updatePowerSupply(state.buildings, state)).toBe(before)
  expect(hasOperationalBuilding(state.buildings, research.type, 'player1')).toBe(true)
  expect(getWorkshopUnitSalePrice(service, [workshop], 'player1')).toBe(price)
})

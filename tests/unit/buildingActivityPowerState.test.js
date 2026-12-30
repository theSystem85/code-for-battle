import { describe, expect, it } from 'vitest'
import { buildingData } from '../../src/data/buildingData.js'
import { GRID_REQUIRED_BUILDING_TYPES, isBuildingActivityEnabled, syncAllBuildingPowerRuntimeFlags, applyRemoteBuildingPowerDisconnect } from '../../src/game/buildingPowerDisconnect.js'
import { advanceWallGate } from '../../src/game/wallGate.js'

const fixture = (type, owner = 'player1') => ({ type, owner, isBuilding: true, health: 100, constructionFinished: true })
const state = { humanPlayer: 'player1', powerSupplyByOwner: { player1: -10, player2: 25, player3: -15 } }

describe('game building activity power state', () => {
  it('[U98425] manual shutdown overrides the grid balance for all switchable building types', () => {
    for (const type of Object.keys(buildingData).filter(type => type !== 'street' && type !== 'concreteWall')) {
      const building = fixture(type, 'player2')
      expect(isBuildingActivityEnabled(building, state), type).toBe(true)
      applyRemoteBuildingPowerDisconnect(building, true, state)
      expect(isBuildingActivityEnabled(building, state), type).toBe(false)
      expect(building.isPowered, type).toBe(false)
      applyRemoteBuildingPowerDisconnect(building, false, state)
      expect(isBuildingActivityEnabled(building, state), type).toBe(true)
    }
  })

  it('[U98426] configured game building classes suspend on their own grid deficit and restore when balanced', () => {
    const types = GRID_REQUIRED_BUILDING_TYPES
    expect(types).toHaveLength(3)
    const buildings = types.flatMap(type => [fixture(type), fixture(type, 'player2'), fixture(type, 'player3')])
    const ordinary = fixture('vehicleFactory')
    syncAllBuildingPowerRuntimeFlags([...buildings, ordinary], state)
    for (const building of buildings) {
      const online = building.owner === 'player2'
      expect(isBuildingActivityEnabled(building, state)).toBe(online)
      expect(building.powered).toBe(online)
      expect(building.lowPower).toBe(!online)
    }
    expect(isBuildingActivityEnabled(ordinary, state)).toBe(true)
    for (const type of Object.keys(buildingData).filter(type => type.startsWith('turretGun'))) {
      expect(isBuildingActivityEnabled(fixture(type), state), type).toBe(true)
    }
    const recovered = { ...state, powerSupplyByOwner: { player1: 0, player2: 0, player3: 0 } }
    syncAllBuildingPowerRuntimeFlags(buildings, recovered)
    expect(buildings.every(building => isBuildingActivityEnabled(building, recovered) && building.powered && !building.lowPower)).toBe(true)
  })

  it('[U98427] a disconnected virtual gate freezes its animation and resumes without accumulating elapsed time', () => {
    const gate = { ...fixture('wallGateHorizontal'), x: 5, y: 5, width: 3, height: 1 }
    const traffic = [{ owner: 'player1', x: 5 * 32, y: 3 * 32, health: 100, moveTarget: { x: 5, y: 9 } }]
    advanceWallGate(gate, traffic, 0, {})
    gate.powerDisconnected = true
    advanceWallGate(gate, traffic, 1000, {})
    expect(gate.gateLowered).toBe(0)
    gate.powerDisconnected = false
    advanceWallGate(gate, traffic, 1150, {})
    expect(gate.gateLowered).toBe(0.5)
  })
})

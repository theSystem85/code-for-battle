import { describe, expect, it } from 'vitest'
import { queueManualBuildingRepair } from '../../src/game/manualBuildingRepair.js'

function fixture() {
  const building = { id: 'fixture', owner: 'player2', type: 'powerPlant', health: 100, maxHealth: 200, lastAttackedTime: 1234 }
  return { building, state: { buildings: [building], gamePaused: false } }
}

describe('authoritative manual guest building repair', () => {
  it('[U09657] queues an own damaged building with ordinary attack cooldown and never queues duplicates', () => {
    const { state, building } = fixture()
    expect(queueManualBuildingRepair(state, building, 'player2', 5000)).toBe(true)
    expect(state.buildingsAwaitingRepair).toHaveLength(1)
    expect(state.buildingsAwaitingRepair[0]).toMatchObject({ building, healthToRepair: 100, lastAttackedTime: 1234, initiatedByAI: false, isFactory: false })
    expect(state.buildingsAwaitingRepair[0].repairCost).toBeGreaterThan(0)
    expect(queueManualBuildingRepair(state, building, 'player2', 5000)).toBe(false)
    expect(state.buildingsAwaitingRepair).toHaveLength(1)
  })
  it('[U09658] rejects other owners, detached objects, walls, full health, sold/dead buildings and paused games', () => {
    for (const mutate of [
      (state, building) => { building.owner = 'player3' },
      state => { state.buildings = [] },
      (state, building) => { building.type = 'concreteWall' },
      (state, building) => { building.health = building.maxHealth },
      (state, building) => { building.health = 0 },
      (state, building) => { building.isBeingSold = true },
      state => { state.gamePaused = true },
      state => { state.mapEditMode = true }
    ]) {
      const { state, building } = fixture()
      mutate(state, building)
      expect(queueManualBuildingRepair(state, building, 'player2', 5000)).toBe(false)
      expect(state.buildingsAwaitingRepair).toBeUndefined()
    }
  })
})

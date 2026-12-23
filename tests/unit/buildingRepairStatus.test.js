import { describe, expect, it } from 'vitest'
import { readBuildingRepairStatus, makeOwnerRepairSnapshot, applyOwnerRepairSnapshot, projectOwnRepairs, markRepairCompleted } from '../../src/game/buildingRepairStatus.js'
import { createOwnerContextTracker } from '../../scripts/mcp/cfbCompactOwnerContext.mjs'
import { fixture } from '../../scripts/mcp/compactOwnerFixture.mjs'

const grant = '11111111-2222-4333-8444-555555555555'
const building = (owner, id) => ({ owner, id, type: 'powerPlant', x: 2, y: 3, health: 100, maxHealth: 200, lastAttackedTime: 3000 })
const setup = () => {
  const b = building('player1', 'own-id')
  const other = building('player2', 'other-id')
  const state = { gameInstanceId: 'repair-fixture', humanPlayer: 'player1', simulationTime: 4000, buildings: [b, other] }
  const binding = { instance: state.gameInstanceId, party: state.humanPlayer, contextGrant: grant }
  return { b, other, state, binding }
}
describe('existing repair lifecycle projection', () => {
  it('[U09780] preserves ordinary simulation cooldown and transitions without mutating queues', () => {
    const { state, b } = setup()
    expect(readBuildingRepairStatus(state, b)).toEqual({ status: 'damaged', cooldownSeconds: null })
    state.buildingsAwaitingRepair = [{ building: b, lastAttackedTime: 3000 }]
    expect(readBuildingRepairStatus(state, b)).toEqual({ status: 'queued_cooldown', cooldownSeconds: 9 })
    b.lastAttackedTime = 5000
    expect(readBuildingRepairStatus(state, b, 6000)).toEqual({ status: 'queued_cooldown', cooldownSeconds: 9 })
    expect(readBuildingRepairStatus(state, b, 15000)).toEqual({ status: 'queued', cooldownSeconds: 0 })
    expect(state.buildingsAwaitingRepair).toHaveLength(1)
    state.buildingsAwaitingRepair = []
    state.buildingsUnderRepair = [{ building: b }]
    expect(readBuildingRepairStatus(state, b).status).toBe('active')
    state.buildingsUnderRepair[0].paused = true
    expect(readBuildingRepairStatus(state, b).status).toBe('paused_funds')
    state.buildingsUnderRepair = []
    b.health = b.maxHealth
    markRepairCompleted(b)
    expect(readBuildingRepairStatus(state, b).status).toBe('finished')
  })
  it('[U09781] sends and accepts only the recipient own repair rows; unknown remote is explicit', () => {
    const { state, b, other } = setup()
    state.buildingsAwaitingRepair = [{ building: b, lastAttackedTime: 3000 }]
    expect(makeOwnerRepairSnapshot(state, 'player1')).toEqual([['own-id', 'queued_cooldown', 9]])
    expect(makeOwnerRepairSnapshot(state, 'player2')).toEqual([['other-id', 'damaged', null]])
    state.multiplayerSession = { isRemote: true, localRole: 'client' }
    expect(readBuildingRepairStatus(state, b).status).toBe('unknown_remote')
    applyOwnerRepairSnapshot(state, 'player1', [['own-id', 'queued_cooldown', 9], ['other-id', 'active', null]])
    expect(readBuildingRepairStatus(state, b).status).toBe('queued_cooldown')
    expect(readBuildingRepairStatus(state, other).status).toBe('unknown_remote')
    state.gameInstanceId = 'different'
    expect(readBuildingRepairStatus(state, b).status).toBe('unknown_remote')
  })
  it('[U09782] uses bounded read-only grant refs and compact repair deltas', () => {
    const { state, binding, b } = setup()
    const tracker = createOwnerContextTracker()
    const view = fixture()
    const projection = projectOwnRepairs(state, binding)
    expect(projection.rows).toHaveLength(1)
    expect(projection.rows[0][0]).toMatch(/^m[a-f0-9]{24}$/)
    expect(JSON.stringify(projection)).not.toContain('own-id')
    const start = tracker.build({ ...view, repairs: projection })
    state.buildingsAwaitingRepair = [{ building: b, lastAttackedTime: 3000 }]
    const step = tracker.build({ ...view, repairs: projectOwnRepairs(state, binding) }, { sinceRevision: start.revision })
    expect(step.changes.repairs.changed).toEqual([[projection.rows[0][0], 'powerPlant', 2, 3, 100, 200, 'queued_cooldown', 9]])
    expect(projectOwnRepairs(state, { ...binding, party: 'player2' })).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { planServiceAssignments, snapshotServiceQueue } from '../../src/game/serviceTaskAllocation.js'

describe('generic game service task allocation', () => {
  it('[U08978] distributes distinct compatible jobs into balanced ordered queues and ignores duplicate recipients', () => {
    const providers = [{ id: 'b', role: 'air' }, { id: 'a', role: 'land' }, { id: 'c', role: 'land' }]
    const targets = [{ id: '1' }, { id: '2', airOnly: true }, { id: '3' }, { id: '4' }, { id: '5' }]
    const plan = (provider, target) => target.airOnly && provider.role !== 'air' ? null : { cost: 1 }
    const result = planServiceAssignments(providers, [...targets, targets[0]], plan)
    expect(result.assignments.map(entry => [entry.unit.id, entry.targets.map(target => target.id)])).toEqual([
      ['a', ['1', '4']], ['b', ['2', '5']], ['c', ['3']]
    ])
    expect(planServiceAssignments([...providers].reverse(), targets, plan)).toEqual(result)
    expect(result.skippedTargets).toEqual([])
  })
  it('[U08979] preserves independent resource allocations and does not allocate ineligible targets', () => {
    const crew = { id: 'crew' }, fuel = { id: 'fuel' }, target = { id: 'target' }
    expect(planServiceAssignments([crew], [target], () => ({ cost: 0 })).assignments[0].targets).toEqual([target])
    expect(planServiceAssignments([fuel], [target], () => ({ cost: 0 })).assignments[0].targets).toEqual([target])
    expect(planServiceAssignments([fuel], [target], () => null).skippedTargets).toEqual([target])
  })
  it('[U08980] snapshots per-helper queue and restarts the current job before pending jobs when loading', () => {
    const unit = { utilityQueue: { mode: 'heal', currentTargetId: 'one', currentTargetType: 'unit', targets: [{ id: 'two', type: 'unit' }], source: 'user', lockedByUser: true } }
    const raw = snapshotServiceQueue(unit)
    expect(raw.currentTargetId).toBe('one')
    const restored = snapshotServiceQueue(unit, true)
    expect(restored.currentTargetId).toBeNull()
    expect(restored.targets.map(entry => entry.id)).toEqual(['one', 'two'])
    restored.targets.shift()
    expect(unit.utilityQueue.targets).toEqual([{ id: 'two', type: 'unit' }])
  })
})

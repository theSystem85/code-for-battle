import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/units.js', () => ({ findPathForOwner: vi.fn() }))
vi.mock('../../src/gameState.js', () => ({ gameState: { occupancyMap: [] } }))

import { findPathForOwner } from '../../src/units.js'
import { maintainRequestedServiceApproach } from '../../src/input/unitCommands/utilityHelpers.js'
import { TILE_SIZE } from '../../src/config.js'

const makeState = () => ({ simulationTime: 50, mapGrid: Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ type: 'land' }))) })
const makeRecipient = () => ({ id: 'target', tileX: 6, tileY: 6, x: TILE_SIZE * 6, y: TILE_SIZE * 6, path: [], movement: { isMoving: false } })
const makeProvider = () => ({
  tileX: 1, tileY: 1, x: TILE_SIZE, y: TILE_SIZE, owner: 'player1', path: [],
  utilityQueue: { mode: 'heal', currentTargetType: 'unit', currentTargetId: 'target', source: 'user', lockedByUser: true }
})

describe('ordinary explicit service re-approach', () => {
  beforeEach(() => {
    findPathForOwner.mockReset()
  })

  it('[U99861] waits while the recipient moves, then plans a fresh exact approach', () => {
    const state = makeState()
    const provider = makeProvider()
    const recipient = makeRecipient()
    recipient.movement.isMoving = true
    expect(maintainRequestedServiceApproach(provider, recipient, 'heal', state)).toBe(true)
    expect(findPathForOwner).not.toHaveBeenCalled()

    recipient.movement.isMoving = false
    findPathForOwner.mockImplementation((start, end) => [start, end])
    expect(maintainRequestedServiceApproach(provider, recipient, 'heal', state)).toBe(true)
    expect(provider.path).toEqual([provider.moveTarget])
    expect(provider.movePatienceResetRequested).toBe(true)
  })

  it('[U99862] retries blocked approaches at a bounded simulation-time interval', () => {
    const state = makeState()
    const provider = makeProvider()
    const recipient = makeRecipient()
    findPathForOwner.mockReturnValue([])
    expect(maintainRequestedServiceApproach(provider, recipient, 'heal', state)).toBe(true)
    const calls = findPathForOwner.mock.calls.length
    expect(calls).toBeGreaterThan(0)
    state.simulationTime += 500
    expect(maintainRequestedServiceApproach(provider, recipient, 'heal', state)).toBe(true)
    expect(findPathForOwner.mock.calls.length).toBe(calls)
    state.simulationTime += 500
    expect(maintainRequestedServiceApproach(provider, recipient, 'heal', state)).toBe(true)
    expect(findPathForOwner.mock.calls.length).toBeGreaterThan(calls)
  })

  it('[U99863] makes no new plan for an existing approach or ordinary automatic assignment', () => {
    const state = makeState()
    const provider = makeProvider()
    const recipient = makeRecipient()
    provider.path = [{ x: 2, y: 1 }]
    expect(maintainRequestedServiceApproach(provider, recipient, 'heal', state)).toBe(true)
    expect(findPathForOwner).not.toHaveBeenCalled()
    provider.utilityQueue.source = 'auto'
    provider.path = []
    expect(maintainRequestedServiceApproach(provider, recipient, 'heal', state)).toBe(false)
    expect(findPathForOwner).not.toHaveBeenCalled()
  })
})

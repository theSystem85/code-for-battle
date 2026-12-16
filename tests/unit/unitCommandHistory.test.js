import { describe, it, expect } from 'vitest'
import {
  observeUnitCommandSignals,
  getUnitCommandHistory,
  clearUnitCommandHistory,
  pruneUnitCommandHistory
} from '../../src/game/unitCommandHistory.js'

describe('unitCommandHistory', () => {
  it('[U04675] tracks move, attack, and retreat command signals and caps history', () => {
    const unit = {
      id: 'u1',
      owner: 'player1',
      moveTarget: null,
      target: null,
      isRetreating: false
    }

    const gameState = { humanPlayer: 'player1', partyStates: [] }

    observeUnitCommandSignals(unit, 1000, gameState)
    unit.moveTarget = { x: 10, y: 12 }
    observeUnitCommandSignals(unit, 1010, gameState)
    unit.target = { id: 'enemy-1' }
    observeUnitCommandSignals(unit, 1020, gameState)
    unit.isRetreating = true
    observeUnitCommandSignals(unit, 1030, gameState)

    const history = getUnitCommandHistory(unit.id)
    expect(history.some(entry => entry.type === 'move')).toBe(true)
    expect(history.some(entry => entry.type === 'attack')).toBe(true)
    expect(history.some(entry => entry.type === 'retreat_start')).toBe(true)

    clearUnitCommandHistory(unit.id)
    expect(getUnitCommandHistory(unit.id)).toEqual([])
  })

  it('[U04676] does not spam move logs for small intermediate sub-path changes', () => {
    const unit = {
      id: 'u2',
      owner: 'player1',
      moveTarget: { x: 10, y: 10 },
      target: null,
      isRetreating: false
    }
    const gameState = { humanPlayer: 'player1', partyStates: [] }

    observeUnitCommandSignals(unit, 1000, gameState)
    unit.moveTarget = { x: 10.5, y: 10.5 } // sub-path like adjustment
    observeUnitCommandSignals(unit, 1400, gameState)
    unit.moveTarget = { x: 11, y: 10.8 } // still not a new high-level target
    observeUnitCommandSignals(unit, 1800, gameState)

    const history = getUnitCommandHistory(unit.id)
    const moveEntries = history.filter(entry => entry.type === 'move')
    expect(moveEntries.length).toBe(1)

    clearUnitCommandHistory(unit.id)
  })

  it('[U04677] records reroute entries when path changes but move target stays the same', () => {
    const unit = {
      id: 'u3',
      owner: 'player1',
      moveTarget: { x: 20, y: 20 },
      target: null,
      isRetreating: false,
      path: [{ x: 5, y: 5 }, { x: 6, y: 5 }]
    }
    const gameState = { humanPlayer: 'player1', partyStates: [] }

    observeUnitCommandSignals(unit, 1000, gameState)
    unit.path = [{ x: 5, y: 6 }, { x: 6, y: 6 }]
    observeUnitCommandSignals(unit, 1700, gameState)

    const history = getUnitCommandHistory(unit.id)
    expect(history.some(entry => entry.type === 'reroute')).toBe(true)

    clearUnitCommandHistory(unit.id)
  })

  it('[U07546] reuses unchanged snapshots and detects edits, progress and cooldown changes', () => {
    const unit = { id: 'route', owner: 'player1', moveTarget: { x: 8, y: 9 }, path: [{ x: 1, y: 2 }, { x: 2, y: 2 }] }
    const observe = now => observeUnitCommandSignals(unit, now, { humanPlayer: 'player1' })
    const reroutes = () => getUnitCommandHistory(unit.id).filter(entry => entry.type === 'reroute')
    observe(1000)
    const saved = unit._lastObservedPathState
    unit.path = unit.path.map(point => ({ ...point }))
    unit.target = { id: 'enemy' }
    observe(1100)
    expect(unit._lastObservedPathState).toBe(saved)
    expect(getUnitCommandHistory(unit.id).some(entry => entry.type === 'attack')).toBe(true)
    unit.owner = 'player2'
    unit.path[1].y++
    observe(1200)
    expect(reroutes()).toMatchObject([{ source: 'ai', details: '8,9 via 1,2|2,3|len:2' }])
    unit.path[0].x++
    observe(1300)
    observe(1900)
    unit.path.shift()
    observe(2000)
    expect(reroutes()).toHaveLength(1)
    unit.path.length = 0
    observe(2100)
    const empty = unit._lastObservedPathState
    delete unit.path
    observe(3000)
    expect(unit._lastObservedPathState).toBe(empty)
    expect(reroutes()).toHaveLength(2)
    pruneUnitCommandHistory([])
    expect(getUnitCommandHistory(unit.id)).toEqual([])
  })
})

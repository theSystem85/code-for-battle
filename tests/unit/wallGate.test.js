import { describe, it, expect } from 'vitest'
import { advanceWallGate, gateAccessAllowed, gateOpenFor } from '../../src/game/wallGate.js'
import { buildingData } from '../../src/data/buildingData.js'

const gate = () => ({ type: 'wallGateHorizontal', owner: 'player1', health: 600, constructionFinished: true, x: 5, y: 5, width: 3, height: 1 })
const unit = { owner: 'player1', x: 5 * 32, y: 3 * 32, health: 100, moveTarget: { x: 5, y: 9 } }
describe('wall gate ordinary game traffic', () => {
  it('[U98410] lowers on friendly approach and raises after clear passage', () => {
    const g = gate()
    advanceWallGate(g, [unit], 0, {})
    advanceWallGate(g, [unit], 150, {})
    expect(g.gateLowered).toBe(0.5)
    advanceWallGate(g, [unit], 300, {})
    expect(gateOpenFor(g, 'player1', {})).toBe(true)
    advanceWallGate(g, [{ ...unit, y: 5 * 32, moveTarget: null }], 450, {})
    expect(g.gateLowered).toBe(1)
    advanceWallGate(g, [], 600, {})
    advanceWallGate(g, [], 750, {})
    expect(g.gateLowered).toBe(0)
  })
  it('[U98411] reserves three tiles in both orientations and limits passage to friendly traffic', () => {
    expect([buildingData.wallGateHorizontal.width, buildingData.wallGateHorizontal.height]).toEqual([3, 1])
    expect([buildingData.wallGateVertical.width, buildingData.wallGateVertical.height]).toEqual([1, 3])
    const g = gate()
    expect(gateAccessAllowed(g, 'player2', {})).toBe(false)
    expect(gateAccessAllowed(g, 'player', {})).toBe(true)
    expect(gateAccessAllowed({ ...g, constructionFinished: false }, 'player', {})).toBe(false)
    advanceWallGate(g, [{ ...unit, owner: 'player2' }], 0, {})
    advanceWallGate(g, [{ ...unit, owner: 'player2' }], 250, {})
    expect(g.gateLowered).toBe(0)
  })
})

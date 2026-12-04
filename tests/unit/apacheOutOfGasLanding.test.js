import { describe, expect, it } from 'vitest'
import { gameState } from '../../src/gameState.js'
import { updateUnitPosition } from '../../src/game/movementCore.js'

function emptyApache(overrides = {}) {
  return {
    id: 'apache-1',
    type: 'apache',
    x: 0,
    y: 0,
    gas: 0,
    outOfGasPlayed: true,
    flightState: 'grounded',
    altitude: 0,
    helipadLandingRequested: true,
    helipadTargetId: 'pad-1',
    movement: {
      velocity: { x: 0, y: 0 },
      targetVelocity: { x: 0, y: 0 },
      currentSpeed: 0,
      isMoving: false,
      rotation: 0
    },
    ...overrides
  }
}

describe('Apache out-of-gas helipad landing', () => {
  it('[U07481] keeps a pad landing that was already requested', () => {
    const previous = gameState.mapGrid
    gameState.mapGrid = [[{ type: 'grass' }]]
    const unit = emptyApache()
    try {
      updateUnitPosition(unit, gameState.mapGrid, null, 1000, [unit], gameState)
      expect(unit.helipadLandingRequested).toBe(true)
      expect(unit.helipadTargetId).toBe('pad-1')
    } finally {
      gameState.mapGrid = previous
    }
  })

  it('[U07482] still stops an empty apache that is not landing on a pad', () => {
    const previous = gameState.mapGrid
    gameState.mapGrid = [[{ type: 'grass' }]]
    const unit = emptyApache({ helipadTargetId: null })
    try {
      updateUnitPosition(unit, gameState.mapGrid, null, 1000, [unit], gameState)
      expect(unit.helipadLandingRequested).toBe(false)
    } finally {
      gameState.mapGrid = previous
    }
  })
})

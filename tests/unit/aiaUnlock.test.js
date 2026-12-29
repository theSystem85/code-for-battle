import { describe, it, expect } from 'vitest'

import '../setup.js'
import {
  evaluateAiaUnlock,
  describeAiaLockReason,
  resolveAiaOwnParty,
  resolveAiaOwnPowerNet,
  AIA_LOCK_REASON
} from '../../src/aia/aiaUnlock.js'

function building(overrides = {}) {
  return {
    id: overrides.id || `b-${Math.random().toString(36).slice(2)}`,
    type: 'aiCenter',
    owner: 'player1',
    x: 10,
    y: 10,
    width: 3,
    height: 3,
    health: 450,
    maxHealth: 450,
    constructionFinished: true,
    power: -130,
    ...overrides
  }
}

function stateWith(buildings, overrides = {}) {
  return {
    humanPlayer: 'player1',
    buildings,
    powerSupplyByOwner: { player1: 300 },
    ...overrides
  }
}

describe('AIA unlock evaluation', () => {
  it('[U11472] locks when the player owns no AI Center', () => {
    const result = evaluateAiaUnlock(stateWith([building({ type: 'powerPlant' })]))
    expect(result.unlocked).toBe(false)
    expect(result.reason).toBe(AIA_LOCK_REASON.NO_CENTER)
  })

  it('[U11473] ignores AI Centers owned by other parties', () => {
    const result = evaluateAiaUnlock(stateWith([building({ owner: 'player2' })]))
    expect(result.unlocked).toBe(false)
    expect(result.reason).toBe(AIA_LOCK_REASON.NO_CENTER)
    expect(result.centerCount).toBe(0)
  })

  it('[U11474] unlocks with a completed, living, connected and powered own AI Center', () => {
    const result = evaluateAiaUnlock(stateWith([building()]))
    expect(result.unlocked).toBe(true)
    expect(result.reason).toBeNull()
    expect(result.centerCount).toBe(1)
  })

  it('[U11475] normalizes the legacy player owner id', () => {
    expect(resolveAiaOwnParty({ humanPlayer: 'player' })).toBe('player1')
    const result = evaluateAiaUnlock(stateWith([building({ owner: 'player' })], { humanPlayer: 'player' }))
    expect(result.unlocked).toBe(true)
  })

  it('[U11476] stays locked while the AI Center is under construction', () => {
    const result = evaluateAiaUnlock(stateWith([building({ constructionFinished: false })]))
    expect(result.unlocked).toBe(false)
    expect(result.reason).toBe(AIA_LOCK_REASON.UNDER_CONSTRUCTION)
  })

  it('[U11477] relocks immediately when the AI Center is destroyed', () => {
    const result = evaluateAiaUnlock(stateWith([building({ health: 0 })]))
    expect(result.unlocked).toBe(false)
    expect(result.reason).toBe(AIA_LOCK_REASON.DESTROYED)
    expect(describeAiaLockReason(result.reason)).toMatch(/destroyed/i)
  })

  it('[U11478] relocks immediately when the AI Center is manually power-disconnected', () => {
    const result = evaluateAiaUnlock(stateWith([building({ powerDisconnected: true })]))
    expect(result.unlocked).toBe(false)
    expect(result.reason).toBe(AIA_LOCK_REASON.DISCONNECTED)
  })

  it('[U11479] relocks when the owner grid has insufficient power', () => {
    const result = evaluateAiaUnlock(stateWith([building()], {
      powerSupplyByOwner: { player1: -40 },
      lowEnergyMode: true
    }))
    expect(result.unlocked).toBe(false)
    expect(result.reason).toBe(AIA_LOCK_REASON.INSUFFICIENT_POWER)
  })

  it('[U11480] relocks when the AI Center is being sold', () => {
    const result = evaluateAiaUnlock(stateWith([building({ isBeingSold: true })]))
    expect(result.unlocked).toBe(false)
    expect(result.reason).toBe(AIA_LOCK_REASON.DESTROYED)
  })

  it('[U11481] unlocks again when power is restored', () => {
    const state = stateWith([building()], { powerSupplyByOwner: { player1: -40 } })
    expect(evaluateAiaUnlock(state).unlocked).toBe(false)
    state.powerSupplyByOwner.player1 = 120
    expect(evaluateAiaUnlock(state).unlocked).toBe(true)
  })

  it('[U11482] falls back to legacy player power totals', () => {
    const state = { humanPlayer: 'player1', buildings: [building()], powerSupply: 80 }
    expect(resolveAiaOwnPowerNet(state, 'player1')).toBe(80)
    expect(evaluateAiaUnlock(state).unlocked).toBe(true)
  })

  it('[U11483] describes every lock reason for the overlay', () => {
    for (const reason of Object.values(AIA_LOCK_REASON)) {
      expect(describeAiaLockReason(reason)).toBeTruthy()
    }
    expect(describeAiaLockReason(AIA_LOCK_REASON.INSUFFICIENT_POWER)).toMatch(/power/i)
  })
})

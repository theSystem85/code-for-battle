/**
 * FEAT-e011701c0c9e413aa30ac08afd441cd1 (#1404) prerequisite feed:
 * presentation-only civilian orbital payload completion events, gated to the
 * authoritative production completion path and referencing the owner's
 * existing own launch base.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  findOwnCivilianLaunchBase,
  getCivilianOrbitalRecentPayloadCompletions,
  recordCivilianOrbitalPayloadCompletionEvent,
  resetCivilianOrbitalPayloadCompletionEvents,
  subscribeCivilianOrbitalPayloadCompletion
} from '../../src/game/civilianOrbitalCompletionEvents.js'

function makeState(buildings = []) {
  return { buildings, simulationTime: 1234, gameTime: 12, frameCount: 34 }
}

beforeEach(() => {
  resetCivilianOrbitalPayloadCompletionEvents()
})

describe('civilian orbital completion events', () => {
  it('[U13016] ignores non-payload types and records nothing', () => {
    expect(recordCivilianOrbitalPayloadCompletionEvent({ type: 'powerPlant', owner: 'player1', state: makeState() })).toBeNull()
    expect(getCivilianOrbitalRecentPayloadCompletions()).toEqual([])
  })

  it('[U13017] freezes one event per completion and references the owner launch base', () => {
    const base = { id: 'launch-1', type: 'rocketLaunchBase', owner: 'player1', x: 10, y: 20, width: 3, height: 3, health: 300 }
    const state = makeState([base])
    const event = recordCivilianOrbitalPayloadCompletionEvent({ type: 'civilianSolarArray', owner: 'player', state })
    expect(event).toMatchObject({
      kind: 'civilian-orbital-payload-completed',
      type: 'civilianSolarArray',
      category: 'solar',
      owner: 'player1',
      launchBase: { id: 'launch-1', x: 10, y: 20, width: 3, height: 3 },
      simulationTime: 1234,
      gameTime: 12,
      frameCount: 34
    })
    expect(Object.isFrozen(event)).toBe(true)
    expect(getCivilianOrbitalRecentPayloadCompletions()).toEqual([event])
  })

  it('[U13018] finds only the owner living, non-selling launch base', () => {
    const state = makeState([
      { id: 'enemy-base', type: 'rocketLaunchBase', owner: 'player2', x: 0, y: 0, health: 300 },
      { id: 'dead-base', type: 'rocketLaunchBase', owner: 'player1', x: 1, y: 1, health: 0 },
      { id: 'selling-base', type: 'rocketLaunchBase', owner: 'player1', x: 2, y: 2, health: 300, isBeingSold: true },
      { id: 'own-base', type: 'rocketLaunchBase', owner: 'player', x: 3, y: 3, width: 2, height: 2, health: 300 }
    ])
    const found = findOwnCivilianLaunchBase(state, 'player1')
    expect(found).toMatchObject({ id: 'own-base', x: 3, y: 3 })
    expect(findOwnCivilianLaunchBase(makeState([]), 'player1')).toBeNull()
  })

  it('[U13019] accepts an explicit launchBase override including null', () => {
    const state = makeState([{ id: 'launch-1', type: 'rocketLaunchBase', owner: 'player1', x: 0, y: 0, health: 300 }])
    const override = recordCivilianOrbitalPayloadCompletionEvent({ type: 'civilianComputeStation', owner: 'player1', state, launchBase: null })
    expect(override.launchBase).toBeNull()
    expect(override.category).toBe('compute')
  })

  it('[U13020] notifies subscribers once per event and stops after unsubscribe', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeCivilianOrbitalPayloadCompletion(listener)
    const state = makeState()
    recordCivilianOrbitalPayloadCompletionEvent({ type: 'civilianSolarArray', owner: 'player1', state })
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    recordCivilianOrbitalPayloadCompletionEvent({ type: 'civilianSolarArray', owner: 'player1', state })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(() => subscribeCivilianOrbitalPayloadCompletion('not-a-function')).toThrow(TypeError)
  })

  it('[U13021] keeps the recent feed bounded and newest last', () => {
    const state = makeState()
    for (let index = 0; index < 20; index++) {
      recordCivilianOrbitalPayloadCompletionEvent({ type: 'civilianSolarArray', owner: 'player1', state })
    }
    const recent = getCivilianOrbitalRecentPayloadCompletions()
    expect(recent).toHaveLength(16)
    expect(recent[15]).toBe(getCivilianOrbitalRecentPayloadCompletions()[15])
    resetCivilianOrbitalPayloadCompletionEvents()
    expect(getCivilianOrbitalRecentPayloadCompletions()).toEqual([])
  })
})

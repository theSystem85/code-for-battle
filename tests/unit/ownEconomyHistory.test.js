import { describe, expect, it } from 'vitest'
import { createScopedProductionLedger } from '../../src/game/scopedProductionLedger.js'
import { markPilotActivation, observePilotQueueResult, observePilotCompletion, ownEconomyHistory, selectedOwnPilot } from '../../src/game/ownEconomyHistory.js'

const endpoint = { provider: 'jev-decision', model: 'own-model', baseUrl: 'private', prompt: 'private', key: 'secret' }
const button = {}
function fixture() {
  return {
    gameStarted: true, gameInstanceId: 'match', simulationTime: 1234, humanPlayer: 'player1',
    partyStates: [{ partyId: 'player1', owner: 'You', aiActive: false }],
    scopedProductionLedger: createScopedProductionLedger('player1')
  }
}

function submit(state, type, accepted = true) {
  const event = {}
  const item = { type, button }
  markPilotActivation(event, type, endpoint)
  observePilotQueueResult(state, event, type, button, accepted ? [item] : [])
  return item
}

describe('own pilot queue receipts', () => {
  it('[U99790] records only the matched item once, with separate simulation times', () => {
    const state = fixture()
    const item = submit(state, 'powerPlant')
    state.simulationTime = 5000
    observePilotCompletion(state, { ...item })
    expect(ownEconomyHistory(state)[0].completedAt).toBeNull()
    observePilotCompletion(state, item)
    state.simulationTime++
    observePilotCompletion(state, item)
    expect(ownEconomyHistory(state)).toEqual([{ type: 'powerPlant', model: 'jev-decision · own-model', at: 1234, accepted: true, completedAt: 5000 }])
    expect(JSON.stringify(state)).not.toContain('own-model')
  })

  it('[U99791] distinguishes a queue rejection from manual orders and ignored activations', () => {
    const state = fixture()
    markPilotActivation({}, 'hospital', endpoint)
    observePilotQueueResult(state, {}, 'hospital', button, [{ type: 'hospital', button }])
    submit(state, 'other')
    expect(ownEconomyHistory(state)).toEqual([])
    submit(state, 'hospital', false)
    expect(ownEconomyHistory(state)).toMatchObject([{ accepted: false, completedAt: null }])
  })

  it('[U99792] hides history and excludes writes outside the local human scope', () => {
    const state = fixture()
    submit(state, 'oreRefinery')
    for (const patch of [{ humanPlayer: 'player2' }, { replayMode: true }, { isSpectator: true }, { mapEditMode: true },
      { multiplayerSession: { localRole: 'host', status: 'connected' } }, { multiplayerSession: { isRemote: true } },
      { partyStates: [{ partyId: 'player1', owner: 'AI', aiActive: true }] }]) {
      const other = { ...state, ...patch }
      submit(other, 'hospital')
      expect(ownEconomyHistory(other)).toEqual([])
    }
    expect(ownEconomyHistory(state)).toHaveLength(1)
  })

  it('[U99793] drops attribution after load or match replacement', () => {
    const state = fixture()
    const item = submit(state, 'vehicleWorkshop')
    expect(ownEconomyHistory({ ...state, gameInstanceId: 'next' })).toEqual([])
    state.scopedProductionLedger = { ...state.scopedProductionLedger }
    observePilotCompletion(state, item)
    expect(ownEconomyHistory(state)).toEqual([])
  })

  it('[U99794] bounds history and excludes invalid simulation times', () => {
    const state = fixture()
    for (let i = 0; i < 25; i++) {
      state.simulationTime = i
      submit(state, 'hospital', false)
    }
    state.simulationTime = Infinity
    submit(state, 'powerPlant')
    expect(ownEconomyHistory(state)).toHaveLength(20)
    expect(ownEconomyHistory(state)[0].at).toBe(24)
    expect(ownEconomyHistory(state).at(-1).at).toBe(5)
  })

  it('[U99795] separates current settings from historical attribution and withholds both without a valid local ledger', () => {
    const state = fixture()
    const settings = { ownEconomyPilotEnabled: true, endpoint: { ...endpoint, model: 'next-model' } }
    submit(state, 'hospital')
    expect(selectedOwnPilot(state, settings)).toBe('jev-decision · next-model')
    expect(ownEconomyHistory(state)[0].model).toBe('jev-decision · own-model')
    for (const patch of [{ scopedProductionLedger: null }, { multiplayerSession: { localRole: 'host', status: 'idle', inviteToken: 'private' } }]) {
      const unsafe = { ...state, ...patch }
      expect(selectedOwnPilot(unsafe, settings)).toBeNull()
      expect(ownEconomyHistory(unsafe)).toEqual([])
    }
  })
})

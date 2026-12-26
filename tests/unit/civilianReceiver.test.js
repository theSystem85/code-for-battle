import { describe, expect, it } from 'vitest'
import { createCivilianOrbitalHoldings } from '../../src/game/civilianOrbitalPayloads.js'
import { describeCivilianReceiverCapacity, getCivilianReceiverCapacity } from '../../src/game/civilianReceiver.js'
import { buildingData } from '../../src/data/buildingData.js'

const owner = 'player1'
const fixture = (overrides = {}) => ({
  humanPlayer: owner,
  gameStarted: true,
  partyStates: [
    { partyId: owner, owner: 'Human', aiActive: false },
    { partyId: 'player2', owner: 'AI', aiActive: true }
  ],
  civilianOrbitalHoldings: { ...createCivilianOrbitalHoldings(owner), solar: 2, compute: 9 },
  buildings: [],
  playerPowerSupply: -50,
  playerTotalPowerProduction: 200,
  playerPowerConsumption: 250,
  ...overrides
})
const receiver = (overrides = {}) => ({
  type: 'civilianReceiverStation', owner, health: 200,
  constructionFinished: true, isBuilding: true, power: 0, ...overrides
})

describe('standalone fictional civilian receiver', () => {
  it('[U13940] reports installed arrays but zero available without a complete own connected receiver', () => {
    const state = fixture()
    expect(getCivilianReceiverCapacity(state)).toEqual({ installed: 200, available: 0, online: false })
    expect(describeCivilianReceiverCapacity(state)).toBe('Civilian: 0/200 units · offline')
    state.buildings.push(receiver({ constructionFinished: false }))
    expect(getCivilianReceiverCapacity(state).available).toBe(0)
    state.buildings[0].constructionFinished = true
    expect(getCivilianReceiverCapacity(state)).toEqual({ installed: 200, available: 200, online: true })
  })

  it('[U13941] disconnects and reconnects the counter without ever changing the shared grid or compute holdings', () => {
    const state = fixture({ buildings: [receiver()] })
    const before = { ...state, buildings: undefined }
    state.buildings[0].powerDisconnected = true
    expect(getCivilianReceiverCapacity(state).available).toBe(0)
    state.buildings[0].powerDisconnected = false
    expect(getCivilianReceiverCapacity(state).available).toBe(200)
    expect({ ...state, buildings: undefined }).toEqual(before)
    expect(state.civilianOrbitalHoldings.compute).toBe(9)
    expect(buildingData.civilianReceiverStation.power).toBe(0)
  })

  it('[U13942] ignores sold, destroyed and foreign receivers and never multiplies duplicate ground sites', () => {
    const state = fixture({ buildings: [receiver({ owner: 'player2' }), receiver({ isBeingSold: true }), receiver({ health: 0 })] })
    expect(getCivilianReceiverCapacity(state).available).toBe(0)
    state.buildings.push(receiver(), receiver())
    expect(getCivilianReceiverCapacity(state).available).toBe(200)
  })

  it('[U13943] keeps capacity unavailable outside the ordinary local owner scope', () => {
    const state = fixture({ buildings: [receiver()] })
    expect(getCivilianReceiverCapacity({ ...state, replayMode: true }).available).toBe(0)
    expect(getCivilianReceiverCapacity({ ...state, mapEditMode: true }).available).toBe(0)
    expect(getCivilianReceiverCapacity({ ...state, multiplayerSession: { isRemote: true } }).available).toBe(0)
    expect(getCivilianReceiverCapacity({ ...state, civilianOrbitalHoldings: createCivilianOrbitalHoldings('player2') }).available).toBe(0)
  })

  it('[U13944] receiver is ordinary limited construction gated by solar research, with no grid contribution', () => {
    expect(buildingData.civilianReceiverStation).toMatchObject({
      researchPerk: 'tc.orbit.solar', width: 3, height: 3, cost: 1500, power: 0, limit: 1
    })
  })
})

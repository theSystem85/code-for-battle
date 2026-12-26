import { describe, expect, it } from 'vitest'
import { createCivilianOrbitalHoldings } from '../../src/game/civilianOrbitalPayloads.js'
import { applyOwnerReceiverDisplaySnapshot, describeCivilianReceiverCapacity, getCivilianReceiverCapacity, makeOwnerReceiverDisplaySnapshot } from '../../src/game/civilianReceiver.js'
import { createOrbitalPurchaseAccount } from '../../src/game/orbitalPurchaseAuthority.js'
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
    expect(describeCivilianReceiverCapacity(state)).toBe('Orbital: 0/200 units · offline')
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

  it('[U15251] uses the owning dedicated host ledger without granting foreign or shared power', () => {
    const account = createOrbitalPurchaseAccount('match', owner)
    const other = createOrbitalPurchaseAccount('match', 'player2')
    account.counts.solar = 3
    other.counts.solar = 7
    const state = fixture({
      gameInstanceId: 'match', multiplayerSession: { localRole: 'host', isRemote: true, status: 'connected' },
      orbitalPurchaseRuntime: { scope: 'orbitalPurchaseRuntimeV1', matchId: 'match', accounts: { [owner]: account, player2: other } },
      buildings: [receiver({ owner: 'player2' })]
    })
    expect(getCivilianReceiverCapacity(state)).toEqual({ installed: 300, available: 0, online: false })
    state.buildings.push(receiver())
    expect(getCivilianReceiverCapacity(state)).toEqual({ installed: 300, available: 300, online: true })
    state.buildings[1].powerDisconnected = true
    expect(getCivilianReceiverCapacity(state).available).toBe(0)
    expect(state.playerPowerSupply).toBe(-50)
    expect(state.playerTotalPowerProduction).toBe(200)
    expect(state.playerPowerConsumption).toBe(250)
  })

  it('[U15252] uses only the current authenticated guest view and fails closed outside supported play', () => {
    const view = createOrbitalPurchaseAccount('host-match', owner)
    view.counts.solar = 4
    const state = fixture({
      gameInstanceId: 'guest-instance', multiplayerSession: { localRole: 'client', isRemote: true, status: 'connected' },
      civilianOrbitalHoldings: null,
      remoteOrbitalPurchaseView: { instance: 'guest-instance', view }, buildings: [receiver()]
    })
    const host = fixture({
      gameInstanceId: 'host-match', multiplayerSession: { localRole: 'host', isRemote: true, status: 'connected' },
      orbitalPurchaseRuntime: { scope: 'orbitalPurchaseRuntimeV1', matchId: 'host-match', accounts: { [owner]: view } },
      buildings: [receiver()]
    })
    const projection = makeOwnerReceiverDisplaySnapshot(host, owner, owner)
    expect(projection).toEqual({ owner, matchId: 'host-match', online: true })
    expect(makeOwnerReceiverDisplaySnapshot(host, owner, 'player2')).toBeNull()
    expect(getCivilianReceiverCapacity(state).available).toBe(0)
    expect(applyOwnerReceiverDisplaySnapshot(state, projection, false)).toBe(false)
    expect(getCivilianReceiverCapacity(state).available).toBe(0)
    expect(applyOwnerReceiverDisplaySnapshot(state, projection, true)).toBe(true)
    expect(getCivilianReceiverCapacity(state)).toEqual({ installed: 400, available: 400, online: true })
    host.buildings[0].powerDisconnected = true
    expect(applyOwnerReceiverDisplaySnapshot(state, makeOwnerReceiverDisplaySnapshot(host, owner, owner), true)).toBe(true)
    expect(getCivilianReceiverCapacity(state)).toEqual({ installed: 400, available: 0, online: false })
    host.buildings[0].powerDisconnected = false
    expect(applyOwnerReceiverDisplaySnapshot(state, makeOwnerReceiverDisplaySnapshot(host, owner, owner), true)).toBe(true)
    for (const flag of ['replayMode', 'mapEditMode', 'isSpectator']) {
      state[flag] = true
      expect(getCivilianReceiverCapacity(state).available).toBe(0)
      state[flag] = false
      expect(getCivilianReceiverCapacity(state).available).toBe(400)
    }
    state.gameInstanceId = 'new-instance'
    expect(getCivilianReceiverCapacity(state).available).toBe(0)
    state.gameInstanceId = 'guest-instance'
    state.remoteOrbitalPurchaseView.view = createOrbitalPurchaseAccount('host-match', 'player2')
    state.remoteOrbitalPurchaseView.view.counts.solar = 9
    expect(getCivilianReceiverCapacity(state)).toEqual({ installed: 0, available: 0, online: false })
  })

  it('[U13944] receiver is ordinary limited construction gated by solar research, with no grid contribution', () => {
    expect(buildingData.civilianReceiverStation).toMatchObject({
      researchPerk: 'tc.orbit.solar', width: 3, height: 3, cost: 1500, power: 0, limit: 1
    })
  })
})

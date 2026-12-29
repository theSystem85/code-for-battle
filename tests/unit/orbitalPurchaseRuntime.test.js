import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ordinaryOrbitalLaneSupported, readDedicatedOrbitalView, sameOrbitalOrderDisplay, ownOrbitalReturnPending } from '../../src/game/orbitalOrderView.js'
import { runOrbitalAuthorityStep } from '../../src/game/orbitalPurchaseIntegration.js'
import { chooseNominalOrbitalResearch } from '../../src/game/orbitalPurchaseAuthority.js'
import { gameState } from '../../src/gameState.js'
import { applyPerkPurchase, exportPerkState, grantPerkStars, resetPerkState } from '../../src/perks/perkState.js'
import { buildingData } from '../../src/data/buildingData.js'
import { createCivilianOrbitalHoldings, getCivilianOrbitalBuildBlock, getCivilianOrbitalOwnedCounts } from '../../src/game/civilianOrbitalPayloads.js'
import { activateOrbitalPurchaseRuntime, activateNpcOnlyOrbitalPurchaseRuntime, promoteNpcOnlyOrbitalPurchaseRuntime, applyRecordedOrbitalLanePromotion, hasPristineNpcOnlyHumanAccount, hasLegacyOrbitalOrders, serializeOrbitalPurchaseRuntime,
  restoreOrbitalPurchaseRuntime, resetOrbitalPurchaseRuntime, orbitalOwnerPowerModifier, acceptRemoteOrbitalOrder,
  acceptLocalOrbitalOrder, procureNominalNpcOrbitalOrders, applyRecordedOrbitalOrder, advanceOrbitalPurchaseRuntime, makeOwnerOrbitalSnapshot,
  applyOwnerOrbitalSnapshot, readOwnOrbitalOrderView } from '../../src/game/orbitalPurchaseRuntime.js'

const P1 = 'player1', P2 = 'player2', P3 = 'player3'
const MATCH = 'verified-host-fixture'
const SOLAR = 'civilianSolarArray'
const typeList = ['constructionYard', 'powerPlant', 'oreRefinery', 'vehicleFactory', 'technologyResearchCenter', 'rocketLaunchBase', 'spaceshipFactory']
const owners = [P1, P2, P3]
const emptyQueue = { buildingItems: [], currentBuilding: null, completedBuildings: [] }
const json = value => JSON.parse(JSON.stringify(value))
const purchase = (owner, sequence, type = SOLAR) => ({ owner, matchId: MATCH, action: 'enqueue', sequence, type })
const fixture = () => ({ gameInstanceId: MATCH, humanPlayer: P1, gameStarted: true, gameOver: false, gamePaused: false,
  multiplayerSession: { localRole: 'host', isRemote: true, status: 'connected' },
  partyStates: [{ partyId: P1, owner: 'Host', aiActive: false }, { partyId: P2, owner: 'Guest', aiActive: false, lastConnectedAt: 1 },
    { partyId: P3, owner: 'AI', aiActive: true }], money: 50000, defeatedPlayers: new Set(),
  buildings: owners.flatMap(owner => typeList.map(type => ({ owner, type, health: 100, constructionFinished: true, power: 0 }))),
  civilianOrbitalHoldings: createCivilianOrbitalHoldings(P1), perks: exportPerkState() })
const factories = () => owners.map(owner => ({ id: owner, owner, health: 100, budget: 50000 }))
function unlock(owner, payloadPerks = ['tc.orbit.solar']) {
  grantPerkStars({ owner }, 30)
  for (const perk of ['tc.foundation', 'tc.orbit', ...payloadPerks]) expect(applyPerkPurchase(owner, perk).ok).toBe(true)
}
function unlockedFixture() {
  unlock(P1); unlock(P2)
  return fixture()
}
beforeEach(() => {
  gameState.buildings = owners.map(owner => ({ owner, type: 'technologyResearchCenter', health: 100, constructionFinished: true }))
  resetPerkState()
})

describe('host adapter candidate for a dedicated abstract orbital order lane', () => {
  it('[U13860] fails closed on legacy partially paid orders and never activates an unauthenticated guest', () => {
    const state = unlockedFixture()
    const old = { ...emptyQueue, currentBuilding: { type: SOLAR }, buildingPaid: 800 }
    expect(hasLegacyOrbitalOrders(old)).toBe(true)
    expect(activateOrbitalPurchaseRuntime(state, old)).toBe('legacy-orders')
    expect(state.orbitalPurchaseRuntime).toBeUndefined()
    expect(state.money).toBe(50000)
    expect(activateOrbitalPurchaseRuntime(state, null)).toBe('legacy-orders')
    for (const session of [{ localRole: 'client', isRemote: true }, { localRole: 'client', isRemote: false }]) {
      const guest = { ...state, multiplayerSession: session }
      expect(activateOrbitalPurchaseRuntime(guest, emptyQueue)).toBe('unavailable')
      expect(guest.orbitalPurchaseRuntime).toBeUndefined()
    }
  })

  it('[U13861] migrates completed legacy counts once and keeps identical lane eligibility through disconnect', () => {
    const state = unlockedFixture()
    state.civilianOrbitalHoldings.solar = 3
    expect(activateOrbitalPurchaseRuntime(state, emptyQueue)).toBe('active')
    const first = state.orbitalPurchaseRuntime
    expect(first.accounts[P1].counts.solar).toBe(3)
    expect(first.accounts[P2].counts.solar).toBe(0)
    expect(first.accounts[P3].counts.solar).toBe(0)
    state.multiplayerSession = { localRole: 'host', isRemote: false, status: 'idle' }
    state.partyStates[1].lastConnectedAt = null
    expect(activateOrbitalPurchaseRuntime(state, emptyQueue)).toBe('active')
    expect(state.orbitalPurchaseRuntime).toBe(first)
    expect(getCivilianOrbitalBuildBlock({ multiplayerSession: { isRemote: true } })).toBeTruthy()
  })

  it('[U13862] authorizes only exact invited guests or host own manual actor and equal researched requirements', () => {
    unlock(P1)
    const state = fixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    expect(acceptRemoteOrbitalOrder(state, money, P2, purchase(P1, 1))).toMatchObject({ consumed: false })
    expect(acceptRemoteOrbitalOrder(state, money, P1, purchase(P1, 1))).toMatchObject({ consumed: false })
    expect(acceptRemoteOrbitalOrder(state, money, P3, purchase(P3, 1))).toMatchObject({ consumed: false })
    expect(acceptLocalOrbitalOrder(state, money, purchase(P2, 1))).toMatchObject({ consumed: false })
    expect(acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1))).toEqual({ code: 'requirements', consumed: true })
    expect(acceptLocalOrbitalOrder(state, money, purchase(P1, 1))).toEqual({ code: 'accepted', consumed: true })
    unlock(P2); state.perks = exportPerkState()
    expect(acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1))).toEqual({ code: 'duplicate', consumed: false })
    expect(acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 2))).toEqual({ code: 'accepted', consumed: true })
    expect(state.money).toBe(50000)
    expect(money[1].budget).toBe(50000)
  })

  it('[U13863] debits the actual existing host and guest wallets independently with identical prices and timing', () => {
    const state = unlockedFixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    acceptLocalOrbitalOrder(state, money, purchase(P1, 1))
    acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1))
    expect(advanceOrbitalPurchaseRuntime(state, money, 625)).toEqual([])
    const runtime = state.orbitalPurchaseRuntime
    expect(runtime.accounts[P1].active.paid).toBe(1000)
    expect(runtime.accounts[P2].active.paid).toBe(1000)
    expect(state.money).toBe(49000)
    expect(money[1].budget).toBe(49000)
    expect(money[0].budget).toBe(50000) // host did not charge its unrelated factory budget
    expect(money[2].budget).toBe(50000)
    expect(advanceOrbitalPurchaseRuntime(state, money, 625)).toEqual([
      { owner: P1, matchId: MATCH, type: SOLAR, sequence: 1, price: 2000, cargo: [SOLAR] },
      { owner: P2, matchId: MATCH, type: SOLAR, sequence: 1, price: 2000, cargo: [SOLAR] }
    ])
    expect(state.money).toBe(48000)
    expect(money[1].budget).toBe(48000)
    expect(advanceOrbitalPurchaseRuntime(state, money, 625)).toEqual([])
    expect(runtime.accounts[P1].counts.solar).toBe(1)
    expect(runtime.accounts[P2].counts.solar).toBe(1)
    expect(runtime.accounts[P3].counts.solar).toBe(0)
  })

  it('[U13864] uses each faction’s ordinary power ratio rather than the host’s or aggregated opponents’', () => {
    const state = unlockedFixture(), money = factories()
    const powerYard = buildingData.constructionYard.power
    state.buildings.find(building => building.owner === P2 && building.type === 'spaceshipFactory').power = -(powerYard * 2)
    expect(orbitalOwnerPowerModifier(state, money, P1)).toBe(1)
    expect(orbitalOwnerPowerModifier(state, money, P2)).toBe(0.5)
    expect(orbitalOwnerPowerModifier(state, money, P3)).toBe(1)
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    acceptLocalOrbitalOrder(state, money, purchase(P1, 1))
    acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1))
    advanceOrbitalPurchaseRuntime(state, money, 625)
    expect(state.orbitalPurchaseRuntime.accounts[P1].active.durationMs).toBe(1250)
    expect(state.orbitalPurchaseRuntime.accounts[P2].active.durationMs).toBe(2500)
    expect(state.money).toBe(49000)
    expect(money[1].budget).toBe(49500)
  })

  it('[U13865] round-trips both owner accounts with exact existing wallets, then refunds a cancellation once after reconnect', () => {
    const state = unlockedFixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1))
    advanceOrbitalPurchaseRuntime(state, money, 625)
    const saved = json(serializeOrbitalPurchaseRuntime(state))
    expect(saved.accounts[P2].active.paid).toBe(1000)
    const restored = restoreOrbitalPurchaseRuntime(saved)
    expect(restored).toEqual(saved)
    const resumed = { ...state, gameInstanceId: 'new-session-instance', orbitalPurchaseRuntime: restored }
    const cancel = { owner: P2, matchId: MATCH, action: 'cancel', sequence: 2, itemSequence: 1 }
    expect(acceptRemoteOrbitalOrder(resumed, money, P2, cancel)).toEqual({ code: 'accepted', consumed: true })
    expect(money[1].budget).toBe(50000)
    expect(acceptRemoteOrbitalOrder(resumed, money, P2, cancel)).toEqual({ code: 'duplicate', consumed: false })
    expect(money[1].budget).toBe(50000)
    expect(resumed.orbitalPurchaseRuntime.accounts[P2].counts.solar).toBe(0)
    expect(advanceOrbitalPurchaseRuntime(resumed, money, 1250)).toEqual([])
  })

  it('[U13866] rejects malformed stored owner accounts and disallows guest serialization or receipt disclosure', () => {
    const state = unlockedFixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    acceptLocalOrbitalOrder(state, money, purchase(P1, 1))
    advanceOrbitalPurchaseRuntime(state, money, 625)
    const saved = json(serializeOrbitalPurchaseRuntime(state))
    expect(restoreOrbitalPurchaseRuntime({ ...saved, accounts: { ...saved.accounts, [P2]: saved.accounts[P1] } })).toBeNull()
    expect(restoreOrbitalPurchaseRuntime({ ...saved, tick: -1 })).toBeNull()
    expect(makeOwnerOrbitalSnapshot(state, P1, P2)).toBeNull()
    const guest = makeOwnerOrbitalSnapshot(state, P2, P2)
    expect(guest.owner).toBe(P2)
    expect(guest.active).toBeNull()
    expect(guest).not.toHaveProperty('accounts')
    expect(guest).not.toHaveProperty('wallet')
    const remote = { ...state, multiplayerSession: { localRole: 'client', isRemote: false } }
    expect(serializeOrbitalPurchaseRuntime(remote)).toBeNull()
    expect(makeOwnerOrbitalSnapshot(remote, P2, P2)).toBeNull()
  })

  it('[U13868] installs only valid own host projections on the matching guest instance and never alters funds', () => {
    const state = unlockedFixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1))
    advanceOrbitalPurchaseRuntime(state, money, 625)
    const projection = makeOwnerOrbitalSnapshot(state, P2, P2)
    const guest = { humanPlayer: P2, gameInstanceId: 'guest-instance', money: 1234, multiplayerSession: { localRole: 'client', isRemote: true } }
    expect(applyOwnerOrbitalSnapshot(guest, projection, false)).toBe(false)
    expect(applyOwnerOrbitalSnapshot(guest, makeOwnerOrbitalSnapshot(state, P1, P1), true)).toBe(false)
    expect(applyOwnerOrbitalSnapshot(guest, { ...projection, active: { ...projection.active, paid: 0 } }, true)).toBe(false)
    expect(applyOwnerOrbitalSnapshot(guest, projection, true)).toBe(true)
    expect(readOwnOrbitalOrderView(guest)).toEqual(projection)
    expect(guest.money).toBe(1234)
    expect(guest.orbitalPurchaseRuntime).toBeUndefined()
    expect(applyOwnerOrbitalSnapshot(guest, { ...projection, matchId: 'old-match' }, true)).toBe(false)
    guest.gameInstanceId = 'new-guest-instance'
    expect(readOwnOrbitalOrderView(guest)).toBeNull()
    resetOrbitalPurchaseRuntime(guest)
    expect(guest.remoteOrbitalPurchaseView).toBeNull()
  })

  it('[U13867] reproduces recorded accepted purchase ticks while refusing live peer commands during replay', () => {
    const state = unlockedFixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    state.replayMode = true
    expect(acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1)).consumed).toBe(false)
    expect(applyRecordedOrbitalOrder(state, money, purchase(P2, 1))).toEqual({ code: 'accepted', consumed: true })
    expect(advanceOrbitalPurchaseRuntime(state, money, 1250)).toHaveLength(1)
    expect(money[1].budget).toBe(48000)
    expect(advanceOrbitalPurchaseRuntime(state, money, 1250)).toEqual([])
    resetOrbitalPurchaseRuntime(state)
    expect(state.orbitalPurchaseRuntime).toBeNull()
  })

  it('[U13874] defaults to ordinary multiplayer only and excludes unverified resumable builds', () => {
    const state = unlockedFixture(), money = factories()
    state.orbitalPurchaseLaneEnabled = true
    expect(ordinaryOrbitalLaneSupported()).toBe(true)
    expect(gameState.orbitalPurchaseLaneEnabled).toBe(true)
    const localOnly = { ...state, multiplayerSession: { localRole: 'host', isRemote: false, status: 'idle' }, partyStates: state.partyStates.map(party => ({ ...party, lastConnectedAt: null })) }
    runOrbitalAuthorityStep(localOnly, money, emptyQueue, 100)
    expect(localOnly.orbitalPurchaseRuntime).toBeUndefined()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    expect(readDedicatedOrbitalView(state)?.owner).toBe(P1)
    vi.stubEnv('VITE_CFB_RESUMABLE_MULTIPLAYER', '1')
    try {
      expect(ordinaryOrbitalLaneSupported()).toBe(false)
      expect(readDedicatedOrbitalView(state)).toBeNull()
      expect(makeOwnerOrbitalSnapshot(state, P2, P2)).toBeNull()
      expect(acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1))).toEqual({ code: 'unavailable', consumed: false })
      expect(advanceOrbitalPurchaseRuntime(state, money, 100)).toEqual([])
      resetOrbitalPurchaseRuntime(state)
      expect(state.orbitalPurchaseLaneEnabled).toBe(false)
      expect(activateOrbitalPurchaseRuntime(state, emptyQueue)).toBe('unavailable')
    } finally { vi.unstubAllEnvs() }
  })

  it('[U13879] idle authority steps reuse the empty receipt and leave tick/account identity unchanged', () => {
    const state = unlockedFixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    const runtime = state.orbitalPurchaseRuntime, account = runtime.accounts[P1]
    const first = advanceOrbitalPurchaseRuntime(state, money, 10)
    for (let frame = 0; frame < 60; frame++) expect(advanceOrbitalPurchaseRuntime(state, money, 10)).toBe(first)
    expect(first).toHaveLength(0)
    expect(runtime.tick).toBe(-1)
    expect(runtime.accounts[P1]).toBe(account)
    acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1))
    acceptLocalOrbitalOrder(state, money, purchase(P1, 1))
    expect(advanceOrbitalPurchaseRuntime(state, money, 625)).toBe(first)
    expect(runtime.tick).toBe(0)
    expect(runtime.accounts[P1].active.paid).toBe(1000)
    expect(runtime.accounts[P2].active.paid).toBe(1000)
    expect(advanceOrbitalPurchaseRuntime(state, money, 625)).toHaveLength(2)
    expect(runtime.tick).toBe(1)
    expect(advanceOrbitalPurchaseRuntime(state, money, 625)).toBe(first)
  })

  it('[U13880] unchanged private guest projections preserve view identity; real progress and outcomes invalidate it', () => {
    const state = unlockedFixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    const guest = { humanPlayer: P2, gameInstanceId: 'guest-instance', money: 1234, multiplayerSession: { localRole: 'client', isRemote: true } }
    const projection = () => makeOwnerOrbitalSnapshot(state, P2, P2)
    expect(applyOwnerOrbitalSnapshot(guest, projection(), true)).toBe(true)
    const idle = readOwnOrbitalOrderView(guest)
    for (let snapshot = 0; snapshot < 20; snapshot++) {
      expect(applyOwnerOrbitalSnapshot(guest, projection(), true)).toBe(true)
      expect(readOwnOrbitalOrderView(guest)).toBe(idle)
    }
    acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1))
    advanceOrbitalPurchaseRuntime(state, money, 625)
    expect(applyOwnerOrbitalSnapshot(guest, projection(), true)).toBe(true)
    const active = readOwnOrbitalOrderView(guest)
    expect(active).not.toBe(idle)
    expect(sameOrbitalOrderDisplay(active, { ...active, lastTick: 999 })).toBe(true)
    expect(sameOrbitalOrderDisplay(active, { ...active, active: { ...active.active, elapsedMs: 200 } })).toBe(false)
    advanceOrbitalPurchaseRuntime(state, money, 625)
    expect(applyOwnerOrbitalSnapshot(guest, projection(), true)).toBe(true)
    expect(readOwnOrbitalOrderView(guest)).not.toBe(active)
    expect(readOwnOrbitalOrderView(guest).counts.solar).toBe(1)
    expect(guest.money).toBe(1234)
  })

  it('[U13876] an eligible classic NPC uses the same nominal purchase admission and exact existing budget once', () => {
    unlock(P1); unlock(P2); unlock(P3, ['tc.orbit.solar', 'tc.orbit.compute', 'tc.orbit.observation', 'tc.orbit.broadband'])
    const state = fixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    const account = () => state.orbitalPurchaseRuntime.accounts[P3]
    const baseCount = state.buildings.length
    money[2].currentlyBuilding = 'powerPlant'
    expect(procureNominalNpcOrbitalOrders(state, money)).toEqual([])
    delete money[2].currentlyBuilding
    const facility = state.buildings.find(building => building.owner === P3 && building.type === 'rocketLaunchBase')
    facility.powerDisconnected = true
    expect(procureNominalNpcOrbitalOrders(state, money)).toEqual([])
    facility.powerDisconnected = false
    money[2].budget = 100
    expect(procureNominalNpcOrbitalOrders(state, money)).toEqual([])
    money[2].budget = 50000
    const first = procureNominalNpcOrbitalOrders(state, money)
    expect(first).toEqual([{ action: 'enqueue', type: SOLAR, owner: P3, matchId: MATCH, sequence: 1 }])
    expect(procureNominalNpcOrbitalOrders(state, money)).toEqual([])
    expect(account().queue).toHaveLength(1)
    expect(advanceOrbitalPurchaseRuntime(state, money, 100000)).toHaveLength(1)
    expect(account().counts.solar).toBe(1)
    expect(money[2].budget).toBe(48000)
    for (const [type, category] of [['civilianComputeStation', 'compute'], ['civilianEarthObservation', 'observation'], ['civilianBroadbandRelay', 'broadband']]) {
      expect(procureNominalNpcOrbitalOrders(state, money)).toEqual([])
      state.simulationTime = account().returnReadyAt
      expect(procureNominalNpcOrbitalOrders(state, money)[0].type).toBe(type)
      expect(advanceOrbitalPurchaseRuntime(state, money, 100000)).toHaveLength(1)
      expect(account().counts[category]).toBe(1)
    }
    expect(money[2].budget).toBe(34000)
    expect(procureNominalNpcOrbitalOrders(state, money)).toEqual([])
    expect(state.money).toBe(50000)
    expect(money[1].budget).toBe(50000)
    expect(state.buildings).toHaveLength(baseCount)
    expect(makeOwnerOrbitalSnapshot(state, P2, P2).counts.solar).toBe(0)
  })

  it('[U13877] never fabricates NPC research or queues human, LLM or replay purchases', () => {
    const state = unlockedFixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    expect(procureNominalNpcOrbitalOrders(state, money)).toEqual([])
    unlock(P3)
    state.perks = exportPerkState()
    const party = state.partyStates.find(value => value.partyId === P3)
    party.llmControlled = true
    expect(procureNominalNpcOrbitalOrders(state, money)).toEqual([])
    party.llmControlled = false
    party.owner = 'Human'; party.aiActive = false
    expect(procureNominalNpcOrbitalOrders(state, money)).toEqual([])
    party.owner = 'AI'; party.aiActive = true
    state.replayMode = true
    expect(procureNominalNpcOrbitalOrders(state, money)).toEqual([])
    state.replayMode = false
    expect(procureNominalNpcOrbitalOrders(state, money)).toHaveLength(1)
  })

  it('[U13878] the actual authority tick initiates an eligible nominal NPC order, but replay never chooses another', () => {
    unlock(P3)
    const state = fixture(), money = factories()
    state.orbitalPurchaseLaneEnabled = true
    state.frameCount = 59
    runOrbitalAuthorityStep(state, money, emptyQueue, 100000)
    expect(state.orbitalPurchaseRuntime.accounts[P3].counts.solar).toBe(0)
    state.frameCount = 60
    runOrbitalAuthorityStep(state, money, emptyQueue, 100000)
    expect(state.orbitalPurchaseRuntime.accounts[P3].counts.solar).toBe(1)
    expect(money[2].budget).toBe(48000)
    expect(applyPerkPurchase(P3, 'tc.orbit.compute').ok).toBe(true)
    state.perks = exportPerkState()
    state.replayMode = true
    state.frameCount = 120
    runOrbitalAuthorityStep(state, money, emptyQueue, 100000)
    expect(state.orbitalPurchaseRuntime.accounts[P3].counts.compute).toBe(0)
    expect(money[2].budget).toBe(48000)
  })

  it('[U13881] chooses individual nominal research only when parent, earned stars, facilities and funds are present', () => {
    unlock(P3, [])
    const state = fixture(), money = factories()
    activateOrbitalPurchaseRuntime(state, emptyQueue)
    const account = state.orbitalPurchaseRuntime.accounts[P3]
    const wallet = { owner: P3, balance: money[2].budget }
    const world = { ...state, authoritative: true, matchId: MATCH }
    const eligible = { owner: P3, perkId: 'tc.orbit.solar', expectedCost: 2 }
    expect(chooseNominalOrbitalResearch(account, wallet, world)).toEqual(eligible)
    const ledger = world.perks.owners[P3]
    const originalEarned = ledger.earned
    ledger.earned = ledger.spent + 1
    expect(chooseNominalOrbitalResearch(account, wallet, world)).toBeNull()
    ledger.earned = originalEarned
    expect(chooseNominalOrbitalResearch(account, { ...wallet, balance: 100 }, world)).toBeNull()
    const launch = state.buildings.find(b => b.owner === P3 && b.type === 'rocketLaunchBase')
    launch.constructionFinished = false
    expect(chooseNominalOrbitalResearch(account, wallet, world)).toBeNull()
    launch.constructionFinished = true
    launch.powerDisconnected = true
    expect(chooseNominalOrbitalResearch(account, wallet, world)).toBeNull()
    launch.powerDisconnected = false
    const originalOwned = [...ledger.owned]
    ledger.owned = ledger.owned.filter(id => id !== 'tc.orbit')
    expect(chooseNominalOrbitalResearch(account, wallet, world)).toBeNull()
    ledger.owned = originalOwned
    ledger.owned.push('tc.orbit.solar')
    expect(chooseNominalOrbitalResearch(account, wallet, world)).toBeNull() // buy the unlocked entry first
    expect(chooseNominalOrbitalResearch({ ...account, counts: { ...account.counts, solar: 1 } }, wallet, world))
      .toEqual({ owner: P3, perkId: 'tc.orbit.compute', expectedCost: 2 })
  })

  it('[U13882] keeps the human legacy queue and holdings separate from an eligible single-player NPC ledger, then promotes exactly once', () => {
    unlock(P1); unlock(P3)
    const state = fixture(), money = factories()
    state.multiplayerSession = { localRole: 'host', isRemote: false, status: 'idle' }
    state.partyStates[1] = { partyId: P2, owner: 'AI', aiActive: true }
    state.civilianOrbitalHoldings.solar = 3
    expect(activateNpcOnlyOrbitalPurchaseRuntime(state, money)).toBe('active')
    const runtime = state.orbitalPurchaseRuntime
    expect(runtime.npcOnly).toBe(true)
    expect(hasPristineNpcOnlyHumanAccount(runtime, P1)).toBe(true)
    expect(readDedicatedOrbitalView(state)).toBeNull()
    expect(readOwnOrbitalOrderView(state)).toBeNull()
    expect(makeOwnerOrbitalSnapshot(state, P2, P2)).toBeNull()
    expect(getCivilianOrbitalBuildBlock(state)).toBeNull()
    expect(getCivilianOrbitalOwnedCounts(state).solar).toBe(3)
    expect(acceptLocalOrbitalOrder(state, money, purchase(P1, 1))).toEqual({ code: 'unavailable', consumed: false })
    expect(procureNominalNpcOrbitalOrders(state, money)).toHaveLength(1)
    advanceOrbitalPurchaseRuntime(state, money, 625)
    const npc = runtime.accounts[P3]
    expect(npc.active.paid).toBe(1000)
    expect(money[2].budget).toBe(49000)
    expect(state.money).toBe(50000)
    const saved = json(serializeOrbitalPurchaseRuntime(state))
    expect(restoreOrbitalPurchaseRuntime(saved)).toEqual(saved)
    expect(restoreOrbitalPurchaseRuntime({ ...saved, npcOnly: 'true' })).toBeNull()
    state.multiplayerSession = { localRole: 'host', isRemote: true, status: 'connected' }
    const legacy = { ...emptyQueue, currentBuilding: { type: SOLAR } }
    expect(promoteNpcOnlyOrbitalPurchaseRuntime(state, legacy)).toBe(false)
    expect(state.orbitalPurchaseRuntime).toBe(runtime)
    expect(promoteNpcOnlyOrbitalPurchaseRuntime(state, emptyQueue)).toBe(true)
    expect(state.orbitalPurchaseRuntime.npcOnly).toBeUndefined()
    expect(state.orbitalPurchaseRuntime.accounts[P3]).toBe(npc)
    expect(state.orbitalPurchaseRuntime.tick).toBe(runtime.tick)
    expect(readDedicatedOrbitalView(state).counts.solar).toBe(3)
    expect(state.money).toBe(50000)
    expect(money[2].budget).toBe(49000)
    expect(promoteNpcOnlyOrbitalPurchaseRuntime(state, emptyQueue)).toBe(false)
  })

  it('[U13883] replays an exact recorded mode promotion and rejects forged or premature human/account changes', () => {
    unlock(P3)
    const state = fixture(), money = factories()
    state.multiplayerSession = { localRole: 'host', isRemote: false, status: 'idle' }
    state.partyStates[1] = { partyId: P2, owner: 'AI', aiActive: true }
    expect(activateNpcOnlyOrbitalPurchaseRuntime(state, money)).toBe('active')
    procureNominalNpcOrbitalOrders(state, money)
    advanceOrbitalPurchaseRuntime(state, money, 625)
    const prior = json(serializeOrbitalPurchaseRuntime(state))
    state.multiplayerSession = { localRole: 'host', isRemote: true, status: 'connected' }
    expect(promoteNpcOnlyOrbitalPurchaseRuntime(state, emptyQueue)).toBe(true)
    const recorded = json(serializeOrbitalPurchaseRuntime(state))
    state.orbitalPurchaseRuntime = restoreOrbitalPurchaseRuntime(prior)
    state.replayMode = true
    expect(applyRecordedOrbitalOrder(state, money, purchase(P1, 1))).toEqual({ code: 'unauthorized', consumed: false })
    const forged = json(recorded)
    forged.accounts[P3].counts.compute = 1
    expect(applyRecordedOrbitalLanePromotion(state, emptyQueue, forged)).toBe(false)
    expect(state.orbitalPurchaseRuntime.npcOnly).toBe(true)
    expect(applyRecordedOrbitalLanePromotion(state, { ...emptyQueue, currentBuilding: { type: SOLAR } }, recorded)).toBe(false)
    expect(applyRecordedOrbitalLanePromotion(state, emptyQueue, recorded)).toBe(true)
    expect(serializeOrbitalPurchaseRuntime(state)).toEqual(recorded)
    expect(money[2].budget).toBe(49000)
  })
})

it('[U15263] projects only the owning return state and ignores stale return snapshots at the guest', () => {
  const state = unlockedFixture(), money = factories()
  state.simulationTime = 5000
  activateOrbitalPurchaseRuntime(state, emptyQueue)
  expect(acceptRemoteOrbitalOrder(state, money, P2, purchase(P2, 1)).code).toBe('accepted')
  expect(advanceOrbitalPurchaseRuntime(state, money, 100000)).toHaveLength(1)
  const guest = { humanPlayer: P2, gameInstanceId: MATCH, gameStarted: true,
    multiplayerSession: { localRole: 'client', isRemote: true, status: 'connected', connectedAt: 1 } }
  const pending = makeOwnerOrbitalSnapshot(state, P2, P2)
  expect(pending.returnBlocked).toBe(true)
  expect(makeOwnerOrbitalSnapshot(state, P1, P1).returnBlocked).toBe(false)
  expect(makeOwnerOrbitalSnapshot(state, P2, P1)).toBeNull()
  expect(applyOwnerOrbitalSnapshot(guest, pending, true)).toBe(true)
  expect(ownOrbitalReturnPending(guest)).toBe(true)
  guest.simulationTime = pending.returnReadyAt + 50000
  expect(ownOrbitalReturnPending(guest)).toBe(true) // client clock does not override the host
  state.simulationTime = pending.returnReadyAt
  const finished = makeOwnerOrbitalSnapshot(state, P2, P2)
  expect(finished.returnBlocked).toBe(false)
  expect(applyOwnerOrbitalSnapshot(guest, finished, true)).toBe(true)
  expect(ownOrbitalReturnPending(guest)).toBe(false)
  expect(applyOwnerOrbitalSnapshot(guest, pending, true)).toBe(false)
  expect(ownOrbitalReturnPending(guest)).toBe(false)
})

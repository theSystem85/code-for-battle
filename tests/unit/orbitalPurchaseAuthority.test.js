import { beforeEach, describe, expect, it } from 'vitest'
import { ORBITAL_RETURN_SEQUENCE_MS } from '../../src/game/orbitalReturnTiming.js'
import { gameState } from '../../src/gameState.js'
import {
  advanceOrbitalPurchases, applyOrbitalPurchaseCommand, createOrbitalPurchaseAccount,
  projectOrbitalPurchaseAccount, restoreOrbitalPurchaseAccount
} from '../../src/game/orbitalPurchaseAuthority.js'
import { applyPerkPurchase, exportPerkState, grantPerkStars, resetPerkState } from '../../src/perks/perkState.js'
import { createCivilianOrbitalHoldings, getCivilianOrbitalBuildBlock } from '../../src/game/civilianOrbitalPayloads.js'

const MATCH = 'verified-fixture-match'
const P1 = 'player1'
const P2 = 'player2'
const SOLAR = 'civilianSolarArray'
const COMPUTE = 'civilianComputeStation'
const OBSERVATION = 'civilianEarthObservation'
const BROADBAND = 'civilianBroadbandRelay'
const ownership = [P1, P2]
const types = ['constructionYard', 'powerPlant', 'oreRefinery', 'vehicleFactory', 'technologyResearchCenter', 'rocketLaunchBase', 'spaceshipFactory']
const binding = owner => ({ matchId: MATCH, partyId: owner })
const wallet = (owner, balance = 50000) => ({ owner, balance })
const world = () => ({ authoritative: true, matchId: MATCH, gameStarted: true, gameOver: false, gamePaused: false,
  partyStates: ownership.map(partyId => ({ partyId })), defeatedPlayers: new Set(),
  buildings: ownership.flatMap(owner => types.map(type => ({ owner, type, health: 100, constructionFinished: true }))),
  buildingLaneAvailableByOwner: { [P1]: true, [P2]: true }, powerModifierByOwner: { [P1]: 1, [P2]: 1 }
})
const command = (owner, sequence, action = 'enqueue', extra = { type: SOLAR }) => ({ action, matchId: MATCH, owner, sequence, ...extra })
const withResearch = state => ({ ...state, perks: exportPerkState() })
const apply = (account, funds, state, sequence, action = 'enqueue', extra = { type: SOLAR }, actor = account.owner) =>
  applyOrbitalPurchaseCommand(account, funds, binding(actor), command(account.owner, sequence, action, extra), withResearch(state))
const advance = (result, state, simulationDeltaMs = 100000) => advanceOrbitalPurchases(result.account, result.wallet,
  { ...withResearch(state), tick: result.account.lastTick + 1 }, simulationDeltaMs)
const json = value => JSON.parse(JSON.stringify(value))

function unlock(owner, payloadPerks = ['tc.orbit.solar', 'tc.orbit.compute', 'tc.orbit.observation', 'tc.orbit.broadband']) {
  grantPerkStars({ owner }, 30)
  for (const perk of ['tc.foundation', 'tc.orbit', ...payloadPerks]) expect(applyPerkPurchase(owner, perk).ok).toBe(true)
}

beforeEach(() => {
  gameState.buildings = world().buildings
  resetPerkState()
})

describe('isolated authoritative orbital purchase transaction candidate', () => {
  it('[U13830] requires authenticated party, matching match, authoritative context, and owner wallet', () => {
    unlock(P1)
    const account = createOrbitalPurchaseAccount(MATCH, P1)
    const funds = wallet(P1)
    const state = world()
    const purchase = command(P1, 1)
    for (const result of [
      applyOrbitalPurchaseCommand(account, funds, binding(P2), purchase, state),
      applyOrbitalPurchaseCommand(account, funds, { ...binding(P1), matchId: 'old-match' }, purchase, state),
      applyOrbitalPurchaseCommand(account, wallet(P2), binding(P1), purchase, state),
      applyOrbitalPurchaseCommand(account, funds, binding(P1), { ...purchase, owner: P2 }, state),
      applyOrbitalPurchaseCommand(account, funds, binding(P1), purchase, { ...state, authoritative: false }),
      applyOrbitalPurchaseCommand(account, funds, binding(P1), purchase, { ...state, partyStates: [{ partyId: P2 }] })
    ]) {
      expect(result.code).toBe('unauthorized')
      expect(result.account).toBe(account)
      expect(result.account.lastSequence).toBe(0)
    }
    expect(funds.balance).toBe(50000)
  })

  it('[U13831] independently applies the same actual perk requirements for either party and rejects missing facilities', () => {
    const state = world()
    unlock(P1, ['tc.orbit.solar'])
    const host = createOrbitalPurchaseAccount(MATCH, P1)
    const guest = createOrbitalPurchaseAccount(MATCH, P2)
    expect(apply(host, wallet(P1), state, 1).code).toBe('accepted')
    expect(apply(guest, wallet(P2), state, 1).code).toBe('requirements')
    expect(apply(host, wallet(P1), state, 1, 'enqueue', { type: BROADBAND }).code).toBe('requirements')
    unlock(P2, ['tc.orbit.solar'])
    expect(apply(guest, wallet(P2), state, 1).code).toBe('accepted')
    state.buildings.find(building => building.type === 'spaceshipFactory' && building.owner === P2).powerDisconnected = true
    expect(apply(guest, wallet(P2), state, 1).code).toBe('requirements')
    expect(apply(host, wallet(P1), state, 1).code).toBe('accepted')
    state.buildings.find(building => building.type === 'spaceshipFactory' && building.owner === P2).powerDisconnected = false
    state.buildings.find(building => building.type === 'technologyResearchCenter' && building.owner === P2).constructionFinished = false
    expect(apply(guest, wallet(P2), state, 1).code).toBe('requirements')
    expect(apply(host, wallet(P1), state, 1).code).toBe('accepted')
  })

  it('[U13832] ignores forged quotes, timestamps, account fields and arbitrary purchase types', () => {
    unlock(P1)
    const account = createOrbitalPurchaseAccount(MATCH, P1)
    const state = world()
    const funds = wallet(P1)
    for (const forged of [{ price: 1 }, { simulationDeltaMs: 100000 }, { balance: 99000 }, { type: 'powerPlant' }]) {
      const result = applyOrbitalPurchaseCommand(account, funds, binding(P1), { ...command(P1, 1), ...forged }, state)
      expect(result.code).toBe('unauthorized')
      expect(result.account).toBe(account)
      expect(result.wallet).toBe(funds)
    }
  })

  it('[U13833] charges the exact price from owner counts and emits one completion after actual host ticks', () => {
    unlock(P1)
    const state = world()
    const account = createOrbitalPurchaseAccount(MATCH, P1)
    const funds = wallet(P1)
    const queued = apply(account, funds, state, 1)
    expect(queued.wallet).toBe(funds)
    expect(queued.account.queue).toHaveLength(1)
    const progressed = advance(queued, state, 625)
    expect(progressed.code).toBe('progress')
    expect(progressed.account.active.durationMs).toBe(1250)
    expect(progressed.account.active.paid).toBe(1000)
    expect(progressed.wallet.balance).toBe(49000)
    expect(progressed.account.counts.solar).toBe(0)
    const complete = advance(progressed, state, 625)
    expect(complete.account.counts.solar).toBe(1)
    expect(complete.wallet.balance).toBe(48000)
    expect(complete.event).toEqual({ matchId: MATCH, owner: P1, type: SOLAR, sequence: 1, price: 2000, cargo: [SOLAR] })
    expect(advance(complete, state).event).toBeNull()
    expect(apply(complete.account, complete.wallet, state, 1).code).toBe('duplicate')
    expect(funds.balance).toBe(50000)
    expect(account.counts.solar).toBe(0)
  })

  it('[U13834] uses independent category and faction price ladders for all four purchase entries', () => {
    unlock(P1)
    unlock(P2)
    const state = world()
    let host = { account: createOrbitalPurchaseAccount(MATCH, P1), wallet: wallet(P1) }
    let guest = { account: createOrbitalPurchaseAccount(MATCH, P2), wallet: wallet(P2) }
    const receipts = []
    for (const [index, type] of [SOLAR, SOLAR, COMPUTE, OBSERVATION, OBSERVATION, BROADBAND, BROADBAND].entries()) {
      state.simulationTime = host.account.returnReadyAt
      host = advance(apply(host.account, host.wallet, state, index + 1, 'enqueue', { type }), state)
      receipts.push(host.event.price)
    }
    guest = advance(apply(guest.account, guest.wallet, state, 1), state)
    expect(receipts).toEqual([2000, 1600, 2000, 10000, 10000, 2000, 1600])
    expect(host.account.counts).toEqual({ solar: 2, compute: 1, observation: 2, broadband: 2 })
    expect(host.wallet.balance).toBe(20800)
    expect(guest.event.price).toBe(2000)
    expect(guest.account.counts).toEqual({ solar: 1, compute: 0, observation: 0, broadband: 0 })
    expect(guest.wallet.balance).toBe(48000)
  })

  it('[U13835] refuses to advance progress or debit when owner funds, game, lane or prerequisites are blocked', () => {
    unlock(P1)
    const state = world()
    const account = createOrbitalPurchaseAccount(MATCH, P1)
    const queued = apply(account, wallet(P1, 100), state, 1)
    const noFunds = advance(queued, state, 625)
    expect(noFunds.code).toBe('funds')
    expect(noFunds.account.active).toMatchObject({ elapsedMs: 0, paid: 0 })
    expect(noFunds.wallet.balance).toBe(100)
    const funded = { account: noFunds.account, wallet: wallet(P1, 5000) }
    for (const blocked of [
      { ...state, gamePaused: true },
      { ...state, buildingLaneAvailableByOwner: { [P1]: false } },
      { ...state, buildings: state.buildings.filter(building => building.owner !== P1 || building.type !== 'rocketLaunchBase') },
      { ...state, defeatedPlayers: new Set([P1]) }
    ]) {
      const result = advance(funded, blocked)
      expect(result.wallet.balance).toBe(5000)
      expect(result.account.active.elapsedMs).toBe(0)
      expect(result.event).toBeNull()
    }
    expect(advance(funded, state).wallet.balance).toBe(3000)
  })

  it('[U13836] persists consumed sequence on rule rejection and rejects stale/gapped commands after reconnect', () => {
    const account = createOrbitalPurchaseAccount(MATCH, P1)
    const state = world()
    const funds = wallet(P1)
    const gap = apply(account, funds, state, 2)
    expect(gap.code).toBe('sequence-gap')
    expect(gap.account).toBe(account)
    const rejected = apply(account, funds, state, 1)
    expect(rejected.code).toBe('requirements')
    const restored = restoreOrbitalPurchaseAccount(json(rejected.account), MATCH, P1)
    expect(restored).toEqual(rejected.account)
    unlock(P1)
    expect(apply(restored, funds, state, 1).code).toBe('duplicate')
    expect(apply(restored, funds, state, 2).code).toBe('accepted')
  })

  it('[U13837] round-trips partial debit, pauses, refunds exactly once, and rejects duplicate cancellations', () => {
    unlock(P1)
    const state = world()
    const queued = apply(createOrbitalPurchaseAccount(MATCH, P1), wallet(P1), state, 1)
    const progress = advance(queued, state, 500)
    expect(progress.wallet.balance).toBe(49200)
    const restored = restoreOrbitalPurchaseAccount(json(progress.account), MATCH, P1)
    expect(restored).toEqual(progress.account)
    const paused = apply(restored, progress.wallet, state, 2, 'pause', {})
    expect(advance(paused, state).account.active).toEqual(paused.account.active)
    const resumed = apply(paused.account, paused.wallet, state, 3, 'resume', {})
    const cancel = apply(resumed.account, resumed.wallet, state, 4, 'cancel', { itemSequence: 1 })
    expect(cancel.wallet.balance).toBe(50000)
    expect(cancel.account.active).toBeNull()
    const cancelPaused = apply(paused.account, paused.wallet, state, 3, 'cancel', { itemSequence: 1 })
    expect(cancelPaused.account.paused).toBe(false)
    expect(cancelPaused.wallet.balance).toBe(50000)
    const queuedAgain = apply(cancelPaused.account, cancelPaused.wallet, state, 4)
    expect(advance(queuedAgain, state, 500).wallet.balance).toBe(49200)
    expect(cancel.account.counts.solar).toBe(0)
    expect(apply(cancel.account, cancel.wallet, state, 4, 'cancel', { itemSequence: 1 }).code).toBe('duplicate')
    expect(apply(cancel.account, cancel.wallet, state, 5, 'cancel', { itemSequence: 1 }).wallet.balance).toBe(50000)
    expect(advance(cancel, state).event).toBeNull()
  })

  it('[U13838] reproduces identical replay-style outcomes from accepted commands and host ticks', () => {
    unlock(P1)
    const state = world()
    const replay = () => {
      state.simulationTime = 0
      let x = apply(createOrbitalPurchaseAccount(MATCH, P1), wallet(P1), state, 1)
      x = apply(x.account, x.wallet, state, 2, 'enqueue', { type: COMPUTE })
      x = advance(x, state, 300)
      x = advance(x, state, 300)
      x = { account: restoreOrbitalPurchaseAccount(json(x.account), MATCH, P1), wallet: json(x.wallet) }
      x = advance(x, state, 650)
      const firstReceipt = x.event
      state.simulationTime = x.account.returnReadyAt
      x = advance(x, state, 900)
      x = advance(x, state, 350)
      return { x, firstReceipt }
    }
    expect(replay()).toEqual(replay())
    expect(replay().x.account.counts).toEqual({ solar: 1, compute: 1, observation: 0, broadband: 0 })
  })

  it('[U13839] sends a copied projection only to the same authenticated owner and match', () => {
    unlock(P1)
    const state = world()
    const queued = apply(createOrbitalPurchaseAccount(MATCH, P1), wallet(P1), state, 1)
    expect(projectOrbitalPurchaseAccount(queued.account, binding(P2))).toBeNull()
    expect(projectOrbitalPurchaseAccount(queued.account, { ...binding(P1), matchId: 'old' })).toBeNull()
    const projection = projectOrbitalPurchaseAccount(queued.account, binding(P1))
    expect(projection).not.toHaveProperty('wallet')
    projection.counts.solar = 42
    projection.queue[0].type = 'powerPlant'
    expect(queued.account.counts.solar).toBe(0)
    expect(queued.account.queue[0].type).toBe(SOLAR)
  })

  it('[U13840] migrates completed legacy counts only for their exact owner and rejects malformed state', () => {
    const legacy = { ...createCivilianOrbitalHoldings(P1), solar: 3, observation: 2, purchaseSequence: 9 }
    const account = createOrbitalPurchaseAccount(MATCH, P1, legacy)
    expect(account.counts).toEqual({ solar: 3, compute: 0, observation: 2, broadband: 0 })
    expect(createOrbitalPurchaseAccount(MATCH, P2, legacy)).toBeNull()
    expect(restoreOrbitalPurchaseAccount(account, MATCH, P2)).toBeNull()
    expect(restoreOrbitalPurchaseAccount(account, 'different', P1)).toBeNull()
    expect(restoreOrbitalPurchaseAccount({ ...account, counts: { ...account.counts, solar: -1 } }, MATCH, P1)).toBeNull()
    expect(restoreOrbitalPurchaseAccount({ ...account, lastSequence: 1, lastOutcome: 'accepted', queue: [{ type: SOLAR, sequence: 1 }, { type: COMPUTE, sequence: 1 }] }, MATCH, P1)).toBeNull()
  })

  it('[U13842] only consumes a qualified authoritative research snapshot, never browser-local global state', () => {
    const state = world()
    const account = createOrbitalPurchaseAccount(MATCH, P1)
    const funds = wallet(P1)
    unlock(P1)
    const authorized = withResearch(state)
    expect(applyOrbitalPurchaseCommand(account, funds, binding(P1), command(P1, 1), state).code).toBe('requirements')
    resetPerkState()
    expect(applyOrbitalPurchaseCommand(account, funds, binding(P1), command(P1, 1), authorized).code).toBe('accepted')
  })

  it('[U13843] rejects a duplicate host tick after persisted recovery without a second debit or completion', () => {
    unlock(P1)
    const state = world()
    const queued = apply(createOrbitalPurchaseAccount(MATCH, P1), wallet(P1), state, 1)
    const progressed = advance(queued, state, 625)
    const recovered = restoreOrbitalPurchaseAccount(json(progressed.account), MATCH, P1)
    const duplicate = advanceOrbitalPurchases(recovered, progressed.wallet, { ...withResearch(state), tick: recovered.lastTick }, 100000)
    expect(duplicate.code).toBe('duplicate-tick')
    expect(duplicate.account).toBe(recovered)
    expect(duplicate.wallet.balance).toBe(49000)
    expect(duplicate.event).toBeNull()
    expect(advance(duplicate, state, 625).event.price).toBe(2000)
  })

  it('[U13841] rejects malformed restored payment state and enforces bounded queue without changing the existing multiplayer guard', () => {
    unlock(P1)
    const state = world()
    let result = { account: createOrbitalPurchaseAccount(MATCH, P1), wallet: wallet(P1) }
    for (let sequence = 1; sequence <= 20; sequence++) result = apply(result.account, result.wallet, state, sequence)
    expect(apply(result.account, result.wallet, state, 21).code).toBe('queue-full')
    const progress = advance(result, state, 500)
    const corrupt = { ...progress.account, active: { ...progress.account.active, paid: 0 } }
    expect(restoreOrbitalPurchaseAccount(corrupt, MATCH, P1)).toBeNull()
    expect(getCivilianOrbitalBuildBlock({ multiplayerSession: { isRemote: true } })).toBeTruthy()
  })
})

it('[U15262] blocks all new orbital types after one full batch and holds an earlier order without charging it', () => {
  unlock(P1); unlock(P2)
  const state = { ...world(), simulationTime: 4000 }
  let x = { account: createOrbitalPurchaseAccount(MATCH, P1), wallet: wallet(P1, 100000) }
  for (let n = 1; n <= 11; n++) x = apply(x.account, x.wallet, state, n, 'enqueue', { type: n === 11 ? COMPUTE : SOLAR })
  for (let n = 0; n < 9; n++) {
    x = advance(x, state)
    expect(x.event.cargo).toEqual([])
    expect(x.account.counts.solar).toBe(0)
    expect(x.account.returnReadyAt).toBe(0)
  }
  x = advance(x, state)
  expect(x.event.cargo).toEqual(Array(10).fill(SOLAR))
  expect(x.account.returnReadyAt).toBe(4000 + ORBITAL_RETURN_SEQUENCE_MS)
  expect(x.account.queue).toHaveLength(1)
  const restored = restoreOrbitalPurchaseAccount(json(x.account), MATCH, P1)
  for (const [index, type] of [SOLAR, COMPUTE, OBSERVATION, BROADBAND].entries()) {
    x = apply(x.account, x.wallet, state, 12 + index, 'enqueue', { type })
    expect(x.code).toBe('return-pending')
    expect(x.account.queue).toHaveLength(1)
  }
  expect(apply(createOrbitalPurchaseAccount(MATCH, P2), wallet(P2), state, 1).code).toBe('accepted')
  expect(restored.returnReadyAt).toBe(x.account.returnReadyAt)
  state.simulationTime = x.account.returnReadyAt - 1
  const waiting = advance(x, state)
  expect(waiting.code).toBe('return-pending')
  expect(waiting.account.active).toBeNull()
  expect(waiting.wallet).toEqual(x.wallet)
  state.simulationTime += 1
  const returned = advance(waiting, state)
  expect(returned.event.cargo).toEqual([COMPUTE])
  expect(returned.account.counts.compute).toBe(1)
})

it('[U98402] preserves paid mixed cargo in owner-bound save state and releases it after cancellation', () => {
  unlock(P1); unlock(P2)
  const state = world()
  let x = apply(createOrbitalPurchaseAccount(MATCH, P1), wallet(P1), state, 1)
  x = apply(x.account, x.wallet, state, 2, 'enqueue', { type: COMPUTE })
  x = advance(x, state)
  expect(x.account.pendingCargo).toEqual([SOLAR])
  expect(x.account.counts.solar).toBe(0)
  expect(x.event.cargo).toEqual([])
  expect(restoreOrbitalPurchaseAccount(json(x.account), MATCH, P2)).toBeNull()
  x.account = restoreOrbitalPurchaseAccount(json(x.account), MATCH, P1)
  x = apply(x.account, x.wallet, state, 3, 'cancel', { itemSequence: 2 })
  x = advance(x, state)
  expect(x.account.counts).toMatchObject({ solar: 1, compute: 0 })
  expect(x.event.cargo).toEqual([SOLAR])
  expect(x.wallet.balance).toBe(48000)
})

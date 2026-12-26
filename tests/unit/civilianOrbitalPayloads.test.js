/**
 * FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405) and
 * FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406):
 * civilian orbital payload registry, volume pricing, owned-count ledger and
 * scope gating. Abstract fictional purchases only — no map structures.
 */
import { describe, expect, it } from 'vitest'
import { ORBITAL_RETURN_SEQUENCE_MS, ORBITAL_RETURN_REQUIREMENT } from '../../src/game/orbitalReturnTiming.js'
import { ownOrbitalReturnPending } from '../../src/game/orbitalOrderView.js'
import {
  CIVILIAN_ORBITAL_PAYLOAD_TYPES,
  createCivilianOrbitalHoldings,
  createCivilianPurchaseKey,
  describeCivilianOrbitalHoldings,
  getCivilianOrbitalBuildBlock,
  getCivilianOrbitalCommittedCounts,
  getCivilianOrbitalInvestedTotal,
  getCivilianOrbitalOwnedCounts,
  getCivilianOrbitalPayloadInfo,
  isCivilianOrbitalPayloadType,
  quoteNextCivilianOrbitalPrice,
  recordCivilianOrbitalPayloadCompletion,
  restoreCivilianOrbitalHoldings,
  serializeCivilianOrbitalHoldings
} from '../../src/game/civilianOrbitalPayloads.js'

const OWNER = 'player1'

function freshState(overrides = {}) {
  return {
    gameStarted: true,
    gameOver: false,
    humanPlayer: OWNER,
    partyStates: [
      { partyId: OWNER, aiActive: false, owner: 'Human' },
      { partyId: 'player2', aiActive: true, owner: 'AI' }
    ],
    civilianOrbitalHoldings: createCivilianOrbitalHoldings(OWNER),
    ...overrides
  }
}

describe('civilian orbital payload registry', () => {
  it('[U13022] registers all four payload types with independent categories and distinct perks', () => {
    expect([...CIVILIAN_ORBITAL_PAYLOAD_TYPES]).toEqual(['civilianSolarArray', 'civilianComputeStation', 'civilianEarthObservation', 'civilianBroadbandRelay'])
    const solar = getCivilianOrbitalPayloadInfo('civilianSolarArray')
    const compute = getCivilianOrbitalPayloadInfo('civilianComputeStation')
    expect(solar.category).toBe('solar')
    expect(compute.category).toBe('compute')
    expect(solar.researchPerk).not.toBe(compute.researchPerk)
    expect(solar.researchPerk).toBe('tc.orbit.solar')
    expect(compute.researchPerk).toBe('tc.orbit.compute')
    expect(isCivilianOrbitalPayloadType('civilianSolarArray')).toBe(true)
    expect(isCivilianOrbitalPayloadType('civilianComputeStation')).toBe(true)
    expect(isCivilianOrbitalPayloadType('powerPlant')).toBe(false)
    expect(isCivilianOrbitalPayloadType(null)).toBe(false)
    expect(getCivilianOrbitalPayloadInfo('powerPlant')).toBeNull()
  })

  it('[U13023] keeps the solar and compute volume ladders independent', () => {
    const state = freshState()
    recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', 'key-1')
    recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', 'key-2')
    expect(getCivilianOrbitalOwnedCounts(state).solar).toBe(2)
    expect(getCivilianOrbitalOwnedCounts(state).compute).toBe(0)
    expect(quoteNextCivilianOrbitalPrice(state, 'civilianSolarArray')).toBe(1280)
    expect(quoteNextCivilianOrbitalPrice(state, 'civilianComputeStation')).toBe(2000)
  })
})

describe('civilian orbital volume pricing', () => {
  it('[U13024] prices the first two purchases at 2000 and 1600, then discounts per owned type', () => {
    const state = freshState()
    const expected = [2000, 1600, 1280, 1024, 819, 655, 524, 500, 500]
    expected.forEach((price, index) => {
      expect(quoteNextCivilianOrbitalPrice(state, 'civilianSolarArray'), `purchase ${index + 1}`).toBe(price)
      recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', `key-${index}`)
    })
  })

  it('[U13025] counts committed purchases from the queue and excludes the current purchase key', () => {
    const state = freshState()
    recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', 'owned-key')
    const queueItems = [
      { type: 'civilianSolarArray', civilianPurchaseKey: 'queued-key-1' },
      { type: 'civilianSolarArray', civilianPurchaseKey: 'queued-key-2' },
      { type: 'powerPlant' }
    ]
    // One owned + two queued commits price the next purchase at index 3.
    expect(quoteNextCivilianOrbitalPrice(state, 'civilianSolarArray', queueItems)).toBe(1024)
    // While the current purchase is in flight it must not price itself twice.
    const currentBuilding = { type: 'civilianSolarArray', civilianPurchaseKey: 'queued-key-1' }
    expect(quoteNextCivilianOrbitalPrice(state, 'civilianSolarArray', queueItems, currentBuilding)).toBe(1280)
    expect(getCivilianOrbitalCommittedCounts(state, queueItems, currentBuilding)).toEqual({
      solar: 2,
      compute: 0,
      observation: 0,
      broadband: 0
    })
  })

  it('[U13026] reports the invested total as the sum of the quoted purchase prices', () => {
    expect(getCivilianOrbitalInvestedTotal('civilianComputeStation', 2)).toBe(3600)
    expect(getCivilianOrbitalInvestedTotal('civilianComputeStation', 0)).toBe(0)
    expect(getCivilianOrbitalInvestedTotal('unknownType', 3)).toBe(0)
  })
})

describe('civilian orbital owned-count ledger', () => {
  it('[U13027] records each purchase exactly once per purchase key', () => {
    const state = freshState()
    expect(recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', 'key-1')).toBe(true)
    expect(recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', 'key-1')).toBe(false)
    expect(recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', 'key-2')).toBe(true)
    expect(getCivilianOrbitalOwnedCounts(state).solar).toBe(2)
  })

  it('[U13028] returns zero counts without a ledger instead of crashing', () => {
    expect(getCivilianOrbitalOwnedCounts({})).toEqual({ solar: 0, compute: 0, observation: 0, broadband: 0 })
    expect(quoteNextCivilianOrbitalPrice({}, 'civilianSolarArray')).toBe(2000)
    expect(recordCivilianOrbitalPayloadCompletion({}, 'civilianSolarArray', 'k')).toBe(false)
    expect(restoreCivilianOrbitalHoldings(null)).toBeNull()
  })

  it('[U13029] rejects invalid purchase keys and unknown types', () => {
    const state = freshState()
    expect(recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', '')).toBe(false)
    expect(recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', null)).toBe(false)
    expect(recordCivilianOrbitalPayloadCompletion(state, 'powerPlant', 'k')).toBe(false)
    expect(getCivilianOrbitalOwnedCounts(state).solar).toBe(0)
  })

  it('[U13035] lazily starts an empty ledger in ordinary local games without one', () => {
    const state = freshState({ civilianOrbitalHoldings: null })
    expect(getCivilianOrbitalOwnedCounts(state).solar).toBe(0)
    expect(recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', 'lazy-1')).toBe(true)
    expect(state.civilianOrbitalHoldings).toMatchObject({ scope: 'civilianOrbitalHoldingsV1', owner: OWNER, solar: 1, compute: 0 })
    expect(recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', 'lazy-1')).toBe(false)
    // Corrupt or foreign ledgers are never overwritten.
    const corrupt = freshState({ civilianOrbitalHoldings: { scope: 'wrong', solar: 0, compute: 0, owner: OWNER } })
    expect(recordCivilianOrbitalPayloadCompletion(corrupt, 'civilianSolarArray', 'k')).toBe(false)
    expect(corrupt.civilianOrbitalHoldings.scope).toBe('wrong')
  })

  it('[U13030] rejects foreign owners, replay mode and other unsafe scopes', () => {
    const foreign = freshState({ civilianOrbitalHoldings: createCivilianOrbitalHoldings('player2') })
    expect(recordCivilianOrbitalPayloadCompletion(foreign, 'civilianSolarArray', 'k')).toBe(false)
    const replay = freshState({ replayMode: true })
    expect(recordCivilianOrbitalPayloadCompletion(replay, 'civilianSolarArray', 'k')).toBe(false)
    const remote = freshState({ multiplayerSession: { isRemote: true } })
    expect(recordCivilianOrbitalPayloadCompletion(remote, 'civilianSolarArray', 'k')).toBe(false)
    expect(getCivilianOrbitalOwnedCounts(replay).solar).toBe(0)
  })

  it('[U13031] serializes only for the ordinary local scope and validates on restore', () => {
    const state = freshState()
    recordCivilianOrbitalPayloadCompletion(state, 'civilianSolarArray', 'key-1')
    const snapshot = serializeCivilianOrbitalHoldings(state)
    expect(snapshot).toMatchObject({ scope: 'civilianOrbitalHoldingsV1', owner: OWNER, solar: 1, compute: 0 })

    // Old saves and foreign sessions stay null-safe.
    expect(serializeCivilianOrbitalHoldings({ civilianOrbitalHoldings: null })).toBeNull()
    expect(serializeCivilianOrbitalHoldings(freshState({ humanPlayer: 'player2' }))).toBeNull()
    expect(serializeCivilianOrbitalHoldings(freshState({ multiplayerSession: { isRemote: true } }))).toBeNull()
    expect(serializeCivilianOrbitalHoldings(freshState({ replayMode: true }))).toBeNull()

    const restored = restoreCivilianOrbitalHoldings(snapshot)
    expect(restored).toBeTruthy()
    expect(getCivilianOrbitalOwnedCounts({ civilianOrbitalHoldings: restored }).solar).toBe(1)
    expect(restoreCivilianOrbitalHoldings({ scope: 'wrong', solar: 1, compute: 0, owner: OWNER })).toBeNull()
    expect(restoreCivilianOrbitalHoldings({ scope: 'civilianOrbitalHoldingsV1', solar: -1, compute: 0, owner: OWNER })).toBeNull()
    // A foreign-owner ledger never becomes the current owner's counts.
    const foreignState = freshState({ civilianOrbitalHoldings: restoreCivilianOrbitalHoldings({ scope: 'civilianOrbitalHoldingsV1', solar: 4, compute: 0, owner: 'player9' }) })
    expect(getCivilianOrbitalOwnedCounts(foreignState).solar).toBe(0)
  })
})

describe('civilian orbital build gating and display', () => {
  it('[U13032] blocks builds explicitly when another human is connected', () => {
    expect(getCivilianOrbitalBuildBlock(freshState())).toBeNull()
    const block = getCivilianOrbitalBuildBlock(freshState({ multiplayerSession: { isRemote: true } }))
    expect(typeof block).toBe('string')
    expect(block.length).toBeGreaterThan(0)
    const connectedHuman = freshState({
      partyStates: [
        { partyId: OWNER, aiActive: false, owner: 'Human' },
        { partyId: 'player3', aiActive: false, owner: 'Guest', lastConnectedAt: 1 }
      ]
    })
    expect(getCivilianOrbitalBuildBlock(connectedHuman)).toBeTruthy()
  })

  it('[U13033] describes the abstract owned counts for display', () => {
    const state = freshState()
    recordCivilianOrbitalPayloadCompletion(state, 'civilianComputeStation', 'key-1')
    const text = describeCivilianOrbitalHoldings('civilianComputeStation', state)
    expect(text).toContain('1 owned')
    expect(text).toContain('25')
    expect(describeCivilianOrbitalHoldings('powerPlant', state)).toBeNull()
  })

  it('[U13034] creates unique purchase keys', () => {
    const keys = new Set(Array.from({ length: 50 }, () => createCivilianPurchaseKey()))
    expect(keys.size).toBe(50)
  })
})

it('[U13125] retains the purchase sequence across ordinary save restoration and bounds immense invested totals', () => {
  const state = freshState({ currentSessionId:'same-match' })
  const first = createCivilianPurchaseKey(state)
  const restored = freshState({ currentSessionId:'same-match',civilianOrbitalHoldings:restoreCivilianOrbitalHoldings(serializeCivilianOrbitalHoldings(state)) })
  const second = createCivilianPurchaseKey(restored)
  expect(second).not.toBe(first)
  expect(getCivilianOrbitalInvestedTotal('civilianSolarArray', Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER)
  expect(getCivilianOrbitalBuildBlock(freshState({ replayMode:true }))).toBeTruthy()
})

it('[U13127] permits dormant AI invitation metadata on ordinary save load without accepting a connected peer', () => {
  const local = freshState()
  local.partyStates[1].inviteToken = 'synthetic-unused-invite'
  local.partyStates[1].shortCode = 'synthetic'
  expect(getCivilianOrbitalBuildBlock(local)).toBeNull()
  expect(recordCivilianOrbitalPayloadCompletion(local, 'civilianSolarArray', 'local-key')).toBe(true)
  expect(serializeCivilianOrbitalHoldings(local).solar).toBe(1)
  local.partyStates[1].owner = 'Guest'
  local.partyStates[1].aiActive = false
  local.partyStates[1].lastConnectedAt = 1
  expect(getCivilianOrbitalBuildBlock(local)).toBeTruthy()
  expect(recordCivilianOrbitalPayloadCompletion(local, 'civilianSolarArray', 'guest-key')).toBe(false)
})

it('[U13351] keeps new observation fixed-price and broadband volume pricing independent', () => {
  const state = freshState()
  const observation = 'civilianEarthObservation'
  const broadband = 'civilianBroadbandRelay'
  expect(quoteNextCivilianOrbitalPrice(state, observation)).toBe(10000)
  expect(quoteNextCivilianOrbitalPrice(state, broadband)).toBe(2000)
  expect(recordCivilianOrbitalPayloadCompletion(state, observation, 'obs-1')).toBe(true)
  expect(recordCivilianOrbitalPayloadCompletion(state, observation, 'obs-1')).toBe(false)
  expect(recordCivilianOrbitalPayloadCompletion(state, broadband, 'broadband-1')).toBe(true)
  expect(quoteNextCivilianOrbitalPrice(state, observation)).toBe(10000)
  expect(quoteNextCivilianOrbitalPrice(state, broadband)).toBe(1600)
  expect(quoteNextCivilianOrbitalPrice(state, 'civilianSolarArray')).toBe(2000)
  expect(getCivilianOrbitalInvestedTotal(observation, 2)).toBe(20000)
  expect(getCivilianOrbitalInvestedTotal(broadband, 2)).toBe(3600)
  expect(getCivilianOrbitalOwnedCounts(state)).toEqual({ solar: 0, compute: 0, observation: 1, broadband: 1 })
  expect(restoreCivilianOrbitalHoldings(serializeCivilianOrbitalHoldings(state))).toMatchObject({ observation: 1, broadband: 1 })
  expect(restoreCivilianOrbitalHoldings({ ...serializeCivilianOrbitalHoldings(state), broadband: -1 })).toBeNull()
  expect(restoreCivilianOrbitalHoldings({ scope: 'civilianOrbitalHoldingsV1', owner: OWNER, solar: 4, compute: 2, purchaseSequence: 6 })).toMatchObject({ solar: 4, compute: 2, observation: 0, broadband: 0, purchaseSequence: 6 })
})

it('[U15261] retains the local return wait across save and restores the card eligibility at the exact simulation deadline', () => {
  const local = freshState({ simulationTime: 2500 })
  expect(recordCivilianOrbitalPayloadCompletion(local, 'civilianSolarArray', 'first')).toBe(true)
  expect(getCivilianOrbitalBuildBlock(local)).toBe(ORBITAL_RETURN_REQUIREMENT)
  const deadline = 2500 + ORBITAL_RETURN_SEQUENCE_MS
  const restored = freshState({ simulationTime: deadline - 1, civilianOrbitalHoldings: restoreCivilianOrbitalHoldings(serializeCivilianOrbitalHoldings(local)) })
  expect(restored.civilianOrbitalHoldings.returnReadyAt).toBe(deadline)
  expect(ownOrbitalReturnPending(restored)).toBe(true)
  expect(getCivilianOrbitalBuildBlock(restored)).toBe(ORBITAL_RETURN_REQUIREMENT)
  expect(ownOrbitalReturnPending({ ...restored, humanPlayer: 'player2' })).toBe(false)
  restored.simulationTime = deadline
  expect(ownOrbitalReturnPending(restored)).toBe(false)
  expect(getCivilianOrbitalBuildBlock(restored)).toBeNull()
  const legacy = { ...serializeCivilianOrbitalHoldings(local) }
  delete legacy.returnReadyAt
  expect(restoreCivilianOrbitalHoldings(legacy).returnReadyAt).toBe(0)
  expect(restoreCivilianOrbitalHoldings({ ...legacy, returnReadyAt: -1 })).toBeNull()
})

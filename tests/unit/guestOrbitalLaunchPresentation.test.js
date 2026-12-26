import { beforeEach, describe, expect, it } from 'vitest'
import { createOrbitalPurchaseAccount, projectOrbitalPurchaseAccount } from '../../src/game/orbitalPurchaseAuthority.js'
import { applyOwnerOrbitalSnapshot, resetOrbitalPurchaseRuntime } from '../../src/game/orbitalPurchaseRuntime.js'
import { getCivilianOrbitalRecentPayloadCompletions, resetCivilianOrbitalPayloadCompletionEvents } from '../../src/game/civilianOrbitalCompletionEvents.js'

const owner = 'player2'
const matchId = 'host-match'
const base = { type: 'rocketLaunchBase', owner, id: 'guest-base', health: 100, constructionFinished: true, x: 8, y: 8, width: 3, height: 3 }
const foreignBase = { ...base, id: 'host-base', owner: 'player1' }
const ownGuest = () => ({ humanPlayer: owner, gameInstanceId: 'guest-instance', currentSessionId: 'guest-session',
  gameStarted: true, mapGrid: [], money: 1234, simulationTime: 50, buildings: [foreignBase, base],
  multiplayerSession: { localRole: 'client', isRemote: true, status: 'connected', connectedAt: 10 } })
const projection = (counts, sequence = 1, party = owner) => {
  const account = createOrbitalPurchaseAccount(matchId, party)
  return projectOrbitalPurchaseAccount({ ...account, counts: { ...account.counts, ...counts }, lastSequence: sequence, lastOutcome: sequence ? 'accepted' : null }, { partyId: party, matchId })
}
const feed = () => getCivilianOrbitalRecentPayloadCompletions()
const apply = (guest, count, sequence = 1) => applyOwnerOrbitalSnapshot(guest, projection(count, sequence), true)

beforeEach(resetCivilianOrbitalPayloadCompletionEvents)

describe('guest launch display from accepted own completed-count ordinals', () => {
  it('[U14010] baselines historical counts, emits each new category ordinal exactly once and ignores duplicate or regressed projections', () => {
    const guest = ownGuest()
    expect(apply(guest, { solar: 2 }, 2)).toBe(true)
    expect(feed()).toEqual([])
    expect(apply(guest, { solar: 3 }, 3)).toBe(true)
    expect(feed()).toMatchObject([{ owner, type: 'civilianSolarArray', launchBase: { id: base.id } }])
    const immutable = feed()[0]
    for (let i = 0; i < 10; i++) expect(apply(guest, { solar: 3 }, 3)).toBe(true)
    expect(apply(guest, { solar: 2 }, 3)).toBe(true) // Same sequence, stale counts: no rollback of visual high-water.
    expect(apply(guest, { solar: 3 }, 3)).toBe(true)
    expect(feed()).toEqual([immutable])
    expect(apply(guest, { solar: 4, compute: 1, observation: 1, broadband: 1 }, 7)).toBe(true)
    expect(feed().map(event => event.type)).toEqual(['civilianSolarArray', 'civilianSolarArray', 'civilianComputeStation', 'civilianEarthObservation', 'civilianBroadbandRelay'])
    expect(feed().every(event => event.owner === owner && event.launchBase.id === base.id)).toBe(true)
    expect(guest.money).toBe(1234)
    expect(guest.orbitalPurchaseRuntime).toBeUndefined()
  })

  it('[U14011] rejects unauthenticated, foreign and malformed projections before observing any visual completion', () => {
    const guest = ownGuest()
    expect(apply(guest, { solar: 0 }, 0)).toBe(true)
    expect(applyOwnerOrbitalSnapshot(guest, projection({ solar: 1 }), false)).toBe(false)
    expect(applyOwnerOrbitalSnapshot(guest, projection({ solar: 1 }, 1, 'player1'), true)).toBe(false)
    expect(applyOwnerOrbitalSnapshot(guest, { ...projection({ solar: 1 }), counts: { solar: 1 } }, true)).toBe(false)
    expect(feed()).toEqual([])
    expect(apply(guest, { solar: 1 })).toBe(true)
    expect(feed()).toHaveLength(1)
  })

  it('[U14012] does not replay a completion from the first reconnected snapshot, null account or new game instance', () => {
    const guest = ownGuest()
    apply(guest, { solar: 0 }, 0)
    apply(guest, { solar: 1 }, 1)
    expect(feed()).toHaveLength(1)
    guest.multiplayerSession.status = 'disconnected'
    apply(guest, { solar: 2 }, 2)
    expect(feed()).toHaveLength(1)
    guest.multiplayerSession = { ...guest.multiplayerSession, status: 'connected', connectedAt: 20 }
    apply(guest, { solar: 3 }, 3)
    expect(feed()).toHaveLength(1)
    apply(guest, { solar: 4 }, 4)
    expect(feed()).toHaveLength(2)
    expect(applyOwnerOrbitalSnapshot(guest, null, true)).toBe(true)
    apply(guest, { solar: 5 }, 5)
    expect(feed()).toHaveLength(2)
    guest.gameInstanceId = 'new-guest-instance'
    apply(guest, { solar: 6 }, 6)
    expect(feed()).toHaveLength(2)
    resetOrbitalPurchaseRuntime(guest)
    apply(guest, { solar: 7 }, 7)
    expect(feed()).toHaveLength(2)
  })

  it('[U14013] consumes ordinals without a completed own base or during a pathological snapshot jump, never animates a foreign base', () => {
    const guest = ownGuest()
    guest.buildings = [foreignBase, { ...base, constructionFinished: false }]
    apply(guest, { solar: 0 }, 0)
    apply(guest, { solar: 1 }, 1)
    expect(feed()).toEqual([])
    guest.buildings.push(base)
    apply(guest, { solar: 1 }, 1)
    expect(feed()).toEqual([])
    apply(guest, { solar: 50 }, 50)
    expect(feed()).toEqual([])
    apply(guest, { solar: 51 }, 51)
    expect(feed()).toMatchObject([{ owner, launchBase: { id: base.id } }])
  })
})

import { describe, expect, it } from 'vitest'
import { createDiplomacy } from '../../src/game/diplomacy.js'
import { computeStateHash } from '../../src/network/stateHash.js'
import { applyPassiveContactPenalty, applyWreckContactPenalty, readContactPenaltyUntil, CONTACT_PENALTY_COOLDOWN_MS } from '../../src/game/passiveContactPenalty.js'

const entity = (owner, maxHealth = 100, health = maxHealth) => ({ owner, type: 'abstractGroundSprite', health, maxHealth })
const state = () => ({ diplomacy: createDiplomacy() })

describe('abstract passive contact penalty', () => {
  it('[U09579] neutral inert debris loses HP along with the ordinary moving entity regardless of historic owner', () => {
    for (const historicOwner of ['player1', 'player2', 'neutral', undefined]) {
      const a = entity('player1', 140)
      const debris = { ...entity(historicOwner, 80), type: 'abstractDebrisProp' }
      expect(applyWreckContactPenalty(a, debris, 100, true)).toBe(true)
      expect(a.health).toBe(139)
      expect(debris.health).toBe(78)
      expect(debris.owner).toBe(historicOwner)
      expect(applyWreckContactPenalty(a, debris, 101, true)).toBe(false)
    }
  })

  it('[U09580] debris does not debit stationary, actively handled or non-ground entities and remains nonlethal', () => {
    const a = entity('player1', 100, 1.5)
    const debris = { ...entity(undefined, 50, 0.5), type: 'abstractDebrisProp' }
    expect(applyWreckContactPenalty(a, debris, 0, false)).toBe(false)
    expect(applyWreckContactPenalty(a, { ...debris, towedBy: 'other' }, 0, true)).toBe(false)
    expect(applyWreckContactPenalty(a, { ...debris, isBeingRecycled: true }, 0, true)).toBe(false)
    expect(applyWreckContactPenalty({ ...a, isAirUnit: true }, debris, 0, true)).toBe(false)
    expect(applyWreckContactPenalty(a, debris, 0, true)).toBe(true)
    expect([a.health, debris.health]).toEqual([1, 0.5])
  })

  it('[U09581] includes neutral debris contact state in the deterministic lockstep hash and JSON continuation', () => {
    const a = { ...entity('player1'), id: 'abstract-a', x: 0, y: 0 }
    const debris = { ...entity(undefined, 80), id: 'debris', type: 'abstractDebrisProp' }
    const initial = { ...state(), units: [a], unitWrecks: [debris], buildings: [], factories: [], bullets: [] }
    const oldHash = computeStateHash(initial, 0)
    expect(computeStateHash({ ...initial, unitWrecks: [{ ...debris, contactPenaltyUntil: null }] }, 0)).toBe(oldHash)
    expect(computeStateHash({ ...initial, unitWrecks: [{ ...debris, contactPenaltyUntil: 2000 }] }, 0)).not.toBe(oldHash)
    applyWreckContactPenalty(a, debris, 10, true)
    const restored = JSON.parse(JSON.stringify(initial))
    expect(applyWreckContactPenalty(restored.units[0], restored.unitWrecks[0], 2009, true)).toBe(false)
    expect(applyWreckContactPenalty(restored.units[0], restored.unitWrecks[0], 2010, true)).toBe(true)
    expect(applyWreckContactPenalty(a, debris, 2010, true)).toBe(true)
    expect(computeStateHash(restored, 1)).toBe(computeStateHash(initial, 1))
  })

  it('[U09578] includes the active contact cooldown in the stable state hash and tolerates old snapshots', () => {
    const a = { ...entity('player1'), id: 'abstract-a', x: 0, y: 0 }
    const b = { ...entity('player2'), id: 'abstract-b', x: 1, y: 0 }
    const initial = { ...state(), units: [a, b], buildings: [], factories: [], bullets: [] }
    const oldHash = computeStateHash(initial, 0)
    expect(computeStateHash({ ...initial, units: [{ ...a, contactPenaltyUntil: null }, b] }, 0)).toBe(oldHash)
    const cooled = { ...initial, units: [{ ...a, contactPenaltyUntil: 2000 }, b] }
    expect(computeStateHash(cooled, 0)).not.toBe(oldHash)
    expect(computeStateHash(JSON.parse(JSON.stringify(cooled)), 0)).toBe(computeStateHash(cooled, 0))
  })

  it('[U09573] only debits a small generic game stat and gives the more durable entity the smaller loss', () => {
    const first = entity('player1', 150)
    const second = entity('player2', 75)
    expect(applyPassiveContactPenalty(first, second, state(), 100, true)).toBe(true)
    expect(first.health).toBe(149)
    expect(second.health).toBe(73)
    expect(first.contactPenaltyUntil).toBe(2100)
    expect(second.contactPenaltyUntil).toBe(2100)
  })

  it('[U09574] does not apply every frame, on reverse iteration, or across simultaneous neighbours', () => {
    const a = entity('player1')
    const b = entity('player2')
    const c = entity('player3')
    const s = state()
    expect(applyPassiveContactPenalty(a, b, s, 0, true)).toBe(true)
    expect(applyPassiveContactPenalty(b, a, s, 16, true)).toBe(false)
    expect(applyPassiveContactPenalty(a, c, s, 20, true)).toBe(false)
    expect([a.health, b.health, c.health]).toEqual([99, 99, 100])
    expect(applyPassiveContactPenalty(a, b, s, CONTACT_PENALTY_COOLDOWN_MS, true)).toBe(true)
    expect([a.health, b.health]).toEqual([98, 98])
  })

  it('[U09575] keeps same party, allied party, neutral, stationary, non-ground and invalid entities unaffected', () => {
    const a = entity('player')
    const s = state()
    s.diplomacy.allianceCount = 1
    s.diplomacy.relations['player1:player2'] = { status: 'allied' }
    for (const [b, moving] of [
      [entity('player1'), true],
      [entity('player2'), true],
      [entity('neutral'), true],
      [entity('player3'), false],
      [{ ...entity('player3'), isAirUnit: true }, true],
      [{ ...entity('player3'), isNaval: true }, true],
      [{ ...entity('player3'), health: 0 }, true],
      [{ ...entity('player3'), maxHealth: NaN }, true]
    ]) expect(applyPassiveContactPenalty(a, b, s, 10, moving)).toBe(false)
    expect(a.health).toBe(100)
  })

  it('[U09576] never destroys or heals an entity at low HP', () => {
    const a = entity('player1', 100, 1.5)
    const b = entity('player2', 75, 0.5)
    expect(applyPassiveContactPenalty(a, b, state(), 0, true)).toBe(true)
    expect(a.health).toBe(1)
    expect(b.health).toBe(0.5)
  })

  it('[U09577] serialized abstract entities retain identical debounce and deterministic replay result', () => {
    const a = entity('player1')
    const b = entity('player2')
    applyPassiveContactPenalty(a, b, state(), 10, true)
    const restored = JSON.parse(JSON.stringify([a, b]))
    expect(readContactPenaltyUntil(restored[0])).toBe(2010)
    expect(readContactPenaltyUntil(entity('player1'))).toBe(null)
    for (const timestamp of [100, 2009, 2010, 4010]) {
      expect(applyPassiveContactPenalty(...restored, state(), timestamp, true))
        .toBe(applyPassiveContactPenalty(a, b, state(), timestamp, true))
    }
    expect(restored).toEqual([a, b])
  })
})

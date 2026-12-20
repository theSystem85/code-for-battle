import { describe, expect, it } from 'vitest'
import {
  applyDiplomacyCommand, areAllied, canOfferAlliance, canShareDiplomacyVictory, createDiplomacy, diplomacyRelation,
  diplomacyScore, recordDiplomacyDamage, resolveAiAllianceOffers
} from '../../src/game/diplomacy.js'

const [blue, red, green, yellow] = ['player1', 'player2', 'player3', 'player4']
const hit = (state, attacker, victim, amount, health = 100) =>
  recordDiplomacyDamage(state, { owner: attacker }, { owner: victim, health }, amount)
const order = (state, actor, action, party) => applyDiplomacyCommand(state, actor, { action, party })

function match() {
  return { gameStarted: true, playerCount: 4, humanPlayer: blue, diplomacy: createDiplomacy() }
}

function earnTrust(state) {
  hit(state, blue, green, 500)
  hit(state, red, green, 500)
}

describe('diplomacy', () => {
  it('[U07495] starts at 50 and changes only the directions affected by confirmed damage', () => {
    const state = match()
    expect(diplomacyScore(state, red, blue)).toBe(50)
    hit(state, 'player', green, 120, -20)
    expect(diplomacyScore(state, green, blue)).toBe(40)
    expect(diplomacyScore(state, red, blue)).toBe(60)
    expect(diplomacyScore(state, blue, red)).toBe(50)
    expect(canOfferAlliance(state, blue, red)).toBe(false)
  })

  it('[U07496] requires 100% in both directions and only allows the recipient to respond', () => {
    const state = match()
    hit(state, blue, green, 500)
    expect(order(state, blue, 'offer', red)).toBe(false)
    hit(state, red, green, 500)
    expect(order(state, blue, 'offer', red)).toBe(true)
    expect(areAllied(state, blue, red)).toBe(false)
    expect(order(state, blue, 'accept', red)).toBe(false)
    expect(order(state, red, 'decline', blue)).toBe(true)
    expect(order(state, blue, 'offer', red)).toBe(false)
    expect(diplomacyRelation(state, blue, red)?.status).toBe('declined')
    hit(state, red, blue, 100)
    hit(state, red, green, 100)
    expect(order(state, red, 'offer', blue)).toBe(true)
    expect(order(state, blue, 'accept', red)).toBe(true)
    expect(areAllied(state, 'player', red)).toBe(true)
    expect(areAllied(state, red, blue)).toBe(true)
    expect(canShareDiplomacyVictory(state, [red, blue])).toBe(true)
    expect(canShareDiplomacyVictory(state, [red, blue, green])).toBe(false)
  })

  it('[U07497] lets an AI accept with a living shared rival or decline when there is none', () => {
    for (const [buildings, status] of [
      [[{ owner: green, type: 'constructionYard', health: 1 }], 'allied'],
      [[{ owner: green, type: 'constructionYard', health: 0 }], 'declined']
    ]) {
      const state = match()
      earnTrust(state)
      expect(order(state, blue, 'offer', red)).toBe(true)
      resolveAiAllianceOffers(state, buildings)
      expect(diplomacyRelation(state, blue, red)?.status).toBe(status)
    }
  })

  it('[U07498] penalizes damage to an ally of the observer and breaks the alliance below the configured floor', () => {
    const state = match()
    earnTrust(state)
    order(state, blue, 'offer', red)
    order(state, red, 'accept', blue)
    hit(state, yellow, red, 100)
    expect(diplomacyScore(state, blue, yellow)).toBe(40)
    hit(state, blue, red, 500)
    expect(diplomacyScore(state, red, blue)).toBe(50)
    expect(areAllied(state, blue, red)).toBe(true)
    hit(state, blue, red, 1)
    expect(areAllied(state, blue, red)).toBe(false)
    expect(state.diplomacy.allianceCount).toBe(0)
  })

  it('[U07499] cancels stale offers and applies bounded tuning to existing relationships', () => {
    const state = match()
    earnTrust(state)
    order(state, blue, 'offer', red)
    hit(state, blue, red, 1)
    expect(order(state, red, 'accept', blue)).toBe(false)
    expect(state.diplomacy.pendingCount).toBe(0)
    earnTrust(state)
    order(state, blue, 'offer', red)
    order(state, red, 'accept', blue)
    hit(state, blue, red, 200)
    expect(applyDiplomacyCommand(state, blue, {
      action: 'settings',
      settings: { breakupThreshold: 81, pointsPer100Damage: 1000 }
    })).toBe(true)
    expect(state.diplomacy.settings).toEqual({ breakupThreshold: 81, pointsPer100Damage: 10 })
    expect(areAllied(state, red, blue)).toBe(false)
    expect(JSON.parse(JSON.stringify(state.diplomacy))).toEqual(state.diplomacy)
  })
})

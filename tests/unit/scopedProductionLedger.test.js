import { describe, it, expect } from 'vitest'
import { createScopedProductionLedger, getScopedProductionStatistics, recordScopedProductionCompletion, restoreScopedProductionLedger, serializeScopedProductionLedger } from '../../src/game/scopedProductionLedger.js'

const fresh = () => ({
  gameStarted: true, humanPlayer: 'player1', partyStates: [{ partyId: 'player1', aiActive: false, owner: 'Human' }, { partyId: 'player2', aiActive: true, owner: 'AI' }],
  scopedProductionLedger: createScopedProductionLedger('player1')
})
const asset = (id, type, owner = 'player1') => ({ id, type, owner, health: 100 })
describe('scoped ordinary economy/service completion ledger', () => {
  it('[U09744] counts actual scoped completion callbacks once and not initial or unrelated assets', () => {
    const s = fresh()
    const unit = asset('u1', 'harvester')
    expect(recordScopedProductionCompletion(s, 'unit', unit)).toBe(true)
    expect(recordScopedProductionCompletion(s, 'unit', { ...unit })).toBe(false)
    expect(recordScopedProductionCompletion(s, 'building', asset('b1', 'powerPlant', 'player2'))).toBe(false)
    expect(recordScopedProductionCompletion(s, 'building', asset('yard', 'constructionYard'))).toBe(false)
    expect(recordScopedProductionCompletion(s, 'unit', { ...asset('u2', 'harvester'), health: 0 })).toBe(false)
    expect(getScopedProductionStatistics(s)).toBeNull()
    s.gameOver = true
    s.gameResult = 'victory'
    expect(getScopedProductionStatistics(s)).toEqual({ scope: 'ownOrdinaryEconomyServiceV1', ownUnits: 1, ownBuildings: 0 })
    expect(recordScopedProductionCompletion(s, 'unit', asset('u3', 'harvester'))).toBe(false)
    s.gameResult = 'defeat'
    expect(getScopedProductionStatistics(s)).toEqual({ scope: 'ownOrdinaryEconomyServiceV1', ownUnits: 1, ownBuildings: 0 })
  })
  it('[U09745] survives validated serialization; old, malformed, multiplayer and replay results remain unavailable', () => {
    const original = fresh()
    recordScopedProductionCompletion(original, 'unit', asset('u1', 'harvester'))
    const restored = fresh()
    restored.scopedProductionLedger = restoreScopedProductionLedger(JSON.parse(JSON.stringify(serializeScopedProductionLedger(original))))
    expect(restored.scopedProductionLedger).toEqual({ scope: 'ownOrdinaryEconomyServiceV1', owner: 'player1', unit: 1, building: 0 })
    expect(serializeScopedProductionLedger({ ...restored, humanPlayer: 'player2' })).toBeNull()
    expect(serializeScopedProductionLedger({ ...restored, partyStates: [{ partyId: 'player1', aiActive: false, owner: 'Human' }, { partyId: 'player2', aiActive: true, owner: 'AI', inviteToken: 'pending' }] })).toBeNull()
    expect(restoreScopedProductionLedger(null)).toBeNull()
    expect(restoreScopedProductionLedger({ scope: 'ownOrdinaryEconomyServiceV1', counts: {} })).toBeNull()
    for (const flags of [{ replayMode: true }, { multiplayerSession: { isRemote: true } }, { partyStates: [{ partyId: 'player2', aiActive: false }] }]) {
      const s = { ...restored, ...flags, gameOver: true, gameResult: 'victory' }
      expect(getScopedProductionStatistics(s)).toBeNull()
      expect(serializeScopedProductionLedger(s)).toBeNull()
    }
    restored.scopedProductionLedger = null
    expect(recordScopedProductionCompletion(restored, 'unit', asset('u2', 'harvester'))).toBe(false)
  })
})

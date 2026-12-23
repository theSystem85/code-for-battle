import { describe, it, expect } from 'vitest'
import { pushNotification, projectOwnNotifications } from '../../src/ui/notificationHistory.js'
import { createOwnerContextTracker, estimateOwnerContextSize } from '../../scripts/mcp/cfbCompactOwnerContext.mjs'
import { readSupervisedOwnerView } from '../../scripts/mcp/cfbSupervisedOwnerView.mjs'
const grant = '11111111-2222-4333-8444-555555555555'
const scope = instance => ({ instance, party: 'player1', role: 'host', contextGrant: grant })
function stateFor(instance) {
  return { gameInstanceId: instance, humanPlayer: 'player1', gameStarted: true, partyStates: [{ partyId: 'player1', aiActive: false, owner: 'Fixture Owner' }],
    multiplayerSession: { localRole: 'host' }, mapTilesX: 64, mapTilesY: 64, units: [], buildings: [], factories: [] }
}
describe('existing owner notification log projection', () => {
  it('[U09730] returns own typed event without panel, raw text, raw ID, or opponent data; dead refs become tombstones', () => {
    const state = stateFor('test-notice')
    const unit = { owner: 'player1', id: 'secret-own-id', type: 'harvester', tileX: 3, tileY: 4, health: 100 }
    const opponent = { owner: 'player2', id: 'secret-opponent', type: 'tankerTruck', tileX: 47, tileY: 48, health: 100 }
    state.units = [unit, opponent]
    pushNotification('private rendered text', { ownerEvent: { state, kind: 'unitUnderAttack', source: unit, sourceKind: 'unit' } })
    pushNotification('opponent rendered text', { ownerEvent: { state, kind: 'unitUnderAttack', source: opponent, sourceKind: 'unit' } })
    const projection = projectOwnNotifications(state, scope(state.gameInstanceId))
    expect(projection.rows).toHaveLength(1)
    const row = projection.rows[0]
    expect(row.slice(1, 3)).toEqual(['unitUnderAttack', 'harvester'])
    expect(row[3]).toMatch(/^n[0-9a-f]{24}$/)
    expect(row.slice(4, 7)).toEqual([3, 4, false])
    expect(JSON.stringify(projection)).not.toMatch(/secret|private|opponent/)
    state.units = []
    const tombstone = projectOwnNotifications(state, scope(state.gameInstanceId)).rows[0]
    expect(tombstone[3]).toBe(row[3])
    expect(tombstone[6]).toBe(true)
    expect(projectOwnNotifications(state, scope('different-match'))).toBeNull()
  })
  it('[U09731] uses compact deltas and re-snapshot rather than repeating history', () => {
    const state = stateFor('test-notice-delta')
    const binding = scope(state.gameInstanceId)
    for (let i = 0; i < 20; i++) pushNotification('ignored content', { ownerEvent: { state, kind: 'repairFunds' } })
    const tracker = createOwnerContextTracker({ notificationOnly: true })
    const snapshot = tracker.build({ grant, notifications: projectOwnNotifications(state, binding) })
    expect(snapshot.notifications.rows).toHaveLength(20)
    const noops = tracker.build({ grant, notifications: projectOwnNotifications(state, binding) }, { sinceRevision: snapshot.revision })
    expect(noops.changes).toEqual({})
    pushNotification('ignored content', { ownerEvent: { state, kind: 'repairFunds' } })
    const delta = tracker.build({ grant, notifications: projectOwnNotifications(state, binding) }, { sinceRevision: noops.revision })
    expect(delta.changes.notifications.created).toHaveLength(1)
    expect(estimateOwnerContextSize(delta).bytes).toBeLessThan(estimateOwnerContextSize(snapshot).bytes)
    tracker.reset()
    expect(tracker.build({ grant, notifications: projectOwnNotifications(state, binding) }, { sinceRevision: snapshot.revision }).mode).toBe('resync')
  })
  it('[U09733] collapses the same construction yard loss from both legacy arrays without collapsing distinct entities or repeated nonterminal notices', () => {
    const state = stateFor('test-yard-loss')
    const binding = scope(state.gameInstanceId)
    const yard = { owner: 'player1', id: 'player1', type: 'constructionYard', x: 9, y: 89, health: 100 }
    state.mapTilesY = 100
    state.buildings = [yard]
    state.factories = [yard]
    const emit = (kind, source, sourceKind) => pushNotification('own event', { ownerEvent: { state, kind, source, sourceKind } })
    emit('buildingFire', yard, 'building')
    emit('baseUnderAttack', yard, 'factory')
    const before = projectOwnNotifications(state, binding).rows
    expect(before).toHaveLength(2)
    expect(before[0][3]).toBe(before[1][3])
    expect(before[1][6]).toBe(false)
    yard.health = 0
    state.buildings = []
    emit('buildingLost', yard, 'building')
    state.factories = []
    emit('buildingLost', { ...yard }, 'factory')
    const rebuilt = { ...yard, id: 'another-own-yard' }
    emit('buildingLost', rebuilt, 'building')
    const after = projectOwnNotifications(state, binding).rows
    expect(after.map(row => row[1])).toEqual(['buildingFire', 'baseUnderAttack', 'buildingLost', 'buildingLost'])
    expect(after[2][3]).toBe(before[0][3])
    expect(after[3][3]).not.toBe(after[2][3])
    expect(after.every(row => row[6])).toBe(true)
    expect(after[2].slice(4, 6)).toEqual(after[3].slice(4, 6))
    expect(JSON.stringify(after)).not.toContain('another-own-yard')
    // An owner-addressed loss arriving after state synchronization still
    // has its internal identity; two collection aliases are one tombstone.
    const remote = (sourceKind, sourceId) => pushNotification('own loss', { ownerEvent: { state, kind: 'assetLost', sourceKind, sourceId, sourceType: 'constructionYard' } })
    remote('factory', 'player1')
    remote('building', 'another-own-yard')
    remote('factory', 'third-yard')
    remote('building', 'third-yard')
    expect(projectOwnNotifications(state, binding).rows.filter(row => row[1] === 'assetLost')).toHaveLength(1)
    expect(JSON.stringify(projectOwnNotifications(state, binding))).not.toContain('third-yard')
  })
  it('[U09734] normalizes a legacy unit alert about an actual own building to the same live building reference and tile', () => {
    const state = stateFor('test-building-kind')
    const building = { owner: 'player1', id: 'my-service-building', type: 'fireDepartment', x: 13, y: 42, health: 100 }
    state.buildings = [building]
    pushNotification('legacy alert', { ownerEvent: { state, kind: 'unitUnderAttack', source: building, sourceKind: 'unit' } })
    pushNotification('existing fire alert', { ownerEvent: { state, kind: 'buildingFire', source: building, sourceKind: 'building' } })
    const rows = projectOwnNotifications(state, scope(state.gameInstanceId)).rows
    expect(rows.map(row => row[1])).toEqual(['assetDamage', 'buildingFire'])
    expect(rows[0][3]).toBe(rows[1][3])
    expect(rows[0].slice(4, 7)).toEqual([13, 42, false])
  })
  it('[U09732] reports only explicit match outcome after current binding ends; no state reads', () => {
    const state = { ...stateFor('test-terminal'), gameOver: true, gameResult: 'defeat' }
    const binding = scope(state.gameInstanceId)
    expect(readSupervisedOwnerView({ kind: 'session_status', state, bindings: binding, ui: { ready: true } })).toMatchObject({ terminal: 'defeat', ready: false })
    expect(readSupervisedOwnerView({ kind: 'own_economy', state, bindings: binding, ui: { ready: true } })).toEqual({ error: 'SESSION_NOT_CURRENT' })
    expect(readSupervisedOwnerView({ kind: 'session_status', state: { ...state, gameResult: null }, bindings: binding, ui: { ready: true } }).terminal).toBeUndefined()
    expect(readSupervisedOwnerView({ kind: 'session_status', state, bindings: scope('different'), ui: { ready: true } }).terminal).toBeUndefined()
  })
})

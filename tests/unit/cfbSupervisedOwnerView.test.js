import { describe, expect, it, vi } from 'vitest'
import { readSupervisedOwnerView } from '../../scripts/mcp/cfbSupervisedOwnerView.mjs'
import { createCfbMcpProtocol } from '../../scripts/mcp/cfbProtocol.mjs'

const own = { partyId: 'player2', owner: 'Private own alias', aiActive: false }
const other = { partyId: 'player1', owner: 'Private other alias', aiActive: false, lastConnectedAt: 1 }
const selectedOwn = { id: 'secret-unit-own', type: 'harvester', owner: 'player2', health: 100, gas: 50, maxGas: 100, tileX: 4, tileY: 6, utilityQueue: { mode: 'refuel', targets: ['secret-target-own', 'secret-target-other'], currentTargetId: 'secret-target-other' } }
const ownRecipient = { id: 'secret-target-own', type: 'ambulance', owner: 'player2', health: 100, tileX: 9, tileY: 12 }
const remoteRecipient = { id: 'secret-target-other', type: 'ambulance', owner: 'player1', health: 100, tileX: 81, tileY: 82, gas: 2, maxGas: 100 }
const base = {
  gameStarted: true, gameInstanceId: 'secret-game-id', humanPlayer: 'player2', money: 1234,
  playerPowerSupply: 40, playerTotalPowerProduction: 70, playerPowerConsumption: 30,
  enemyPowerSupply: 9905, gamePaused: false, mapTilesX: 100, mapTilesY: 100,
  multiplayerSession: { localRole: 'client', isRemote: true, status: 'connected', inviteToken: 'secret-invite', alias: 'secret-player' },
  partyStates: [other, own], units: [selectedOwn, ownRecipient, remoteRecipient],
  buildings: [{ id: 'secret-yard', owner: 'player2', type: 'constructionYard', health: 100, x: 7, y: 8 }]
}
const binding = { instance: base.gameInstanceId, party: 'player2', role: 'guest' }
const ui = { ready: true, panelOpen: true, notices: ['Power Plant placement blocked.', 'secret opponent text', 'Harvester promoted to XP level 2'],
  buttons: { powerPlant: { unlocked: true, disabled: true, active: false, queued: 0, ready: 0, cost: 2000 }, hospital: { unlocked: true, disabled: false, active: true, queued: 1, ready: 1, cost: 400 } } }

const read = (kind, state = base, bindings = binding) => readSupervisedOwnerView({ kind, state, selected: [selectedOwn, remoteRecipient], bindings, ui })

describe('supervised own-player read projection', () => {
  it('[U09380] fails closed before explicit consent and on party or game identity change', () => {
    expect(read('session_status', base, {})).toMatchObject({ ready: false, consent: 'not_current' })
    expect(readSupervisedOwnerView({ kind: 'session_status', state: base, ui })).toEqual({ role: null, connection: 'not_authorized', ready: false, paused: null, consent: 'required', rejoin: null })
    expect(read('own_economy', { ...base, gameInstanceId: 'new-instance' })).toEqual({ error: 'SESSION_NOT_CURRENT' })
    expect(read('own_economy', { ...base, humanPlayer: 'player1' })).toEqual({ error: 'SESSION_NOT_CURRENT' })
    expect(read('own_economy', { ...base, partyStates: [other, { ...own, aiActive: true }] })).toEqual({ error: 'SESSION_NOT_CURRENT' })
    expect(read('own_economy', { ...base, isSpectator: true })).toEqual({ error: 'SESSION_NOT_CURRENT' })
    expect(read('own_economy', { ...base, replayMode: true })).toEqual({ error: 'SESSION_NOT_CURRENT' })
  })

  it('[U09381] reports guest reconnect state without stale own data or private identities', () => {
    expect(read('session_status')).toEqual({ role: 'guest', connection: 'connected', ready: true, paused: false, consent: 'granted', rejoin: null })
    const disconnected = { ...base, multiplayerSession: { ...base.multiplayerSession, status: 'disconnected', isRemote: false } }
    expect(read('session_status', disconnected)).toMatchObject({ connection: 'disconnected', ready: false, rejoin: 'manual_rejoin' })
    expect(read('own_service_units', disconnected)).toEqual({ error: 'SESSION_NOT_CURRENT' })
    expect(read('own_economy')).toMatchObject({ money: 1234, power: { available: 40, production: 70, consumption: 30 } })
  })

  it('[U09382] projects only own civilian tiles, fuel and own recipient counts, never IDs or other-party state', () => {
    const data = read('own_service_units')
    expect(data.count).toBe(2)
    expect(data.units[0]).toMatchObject({ type: 'harvester', selected: true, tile: { x: 4, y: 6 }, fuelPercent: 50, service: { queuedOwnRecipients: 1, activeOwnRecipient: false } })
    expect(data.units[1]).toMatchObject({ type: 'ambulance', selected: false, tile: { x: 9, y: 12 } })
    const entire = JSON.stringify([data, read('own_economy'), read('own_notifications'), read('own_yard_viewport')])
    for (const prohibited of ['secret-', 'Private own alias', 'Private other alias', '9905', '81', '82']) expect(entire).not.toContain(prohibited)
    expect(read('own_notifications')).toEqual({ panelOpen: true, notices: ['power_plant_placement_blocked', 'harvester_promotion_2'] })
  })

  it('[U09383] reports production availability and neutral evidence rather than treating a preview as placement', () => {
    const stock = read('own_production_status')
    expect(stock.items[0]).toMatchObject({ type: 'powerPlant', status: 'unavailable', reason: 'insufficient_money', lastVisibleFailure: 'power_plant_placement_blocked' })
    expect(stock.items.find(item => item.type === 'hospital')).toMatchObject({ status: 'ready_to_place', queued: 1, ready: 1 })
    expect(read('own_production_status', { ...base, buildingPlacementMode: true, currentBuildingType: 'hospital' }).items.find(item => item.type === 'hospital').status).toBe('placement_preview')
  })

  it('[U09384] host role uses own party only, exposes aggregate peer presence and rejects role change', () => {
    const hostState = { ...base, multiplayerSession: { localRole: 'host', isRemote: true, status: 'connected' }, partyStates: [other, own] }
    const hostBinding = { ...binding, role: 'host' }
    expect(read('session_status', hostState, hostBinding)).toMatchObject({ role: 'host', connection: 'host_peer_present', ready: true })
    expect(read('own_economy', hostState, hostBinding)).toMatchObject({ money: 1234 })
    expect(read('own_economy', hostState)).toEqual({ error: 'SESSION_NOT_CURRENT' })
  })

  it('[U09385] supervised protocol exposes read-only tools exclusively and rejects free args/actions', async() => {
    const adapter = { call: vi.fn(async() => ({ ready: true })) }
    const handle = createCfbMcpProtocol({ adapter, supervised: true, allowCivilianBuild: true })
    await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })
    await handle({ jsonrpc: '2.0', method: 'notifications/initialized' })
    const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    expect(list.result.tools.every(tool => tool.annotations.readOnlyHint)).toBe(true)
    expect(list.result.tools.map(tool => tool.name)).not.toContain('queue_one_power_plant')
    expect((await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'own_economy', arguments: { party: 'player1' } } })).error.code).toBe(-32602)
    expect((await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'queue_one_power_plant' } })).error.code).toBe(-32602)
    expect(adapter.call).not.toHaveBeenCalled()
  })
})

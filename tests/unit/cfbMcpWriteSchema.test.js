import { describe, expect, it, vi } from 'vitest'
import { createCfbMcpProtocol } from '../../scripts/mcp/cfbProtocol.mjs'
import { matchesGameSchema, OWN_GAME_ACTION_SCHEMA } from '../../src/input/mcpOwnerActionSchema.js'

const rpc = (method, params = {}) => ({ jsonrpc: '2.0', id: 1, method, params })
const ref = `e${'a'.repeat(24)}`
async function protocol(allowWrite, supervised = true) {
  const adapter = { call: vi.fn(async() => ({ ok: true })) }
  const call = createCfbMcpProtocol({ adapter, supervised, allowWrite })
  await call(rpc('initialize', { protocolVersion: '2025-11-25' }))
  await call({ jsonrpc: '2.0', method: 'notifications/initialized' })
  return { call, adapter }
}

describe('supervised local game command protocol', () => {
  it('[U09652] write tools are opt-in and absent from default and read-only modes', async() => {
    for (const [supervised, write] of [[false, true], [true, false]]) {
      const { call, adapter } = await protocol(write, supervised)
      expect((await call(rpc('tools/list'))).result.tools.map(tool => tool.name)).not.toContain('own_game_action')
      expect((await call(rpc('tools/call', { name: 'own_game_action', arguments: { action: 'jump', requestId: 'request123', x: 2, y: 3 } }))).error.code).toBe(-32602)
      expect(adapter.call).not.toHaveBeenCalled()
    }
  })
  it('[U09653] exact variants reject extra args, arbitrary scripts, raw entity IDs and unconfirmed sales', async() => {
    const { call, adapter } = await protocol(true)
    expect((await call(rpc('tools/list'))).result.tools).toHaveLength(12)
    for (const args of [
      { action: 'eval', code: 'return window' }, { action: 'sell', ref }, { action: 'sell', ref, confirm: false },
      { action: 'jump', x: -1, y: 2 }, { action: 'jump', x: 2.5, y: 2 }, { action: 'move', refs: ['raw-game-id'], x: 2, y: 3 },
      { action: 'move', refs: [ref], x: 3, y: 4, owner: 'player2' },
      { action: 'path', refs: [ref], points: Array.from({ length: 17 }, () => ({ x: 1, y: 2 })) },
      { action: 'jump', x: 3, y: 4, url: 'https://other.invalid' }
    ]) {
      expect((await call(rpc('tools/call', { name: 'own_game_action', arguments: { requestId: 'request123', ...args } }))).error.code).toBe(-32602)
    }
    expect(adapter.call).not.toHaveBeenCalled()
    const args = { action: 'sell', ref, confirm: true, requestId: 'request123' }
    expect((await call(rpc('tools/call', { name: 'own_game_action', arguments: args }))).result.isError).toBeUndefined()
    expect(adapter.call).toHaveBeenCalledWith('own_game_action', args)
  })
  it('[U09760] validates local plan commands, explicit cancellation and opaque plan-only references', async() => {
    const { call, adapter } = await protocol(true)
    const base = { requestId: 'request123' }
    const planRef = `p${'a'.repeat(24)}`
    for (const args of [
      { action: 'plan_building', itemType: 'unknown', x: 2, y: 3 }, { action: 'plan_building', itemType: 'powerPlant', x: 2, y: 3, owner: 'player2' },
      { action: 'plan_building', itemType: 'powerPlant', x: -1, y: 3 }, { action: 'cancel_plan', ref: planRef },
      { action: 'cancel_plan', ref: planRef, confirm: false }, { action: 'retry_plan', ref }
    ]) expect((await call(rpc('tools/call', { name: 'own_game_action', arguments: { ...base, ...args } }))).error.code).toBe(-32602)
    expect((await call(rpc('tools/call', { name: 'own_game_blueprints', arguments: { party: 'player2' } }))).error.code).toBe(-32602)
    expect(adapter.call).not.toHaveBeenCalled()
    expect((await call(rpc('tools/call', { name: 'own_game_action', arguments: { ...base, action: 'cancel_plan', ref: planRef, confirm: true } }))).result.isError).toBeUndefined()
  })
  it('[U09654] validates bounded tabular and waypoint action fields', async() => {
    expect(matchesGameSchema(OWN_GAME_ACTION_SCHEMA, { action: 'path', refs: [ref], points: [{ x: 3, y: 4 }], requestId: 'request123' })).toBe(true)
    expect(matchesGameSchema(OWN_GAME_ACTION_SCHEMA, { action: 'path', refs: [ref], points: [{ x: 3, y: 4, key: 'secret' }], requestId: 'request123' })).toBe(false)
    const { call } = await protocol(true)
    for (const count of [0, -1, 2.5, 9]) expect(matchesGameSchema(OWN_GAME_ACTION_SCHEMA, { action: 'produce', kind: 'unit', itemType: 'harvester', count, requestId: 'request123' })).toBe(false)
    expect(matchesGameSchema(OWN_GAME_ACTION_SCHEMA, { action: 'produce', kind: 'unit', itemType: 'harvester', count: 4, requestId: 'request123' })).toBe(true)
    expect((await call(rpc('tools/call', { name: 'own_game_entities', arguments: { offset: 5000 } }))).error.code).toBe(-32602)
    expect((await call(rpc('tools/call', { name: 'own_game_catalog', arguments: { section: 'perks' } }))).result.isError).toBeUndefined()
  })
})

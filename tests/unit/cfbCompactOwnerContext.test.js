import { describe, expect, it, vi } from 'vitest'
import { createOwnerContextTracker, estimateOwnerContextSize } from '../../scripts/mcp/cfbCompactOwnerContext.mjs'
import { createCfbMcpProtocol } from '../../scripts/mcp/cfbProtocol.mjs'

import { fixture, fixtureGrant as grant } from '../../scripts/mcp/compactOwnerFixture.mjs'

describe('supervised compact owner context', () => {
  it('[U09645] uses fixed positional tables without identities or private data', () => {
    const tracker = createOwnerContextTracker()
    const result = tracker.build(fixture())
    expect(result.mode).toBe('initial')
    expect(result.service.rows).toHaveLength(32)
    expect(result.buildings.rows.find(row => row[0] === 'oreRefinery')).toEqual(['oreRefinery', 4])
    expect(result.service.rows[0]).toEqual([0, 'harvester', false, 1, 7, 50, null, 0, false])
    expect(result.production.rows).toHaveLength(13)
    expect(result.production).toMatchObject({ evidence: 'own_ui_only', placementConfirmation: 'use_visible_notice_not_preview_color' })
    for (const secret of ['private-', 'Private Alias', 'Private Opponent', grant, 'player1', 'player2']) expect(JSON.stringify(result)).not.toContain(secret)
    expect(result.service.columns).not.toContain('id')
  })
  it('[U09646] returns minimal delta, no-op and dropped response replay from the actual received revision', () => {
    const tracker = createOwnerContextTracker()
    const first = tracker.build(fixture())
    const lost = tracker.build(fixture({ x: 2 }), { sinceRevision: first.revision })
    expect(lost.changes.service.changed[0][3]).toBe(2)
    const recovered = tracker.build(fixture({ x: 3 }), { sinceRevision: first.revision })
    expect(recovered.changes.service.changed).toEqual([[0, 'harvester', false, 3, 7, 50, null, 0, false]])
    expect(Object.keys(recovered.changes)).toEqual(['service'])
    expect(tracker.build(fixture({ x: 3 }), { sinceRevision: recovered.revision })).toEqual({
      contextVersion: '1.1', mode: 'delta', fromRevision: recovered.revision, revision: recovered.revision, changes: {}
    })
    expect(tracker.build(fixture({ x: 3 }), { sinceRevision: lost.revision }).changes.service.changed[0][3]).toBe(3)
  })
  it('[U09647] coalesces removed and added projection slots and truncation metadata', () => {
    const tracker = createOwnerContextTracker()
    const first = tracker.build(fixture({ count: 31 }))
    const more = tracker.build(fixture({ count: 33 }), { sinceRevision: first.revision })
    expect(more.changes.service.created[0][0]).toBe(31)
    expect(more.changes.serviceSummary.changed).toEqual([['summary', 33, true]])
    const fewer = tracker.build(fixture({ count: 30 }), { sinceRevision: more.revision })
    expect(fewer.changes.service.destroyed).toEqual([30, 31])
  })
  it('[U09648] returns a fresh resync after bounded history, grant changes, resets and independent streams', () => {
    const tracker = createOwnerContextTracker({ maxHistory: 2 })
    const first = tracker.build(fixture())
    const second = tracker.build(fixture({ money: 2000 }), { sinceRevision: first.revision })
    tracker.build(fixture({ money: 3000 }), { sinceRevision: second.revision })
    expect(tracker.build(fixture({ money: 3000 }), { sinceRevision: first.revision }).mode).toBe('resync')
    const newGrant = tracker.build(fixture({ grantId: '22222222-2222-4333-8444-555555555555' }), { sinceRevision: second.revision })
    expect(newGrant.mode).toBe('resync')
    tracker.reset()
    expect(tracker.build(fixture(), { sinceRevision: newGrant.revision }).mode).toBe('resync')
    expect(createOwnerContextTracker().build(fixture(), { sinceRevision: newGrant.revision }).mode).toBe('resync')
  })
  it('[U09649] enforces typed bounded revision and does not commit malformed or oversized projection', () => {
    const tracker = createOwnerContextTracker()
    const first = tracker.build(fixture())
    expect(() => tracker.build(fixture(), { sinceRevision: 1 })).toThrow()
    const bad = fixture()
    bad.service.units[0].type = 'x'.repeat(20_000)
    expect(() => tracker.build(bad, { sinceRevision: first.revision })).toThrow()
    expect(tracker.build(fixture(), { sinceRevision: first.revision }).mode).toBe('resync')
  })
  it('[U09650] estimates size with the existing LLM estimator and sharply reduces repeated context', () => {
    const firstView = fixture()
    const tracker = createOwnerContextTracker()
    const initial = tracker.build(firstView)
    const nextView = fixture({ x: 2 })
    const delta = tracker.build(nextView, { sinceRevision: initial.revision })
    const { grant: _ignored, ...legacy } = nextView
    expect(estimateOwnerContextSize(initial).bytes).toBeLessThan(estimateOwnerContextSize(legacy).bytes)
    expect(estimateOwnerContextSize(delta).bytes).toBeLessThan(estimateOwnerContextSize(initial).bytes / 4)
    expect(estimateOwnerContextSize(delta).estimatedTokens).toBe(Math.ceil(JSON.stringify(delta).length / 4))
  })
  it('[U09651] advertises only the scoped revision field and rejects arbitrary arguments without consuming cursor', async() => {
    const tracker = createOwnerContextTracker()
    const adapter = { call: vi.fn(async(_kind, args) => tracker.build(fixture(), args)) }
    const handle = createCfbMcpProtocol({ adapter, supervised: true })
    await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })
    await handle({ jsonrpc: '2.0', method: 'notifications/initialized' })
    const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    expect(list.result.tools).toHaveLength(7)
    expect(list.result.tools.every(tool => tool.annotations.readOnlyHint)).toBe(true)
    const call = args => handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'own_context', arguments: args } })
    const first = JSON.parse((await call({})).result.content[0].text)
    expect((await call({ sinceRevision: first.revision, party: 'player1' })).error.code).toBe(-32602)
    expect((await call({ sinceRevision: '../invite' })).error.code).toBe(-32602)
    expect((await call({ sinceRevision: 1 })).error.code).toBe(-32602)
    expect(JSON.parse((await call({ sinceRevision: first.revision })).result.content[0].text).changes).toEqual({})
    expect(adapter.call).toHaveBeenCalledTimes(2)
  })
})

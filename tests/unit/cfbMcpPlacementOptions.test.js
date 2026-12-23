import { describe, expect, it, vi } from 'vitest'
import { getMcpPlacementOptions } from '../../src/input/mcpPlacementOptions.js'
import { matchesGameSchema, OWN_PLACEMENT_OPTIONS_SCHEMA } from '../../src/input/mcpOwnerActionSchema.js'

const input = { type: 'powerPlant', anchors: [{ x: 10, y: 10, width: 3, height: 3 }], mapWidth: 100, mapHeight: 100, isVisible: () => true, isValid: () => true }
describe('bounded own civilian placement options', () => {
  it('[U09750] paginates deterministic compact legal points with no hidden attributes', () => {
    const first = getMcpPlacementOptions({ ...input, limit: 3, isValid: (x, y) => (x + y) % 2 === 0 })
    const second = getMcpPlacementOptions({ ...input, limit: 3, offset: first.nextOffset, isValid: (x, y) => (x + y) % 2 === 0 })
    expect(first).toMatchObject({ status: 'ready', columns: ['x', 'y'], nextOffset: 3 })
    expect(first.rows).toHaveLength(3)
    expect(second.rows).toHaveLength(3)
    expect(first.rows.concat(second.rows).every(([x, y]) => (x + y) % 2 === 0)).toBe(true)
    expect(new Set(first.rows.concat(second.rows).map(row => row.join(','))).size).toBe(6)
  })
  it('[U09751] never probes a hidden footprint or blueprint extension', () => {
    const isValid = vi.fn(() => true)
    const result = getMcpPlacementOptions({ ...input, type: 'vehicleWorkshop', isVisible: (x, y) => y < 9, isValid })
    expect(result.rows.every(([, y]) => y + 4 < 9)).toBe(true)
    expect(isValid.mock.calls.every(([, y]) => y + 4 < 9)).toBe(true)
    expect(getMcpPlacementOptions({ ...input, isVisible: () => false, isValid }).rows).toEqual([])
  })
  it('[U09752] rejects unbounded queries, private party and coordinates in schema, and caps live scans', () => {
    for (const args of [{ itemType: 'powerPlant', limit: 33 }, { itemType: 'powerPlant', offset: 256 }, { itemType: 'powerPlant', x: 1 }, { itemType: 'powerPlant', owner: 'player2' }, { itemType: 'unknown' }]) {
      expect(matchesGameSchema(OWN_PLACEMENT_OPTIONS_SCHEMA, args)).toBe(false)
    }
    expect(matchesGameSchema(OWN_PLACEMENT_OPTIONS_SCHEMA, { itemType: 'fireDepartment', limit: 32, offset: 224 })).toBe(true)
    const anchors = Array.from({ length: 60 }, (_, i) => ({ x: (i % 6) * 15, y: Math.floor(i / 6) * 8, width: 4, height: 4 }))
    const isValid = vi.fn(() => false)
    expect(getMcpPlacementOptions({ ...input, anchors, isValid })).toMatchObject({ rows: [], truncated: true })
    expect(isValid.mock.calls.length).toBeLessThanOrEqual(2048)
    expect(getMcpPlacementOptions({ ...input, anchors, offset: 250 })).toMatchObject({ rows: expect.any(Array), nextOffset: null, truncated: true })
  })
})

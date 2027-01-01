import { describe, expect, it, vi } from 'vitest'
import { canPlaceBuilding } from '../../src/validation/buildingPlacement.js'
import { normalizeTemplate, planTemplate, readTemplates } from '../../src/planning/buildingTemplates.js'

const plant = { type: 'powerPlant', x: 0, y: 0 }
const layout = { name: 'Power', items: [plant, { ...plant, x: 4 }] }
function preview(template = layout, overrides = {}, place = () => true) {
  const state = {
    humanPlayer: 'player1', money: 4000, buildings: [{ type: 'constructionYard', health: 1, owner: 'player1' }],
    availableBuildingTypes: new Set(['powerPlant', 'oreRefinery']), ...overrides
  }
  return planTemplate(template, { x: 9, y: 10 }, state, { getConstructionYardMultiplier: () => 1 },
    place, () => document.createElement('button'))
}

describe('ordinary building templates', () => {
  it('[U71470] round trips signed offsets and rejects malformed or unsupported records', () => {
    const signed = { name: 'Pair', items: [plant, { ...plant, y: -4 }] }
    expect(readTemplates(JSON.stringify([signed, null, { ...layout, items: [plant, { ...plant, type: 'unknown' }] }]))).toEqual([signed])
    expect(readTemplates('bad')).toEqual([])
    expect(normalizeTemplate({ name: '  ', items: layout.items })).toBeNull()
    expect(normalizeTemplate({ ...layout, items: [plant] })).toBeNull()
    expect(normalizeTemplate({ ...layout, items: [plant, { ...plant, x: 1.1 }] })).toBeNull()
  })

  it('[U71471] quotes the complete group and checks the second position against the first without reserving it', () => {
    const blueprints = []
    const place = vi.fn((bp, plans) => plans.length === 0 || plans[0].x === 9)
    const result = preview(layout, { blueprints }, place)
    expect(result.cost).toBe(4000)
    expect(result.error).toBeFalsy()
    expect(result.entries.map(e => e.bp.x)).toEqual([9, 13])
    expect(blueprints).toEqual([])
    expect(place).toHaveBeenCalledTimes(2)
    expect(preview(layout, { money: 3999 }).error).toMatch(/funds/)
  })

  it('[U71472] rejects overlapping members, queued footprints and refinery access conflicts', () => {
    expect(preview({ ...layout, items: [plant, { ...plant, x: 2 }] }).error).toMatch(/Blocked/)
    expect(preview(layout, { blueprints: [{ ...plant, x: 15, y: 12 }] }).error).toMatch(/Blocked/)
    expect(preview(layout, { blueprints: [{ type: 'oreRefinery', x: 16, y: 10 }] }).error).toMatch(/Blocked/)
  })

  it('[U71473] rejects unavailable prerequisites and newly blocked locations on revalidation', () => {
    expect(preview({ ...layout, items: [plant, { ...plant, type: 'oreRefinery', x: 5 }] }, { money: 20000 }).error).toMatch(/Power Plant/)
    expect(preview(layout, { availableBuildingTypes: new Set() }).error).toMatch(/unavailable/)
    const grid = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => ({ type: 'land' })))
    const yard = { type: 'constructionYard', x: 10, y: 13, width: 4, height: 3, owner: 'player1' }
    const check = ({ type, x, y }) => canPlaceBuilding(type, x, y, grid, [], [yard], [], 'player1')
    expect(preview(layout, {}, check).error).toBeFalsy()
    grid[12][15].building = { type: 'powerPlant' }
    expect(preview(layout, {}, check).entries.map(e => Boolean(e.error))).toEqual([false, true])
    delete grid[12][15].building
    const offEdge = { ...layout, items: [plant, { ...plant, x: 5 }] }
    expect(preview(offEdge, {}, check).error).toMatch(/Blocked/)
  })
})

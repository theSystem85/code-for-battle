import { bridges } from '../../src/game/bridgeRoads.js'
import { describe, expect, it } from 'vitest'
import { addRiverFords, paintRiver, planRiver } from '../../src/game/riverTerrain.js'

describe('river terrain', () => {
  it('[U07517] reserves overlapping strips within the budget in both orientations', () => {
    for (const value of [0.2, 0.8]) {
      const { across, strips } = planRiver(80, 120, 480, new Set(), () => value)
      expect(across).toBe(value < 0.5)
      expect(strips).toHaveLength(across ? 80 : 120)
      expect(strips.reduce((n, s) => n + s.hi - s.lo + 1, 0)).toBeLessThanOrEqual(480)
      for (let i = 1; i < strips.length; i++) {
        const a = strips[i - 1]
        const b = strips[i]
        expect(Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) + 1).toBeGreaterThanOrEqual(2)
      }
    }
  })

  it('[U07518] switches axis for protected tiles and abandons impossible routes', () => {
    const blocked = new Set(Array.from({ length: 80 }, (_, i) => '0,' + i))
    expect(planRiver(80, 80, 600, blocked, () => 0.2).across).toBe(false)
    for (let i = 0; i < 80; i++) blocked.add(i + ',0')
    expect(planRiver(80, 80, 600, blocked, () => 0.2)).toBeNull()
  })

  it('[U07519] cuts two double-width street fords between dry banks and skips open water', () => {
    for (const value of [0.2, 0.8]) {
      const plan = planRiver(80, 80, 600, new Set(), () => value)
      const grid = Array.from({ length: 80 }, () => Array.from({ length: 80 }, () => ({ type: 'land' })))
      paintRiver(grid, plan)
      addRiverFords(grid, plan)
      const spans = bridges(grid)
      expect(spans).toHaveLength(2)
      const lanes = spans.flatMap(span => {
        const axis = plan.across ? span.x : span.y
        return [axis, axis + 1]
      })
      expect(new Set(lanes).size).toBe(4)
      plan.strips.forEach(({ lo, hi }, i) => {
        const ford = lanes.includes(i)
        for (let j = lo - 1; j <= hi + 1; j++) {
          const tile = plan.across ? grid[j][i] : grid[i][j]
          if (ford) expect(tile.type).toBe('street')
          else if (j >= lo && j <= hi) expect(tile.type).toBe('water')
        }
      })
      for (const row of grid) for (const tile of row) tile.type = 'water'
      addRiverFords(grid, plan)
      expect(grid.flat().every(tile => tile.type === 'water')).toBe(true)
    }
  })
})

it('[U07525] shares river sections across both axes and clears stale or malformed routes', async() => {
  const { setRiverRoute, saveRiverRoute, restoreRiverRoute, bakeRiverSections, riverRect } = await import('../../src/game/riverFlow.js')
  const grid = Array.from({ length: 60 }, () => Array(80))
  for (const direction of [.2, .8]) {
    const plan = planRiver(80, 60, 480, new Set(), () => direction)
    setRiverRoute(grid, plan)
    const sections = bakeRiverSections(grid)
    expect(sections.byteLength).toBe(8 * (plan.strips.length + 1))
    expect(sections[0] > 0).toBe(plan.across)
    expect(sections[1] % 1).toBe(0)
    expect(sections.at(-1) % 1).toBe(0)
    const cross = plan.strips[8].lo + 1
    const rect = i => plan.across ? riverRect(sections, i, cross) : riverRect(sections, cross, i)
    expect(rect(8)[1]).toBe(rect(9)[0])
    expect(rect(8)[3]).toBe(rect(9)[2])
    expect(rect(8)[3] % 1).toBe(.5)
    expect(riverRect(sections, 0, 0)).toEqual([0, 0, 1, 1])
    const codes = saveRiverRoute(grid)
    restoreRiverRoute(grid, codes)
    expect(bakeRiverSections(grid)).toEqual(sections)
    codes[5] = 0
    restoreRiverRoute(grid, codes)
    expect(bakeRiverSections(grid)).toBeNull()
  }
})

it('[U07530] rejects lake and sea overlap even when both ends of a proposed crossing are dry', () => {
  const grid = Array.from({ length: 80 }, () => Array.from({ length: 80 }, () => ({ type: 'land' })))
  const plan = planRiver(80, 80, 600, new Set(), () => .2)
  // Place pre-existing water at every potential pier, leaving dry banks.
  plan.strips.forEach(({ lo }, x) => { grid[lo + 1][x].type = 'water' })
  const open = paintRiver(grid, plan)
  addRiverFords(grid, plan, open)
  expect(bridges(grid)).toHaveLength(0)
  expect(grid.flat().some(tile => tile.type === 'street')).toBe(false)
})

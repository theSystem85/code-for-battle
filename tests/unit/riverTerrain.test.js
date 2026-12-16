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
      plan.strips.forEach(({ lo, hi }, i) => {
        const ford = [20, 21, 60, 61].includes(i)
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

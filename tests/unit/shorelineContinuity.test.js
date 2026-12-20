import { describe, it, expect } from 'vitest'
import { roadFringeMask, shoreMaterial, shorelineCornerMask, shorelineCoverage } from '../../src/rendering/organicTerrain.js'

describe('organic shoreline junctions', () => {
  for (const beachPattern of [false, 0, 1, 2, 3, 4, 5]) for (const inward of [false, true]) for (let rotation = 0; rotation < 4; rotation++) {
    it(`[U04014] ${beachPattern === false ? 'smooth' : `beach variant ${beachPattern}`} ${inward ? 'inward' : 'outward'} corner ${rotation} connects across every edge`, () => {
      let grid = Array.from({ length: 7 }, (_, y) => Array.from({ length: 7 }, (_, x) => ({
        type: ((x < 3 && y < 3) !== inward) ? 'land' : 'water'
      })))
      for (let r = 0; r < rotation; r++) grid = grid[0].map((_, x) => grid.map(row => row[x]).reverse())
      const maskAt = (x, y) => grid[y][x].type === 'land' ? 15 : shorelineCornerMask(grid, x, y)
      let partial = 0
      for (let y = 1; y < 5; y++) for (let x = 1; x < 5; x++) {
        const mask = maskAt(x, y)
        for (let i = 0; i <= 32; i++) {
          const t = i / 32
          expect(shorelineCoverage(mask, 1, t, 0.2, beachPattern)).toBeCloseTo(shorelineCoverage(maskAt(x + 1, y), 0, t, 0.2, beachPattern), 10)
          expect(shorelineCoverage(mask, t, 1, 0.2, beachPattern)).toBeCloseTo(shorelineCoverage(maskAt(x, y + 1), t, 0, 0.2, beachPattern), 10)
          const alpha = shorelineCoverage(mask, t, t, 0.2, beachPattern)
          if (alpha > 0 && alpha < 1) partial++
        }
      }
      expect(partial).toBeGreaterThan(0)
    })
  }

  it('[U04015] moves the visibly irregular contour to straight sand/water edges', () => {
    const straightTopLandMask = 3
    const smoothSamples = [0.125, 0.375, 0.625, 0.875].map(u => shorelineCoverage(straightTopLandMask, u, 0.5))
    const beachSamples = [0.125, 0.375, 0.625, 0.875].map(u => shorelineCoverage(straightTopLandMask, u, 0.5, 0.2, 0))

    expect(new Set(smoothSamples.map(value => value.toFixed(8))).size).toBe(1)
    expect(new Set(beachSamples.map(value => value.toFixed(8))).size).toBeGreaterThan(1)
  })

  it('[U04016] keeps independently selected beach variants aligned at shared edges', () => {
    for (let firstVariant = 0; firstVariant < 6; firstVariant++) for (let secondVariant = 0; secondVariant < 6; secondVariant++) {
      for (let i = 0; i <= 32; i++) {
        const t = i / 32
        expect(shorelineCoverage(3, 1, t, 0.2, firstVariant)).toBeCloseTo(shorelineCoverage(3, 0, t, 0.2, secondVariant), 10)
        expect(shorelineCoverage(6, t, 1, 0.2, firstVariant)).toBeCloseTo(shorelineCoverage(6, t, 0, 0.2, secondVariant), 10)
      }
    }
  })
})

describe('shore materials and bridge approaches', () => {
  it('[U07548] continues a mixed bank across the water mask without a solid fallback stripe', () => {
    const layers = [
      { biome: 'grass', cornerWeights: [1, 1, .25, .75] },
      { biome: 'sand', cornerWeights: [0, 0, .75, .25] }
    ]
    const grid = [[{ type: 'land', biomeBlend: { layers } }], [{ type: 'water' }]]
    const snapshot = JSON.stringify(grid)
    const result = shoreMaterial(grid, 0, 1, 'sand')
    expect(result.layers[0].cornerWeights).toEqual([.75, .25, .25, .75])
    expect(result.layers[1].cornerWeights).toEqual([.25, .75, .75, .25])
    expect(result.layers[1].underlayWeights).toEqual(result.layers[0].cornerWeights)
    expect(JSON.stringify(grid)).toBe(snapshot)
    layers[0].cornerWeights[2] = .5
    layers[1].cornerWeights[2] = .5
    expect(shoreMaterial(grid, 0, 1, 'sand').key).not.toBe(result.key)
  })

  it('[U07549] retains the uniform shoreline path and skips bridge asphalt over water', () => {
    const grid = [[{ type: 'street' }, { type: 'street' }], [{ type: 'street' }, { type: 'water' }]]
    expect(shoreMaterial(grid, 1, 1, 'snow')).toBe('snow')
    expect(roadFringeMask(grid, 1, 1)).toBe(1)
    grid[0][1].bridge = {}
    expect(roadFringeMask(grid, 1, 1)).toBe(0)
    delete grid[0][1].bridge
    grid[1][1].bridgeGap = true
    expect(roadFringeMask(grid, 1, 1)).toBe(0)
  })
})

// FEAT-0a09eb999bf5412eae0003d7b348e245 — follow-up criteria for #1397:
// seamless relief transitions, independent level bounds and the smooth
// display-only contour. No gameplay or weapon logic is involved.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '../setup.js'
import { gameState } from '../../src/gameState.js'
import { surfaceAt, prepareRelief, prepareReliefEditedTiles, drawRelief, drawTierRing, pitchSprite } from '../../src/rendering/landRelief.js'
import { landLevelBound, reliefBounds, reserveRelief } from '../../src/game/landRelief.js'
import { generateMap } from '../../src/gameSetup.js'
import { migrateLiveState } from '../../src/gameStateMigrations.js'
vi.mock('../../src/rendering.js', () => ({ preloadTileTextures: vi.fn() }))

function makeBakeCanvas() {
  const canvas = { width: 0, height: 0, imageData: null }
  canvas.getContext = () => ({
    createImageData: (width, height) => {
      const image = { data: new Uint8ClampedArray(width * height * 4), width, height }
      canvas.imageData = image
      return image
    },
    putImageData: image => { canvas.imageData = image }
  })
  return canvas
}

function shadeAt(canvas, px, py) {
  const data = canvas.imageData.data
  const i = (py * canvas.width + px) * 4
  const alpha = data[i + 3] / 255
  const magnitude = Math.min(0.65, alpha)
  return (data[i] === 255 ? 1 : -1) * magnitude
}

describe('continuous relief surface', () => {
  let grid
  beforeEach(() => {
    // Deterministic pseudo-random levels including flats and both signs.
    let s = 12345
    const rand = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
    grid = Array.from({ length: 7 }, () => Array.from({ length: 7 }, () => {
      const r = rand()
      return { type: 'land', landLevel: r < 0.3 ? 0 : r < 0.5 ? -2 : r < 0.7 ? 3 : r < 0.85 ? -7 : 5 }
    }))
  })

  it('[U11293] keeps the shared surface identical on both sides of every tile edge', () => {
    for (let y = -1; y <= 7; y++) {
      for (let x = -1; x <= 7; x++) {
        for (const t of [0.13, 0.37, 0.5, 0.63, 0.87]) {
          // Vertical edge between (x-1,y) and (x,y) at fx = x-0.5.
          const across = surfaceAt(grid, x - 0.5 + 1e-9, y + t) - surfaceAt(grid, x - 0.5 - 1e-9, y + t)
          expect(Math.abs(across)).toBeLessThan(1e-7)
          // Horizontal edge between (x,y-1) and (x,y) at fy = y-0.5.
          const acrossY = surfaceAt(grid, x + t, y - 0.5 + 1e-9) - surfaceAt(grid, x + t, y - 0.5 - 1e-9)
          expect(Math.abs(acrossY)).toBeLessThan(1e-7)
        }
      }
    }
  })

  it('[U11294] holds plateaus exact and support compact within two tiles', () => {
    const plateau = Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => ({ landLevel: 4 })))
    expect(surfaceAt(plateau, 2.5, 2.5)).toBeCloseTo(4, 10)
    const lone = [[{ landLevel: -3 }]]
    expect(surfaceAt(lone, 4, 0.5)).toBe(0)
    expect(surfaceAt(lone, -3.5, 0.5)).toBe(0)
    expect(surfaceAt(lone, 2, 0.5)).toBe(0)
    expect(Math.abs(surfaceAt(lone, 1.5, 0.5))).toBeGreaterThan(0)
  })
})

describe('seam-free baked relief pixels', () => {
  it('[U11295] removes the vertical and horizontal seam steps at mixed-level transitions', () => {
    // The legacy mask domes jumped up to 0.5 height across these adjacent
    // +1/-1 tile pairs (owner screenshot artifact); the shared surface must
    // keep the baked shade continuous across every shared edge.
    const grid = [[
      { landLevel: 1 }, { landLevel: -1 }, { landLevel: 1 }, { landLevel: -1 },
      { landLevel: 1 }, { landLevel: -1 }
    ]]
    const created = []
    const mock = vi.spyOn(document, 'createElement').mockImplementation(() => {
      const canvas = makeBakeCanvas()
      created.push(canvas)
      return canvas
    })
    try {
      prepareRelief(grid, true, undefined, undefined, 1)
      expect(created.length).toBe(6)
      for (const canvas of created) expect(canvas.imageData).toBeTruthy()
      let worstEdge = 0
      let worstInner = 0
      for (let x = 0; x < created.length - 1; x++) {
        const a = created[x], b = created[x + 1]
        for (let py = 0; py < a.height; py++) {
          // Right-most column of A against left-most column of B.
          worstEdge = Math.max(worstEdge, Math.abs(shadeAt(a, a.width - 1, py) - shadeAt(b, 0, py)))
          for (let px = 0; px < a.width - 1; px++) {
            worstInner = Math.max(worstInner, Math.abs(shadeAt(a, px, py) - shadeAt(a, px + 1, py)))
          }
        }
      }
      // A continuous field may differ by one pixel step across the edge; the
      // legacy discontinuity was an order of magnitude larger (saturated,
      // sign-flipped alpha on both sides).
      expect(worstEdge).toBeLessThanOrEqual(Math.max(worstInner * 1.5, 0.02) + 1e-6)
      expect(worstEdge).toBeLessThan(0.5)
      // Vertical stacking must be continuous as well.
      const stacked = [[{ landLevel: 2 }], [{ landLevel: -2 }], [{ landLevel: 2 }]]
      const vertical = []
      const mock2 = vi.spyOn(document, 'createElement').mockImplementation(() => {
        const canvas = makeBakeCanvas()
        vertical.push(canvas)
        return canvas
      })
      try {
        prepareRelief(stacked, true, undefined, undefined, 1)
        expect(vertical.length).toBe(3)
        for (let y = 0; y < vertical.length - 1; y++) {
          const a = vertical[y], b = vertical[y + 1]
          for (let px = 0; px < a.width; px++) {
            const step = Math.abs(shadeAt(a, px, a.height - 1) - shadeAt(b, px, 0))
            expect(step).toBeLessThan(0.5)
          }
        }
      } finally { mock2.mockRestore() }
    } finally { mock.mockRestore() }
  })

  it('[U11296] restores nearest-neighbour smoothing state around the relief pass', () => {
    const grid = [[{ landLevel: 1 }, { landLevel: 2 }]]
    const observed = []
    const ctx = {
      imageSmoothingEnabled: true,
      drawImage: vi.fn(() => observed.push(ctx.imageSmoothingEnabled))
    }
    const mock = vi.spyOn(document, 'createElement').mockImplementation(makeBakeCanvas)
    try {
      prepareRelief(grid, true, undefined, undefined, 1)
      drawRelief(ctx, grid, { x: 0, y: 0 }, 0, 0, 2, 1)
      expect(observed.length).toBe(2)
      expect(observed.every(enabled => enabled === false)).toBe(true)
      expect(ctx.imageSmoothingEnabled).toBe(true)
    } finally { mock.mockRestore() }
  })
})

describe('independent highest and deepest levels', () => {
  it('[U11297] sanitizes bounds and keeps the legacy +/-1 defaults', () => {
    expect([null, undefined, '', 'bad', 11, -1, '5', 2.6, 0].map(v => landLevelBound(v)))
      .toEqual([1, 1, 1, 1, 10, 0, 5, 3, 0])
    expect(reliefBounds({})).toEqual({ max: 1, deep: 1 })
    expect(reliefBounds({ mapLandMaxLevel: 4, mapLandDeepLevel: 0 })).toEqual({ max: 4, deep: 0 })
  })

  it('[U11298] cycles patch levels through the configured range without extra RNG draws', () => {
    const levelsFor = (max, deep) => {
      const grid = Array.from({ length: 120 }, () => Array.from({ length: 120 }, () => ({ type: 'land' })))
      const protectedTiles = new Set()
      let seed = 777
      const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
      reserveRelief(grid, 0, rand, protectedTiles, max, deep)
      return grid.flat().map(t => t.landLevel || 0)
    }
    const legacy = levelsFor(1, 1)
    expect(legacy.some(z => z === 1)).toBe(true)
    expect(legacy.some(z => z === -1)).toBe(true)
    expect(legacy.every(z => Math.abs(z) <= 1)).toBe(true)
    // The default bounds reproduce exactly the legacy alternating placement:
    // running twice with the same stream yields the identical field.
    expect(levelsFor(1, 1)).toEqual(legacy)
    const wide = levelsFor(3, 2)
    expect(wide.every(z => z >= -2 && z <= 3)).toBe(true)
    expect(wide.some(z => z >= 2)).toBe(true)
    expect(wide.some(z => z <= -2)).toBe(true)
    // Zero bounds in one direction exclude that sign entirely.
    const noDeep = levelsFor(2, 0)
    expect(noDeep.every(z => z >= 0)).toBe(true)
    const none = levelsFor(0, 0)
    expect(none.every(z => z === 0)).toBe(true)
  })

  it('[U11299] generates multi-level maps inside the bounds and migrates old saves', () => {
    Object.assign(gameState, {
      mapLandFlattening: 0, mapLandMaxLevel: 4, mapLandDeepLevel: 3,
      mapRiver: true, mapCenterLake: true, mapShoreNorth: true, mapShoreWest: true,
      mapShoreSouth: true, mapShoreEast: true
    })
    const grid = []
    generateMap(212, grid, 96, 96)
    const levels = grid.flat().map(t => t.landLevel || 0)
    expect(levels.every(z => z >= -3 && z <= 4)).toBe(true)
    expect(levels.some(z => z > 1)).toBe(true)
    expect(levels.some(z => z < -1)).toBe(true)
    expect(migrateLiveState(Object.freeze({ schemaVersion: 21, gameState: Object.freeze({}) }), 21, 22))
      .toEqual({ schemaVersion: 22, gameState: { mapLandMaxLevel: 1, mapLandDeepLevel: 1 } })
    expect(migrateLiveState({ schemaVersion: 21, gameState: { mapLandMaxLevel: 6, mapLandDeepLevel: 2 } }, 21, 22))
      .toEqual({ schemaVersion: 22, gameState: { mapLandMaxLevel: 6, mapLandDeepLevel: 2 } })
    Object.assign(gameState, { mapLandMaxLevel: 1, mapLandDeepLevel: 1 })
  })
})

describe('smooth display-only tier contour', () => {
  it('[U11300] crossfades through the palette instead of hard colour cuts', () => {
    // A ring crossing straight from -3 to +3 must ease through intermediate
    // palette steps (including the flat-land cue) at the supplied radius.
    const grid = Array.from({ length: 9 }, () => Array.from({ length: 9 }, (_, x) => ({ landLevel: x < 4 ? -3 : 3 })))
    const colors = new Set()
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(),
      stroke() { colors.add(this.strokeStyle) }
    }
    drawTierRing(ctx, grid, { x: 128, y: 128 }, 144, 144, 64, 300, 300)
    expect(ctx.arc.mock.calls.every(call => call[2] === 64)).toBe(true)
    expect(colors.size).toBeGreaterThan(2)
    expect(colors.has('#e8f4ff')).toBe(true)
    for (const color of colors) expect(color).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('[U11301] keeps level +/-1 on the historical colours and draws the full circle once', () => {
    const grid = Array.from({ length: 9 }, () => Array.from({ length: 9 }, (_, x) => ({ landLevel: x < 4 ? -1 : x > 4 ? 1 : 0 })))
    const colors = new Set()
    let strokes = 0
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(),
      stroke() { strokes++; colors.add(this.strokeStyle) }
    }
    drawTierRing(ctx, grid, { x: 128, y: 128 }, 144, 144, 64, 300, 300)
    expect(colors.has('#ff933e')).toBe(true)
    expect(colors.has('#e8f4ff')).toBe(true)
    expect(colors.has('#ffe459')).toBe(true)
    // Runs plus transition arcs still cover the circumference without gaps:
    // every drawn arc stays on the supplied radius.
    expect(ctx.arc.mock.calls.every(call => call[2] === 64)).toBe(true)
    expect(strokes).toBeGreaterThan(0)
  })
})

describe('independent terrain presentation review', () => {
  function drawnTiles(grid) {
    const tiles = new Map()
    const ctx = { imageSmoothingEnabled: true,
      drawImage(canvas, x, y) { tiles.set(`${x / 32},${y / 32}`, canvas) } }
    drawRelief(ctx, grid, { x: 0, y: 0 }, 0, 0, grid[0].length, grid.length)
    return tiles
  }

  it('[U13150] bakes the same asymmetric x/y surface used for visual pitch and preserves its directional gradient', () => {
    const grid = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => ({ type: 'land' })))
    grid[1][3].landLevel = 5
    grid[3][1].landLevel = -2
    grid[2][2].landLevel = 1
    grid[4][3].landLevel = -3
    const mock = vi.spyOn(document, 'createElement').mockImplementation(makeBakeCanvas)
    try {
      prepareRelief(grid, true, undefined, undefined, 1)
      const canvas = drawnTiles(grid).get('2,2')
      expect(canvas).toBeTruthy()
      for (const [px, py] of [[4,7],[25,4],[12,17],[3,28],[26,25],[31,8]]) {
        const fx = 1.5 + (px + 0.5) / canvas.width
        const fy = 1.5 + (py + 0.5) / canvas.height
        const body = surfaceAt(grid,fx,fy)
        const gradient = surfaceAt(grid,fx + 0.06,fy + 0.08) - surfaceAt(grid,fx - 0.06,fy - 0.08)
        const shade = gradient * 3.6 * 1.42 + 0.13 * Math.max(-3, Math.min(3, body))
        const expected = Math.sign(shade) * Math.min(0.65, Math.abs(shade))
        expect(Math.abs(shadeAt(canvas,px,py) - expected)).toBeLessThan(0.005)
      }
      const ctx = { save: vi.fn(), translate: vi.fn(), transform: vi.fn() }
      const rise = Math.max(-0.85, Math.min(0.85,
        6 * (surfaceAt(grid,2.12,2) - surfaceAt(grid,1.88,2))))
      expect(pitchSprite(ctx,grid,{ x:64,y:64,direction:0 },80,80)).toBe(true)
      expect(ctx.transform.mock.calls[0][1]).toBeCloseTo(-rise * 0.52,10)
    } finally { mock.mockRestore() }
  })

  it('[U13151] does not tint water, road or cliff cells and feathers the ordinary land edge', () => {
    const grid = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => ({ type: 'land' })))
    grid[2][2].landLevel = 4
    grid[2][3] = { type: 'water' }
    grid[1][2] = { type: 'street' }
    grid[3][2] = { type:'land', cliffLevel: 1 }
    const mock = vi.spyOn(document, 'createElement').mockImplementation(makeBakeCanvas)
    try {
      prepareRelief(grid, true, undefined, undefined, 1)
      const tiles = drawnTiles(grid)
      expect(tiles.has('3,2')).toBe(false)
      expect(tiles.has('2,1')).toBe(false)
      expect(tiles.has('2,3')).toBe(false)
      const canvas = tiles.get('2,2')
      expect(Math.abs(shadeAt(canvas,15,16))).toBeGreaterThan(0.1)
      expect(Math.abs(shadeAt(canvas,31,16))).toBeLessThan(0.01)
      expect(Math.abs(shadeAt(canvas,16,0))).toBeLessThan(0.01)
      expect(Math.abs(shadeAt(canvas,16,31))).toBeLessThan(0.01)
    } finally { mock.mockRestore() }
  })

  it('[U13152] prepares overlapping multi-tile brush windows once without changing their resulting artwork', () => {
    const grid = Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => ({ type: 'land' })))
    grid[1][1].landLevel = 6
    const created = []
    const mock = vi.spyOn(document, 'createElement').mockImplementation(() => {
      const canvas = makeBakeCanvas()
      created.push(canvas)
      return canvas
    })
    try {
      prepareRelief(grid, true, undefined, undefined, 1)
      const changes = []
      for (let y = 3; y < 6; y++) for (let x = 3; x < 6; x++) {
        changes.push({ x,y })
        grid[y][x].landLevel = (x + 2 * y) % 4 + 1
      }
      created.length = 0
      prepareReliefEditedTiles(grid, changes, 1)
      // A 3x3 brush + 2-cell fringe affects at most 7x7 distinct bakes,
      // not nine independent cascades of 25.
      expect(created.length).toBeLessThanOrEqual(49)
      const batch = drawnTiles(grid)
      expect(batch.size).toBeGreaterThan(25)
      prepareRelief(grid,true,undefined,undefined,1)
      const full = drawnTiles(grid)
      expect([...batch.keys()]).toEqual([...full.keys()])
      for (const [key, canvas] of batch) expect(canvas).toBe(full.get(key))
    } finally { mock.mockRestore() }
  })

  it('[U13153] shares pixel-snapped edges across translucent tiles at fractional scroll and backing scale', () => {
    const grid = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => ({ type:'land', landLevel: 1 })))
    const mock = vi.spyOn(document, 'createElement').mockImplementation(makeBakeCanvas)
    try {
      prepareRelief(grid,true,undefined,undefined,2)
      const matrix = { a:1.31,d:1.52,e:0.25,f:0.4,b:0,c:0 }
      const ctx = { imageSmoothingEnabled: true, getTransform: () => matrix, drawImage: vi.fn() }
      drawRelief(ctx,grid,{ x:0.25,y:0.5 },1,1,3,3)
      expect(ctx.drawImage.mock.calls.length).toBe(4)
      const [a,b,c,d] = ctx.drawImage.mock.calls.map(([,x,y,w,h]) => ({
        left:x * matrix.a + matrix.e, right:(x + w) * matrix.a + matrix.e,
        top:y * matrix.d + matrix.f, bottom:(y + h) * matrix.d + matrix.f
      }))
      for (const tile of [a,b,c,d]) for (const edge of Object.values(tile)) expect(edge).toBeCloseTo(Math.round(edge),10)
      expect(a.right).toBeCloseTo(b.left,10)
      expect(c.right).toBeCloseTo(d.left,10)
      expect(a.bottom).toBeCloseTo(c.top,10)
      expect(b.bottom).toBeCloseTo(d.top,10)
      expect(ctx.imageSmoothingEnabled).toBe(true)
    } finally { mock.mockRestore() }
  })

})

it('[U13157] never samples hidden elevations or changes the base HUD for wholly hidden relief', () => {
  const grid = Array.from({ length: 11 }, () => Array.from({ length: 11 }, () => ({ landLevel: 0 })))
  const visible = grid.map(row => row.map(() => ({ visible: false })))
  const concealedRead = vi.fn(() => { throw new Error('hidden elevation read') })
  for (const row of grid) for (const tile of row) Object.defineProperty(tile, 'landLevel', { get: concealedRead, configurable: true })
  const colors = new Set()
  const ctx = { save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(),
    stroke() { colors.add(this.strokeStyle) } }
  const unit = { x: 128, y: 128 }
  expect(drawTierRing(ctx, grid, unit, 144, 144, 64, 300, 300, [])).toBe(false)
  expect(drawTierRing(ctx, grid, unit, 144, 144, 64, 300, 300, visible)).toBe(false)
  expect(colors.size).toBe(0)
  expect(concealedRead).not.toHaveBeenCalled()
  Object.defineProperty(grid[4][6], 'landLevel', { value: -1 })
  visible[4][6].visible = true
  expect(drawTierRing(ctx, grid, unit, 144, 144, 64, 300, 300, visible)).toBe(true)
  expect(colors.has('#ff933e')).toBe(true)
  expect(colors.has('#e8f4ff')).toBe(true)
  expect(concealedRead).not.toHaveBeenCalled()
})

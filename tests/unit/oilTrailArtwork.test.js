import { expect, it, vi } from 'vitest'
import { TILE_SIZE } from '../../src/config.js'
import { prepareOilSprites, renderOilTrails } from '../../src/rendering/oilTrailRenderer.js'

vi.mock('../../src/game/oilTrails.js', () => ({ getOilTrailAt: (state, x, y) => state.oilTrails.find(t => t.x === x && t.y === y) }))
vi.mock('../../src/game/tileDecals.js', () => ({ isDecalBlockedTile: () => false }))
vi.mock('../../src/game/decorationLayoutRegistry.js', () => ({ getRegisteredDecorationLayout: () => null }))

function trackContext() {
  return {
    canvas: { width: 100, height: 100 },
    save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(),
    beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
    ellipse: vi.fn(), fill: vi.fn()
  }
}
const stamps = ctx => ctx.drawImage.mock.calls.map(call => call.slice(1))
// One entry per drawn segment: [fromX, fromY, toX, toY] in screen space.
const segments = ctx => ctx.moveTo.mock.calls.map((from, i) => [...from, ...ctx.lineTo.mock.calls[i]])
const snapshot = ctx => ({ stamps: stamps(ctx), segments: segments(ctx), strokes: ctx.stroke.mock.calls.length })
const clear = ctx => { for (const fn of [ctx.drawImage, ctx.beginPath, ctx.moveTo, ctx.lineTo, ctx.stroke]) fn.mockClear() }

function withSprites(fn) {
  vi.stubGlobal('Path2D', class { lineTo() {} moveTo() {} ellipse() {} closePath() {} })
  try { prepareOilSprites() } finally { vi.unstubAllGlobals() }
  return fn()
}

const landGrid = () => Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => ({ type: 'land' })))

function renderPattern(cells, mutate) {
  const state = { simulationTime: 100, oilTrails: cells.map(([x, y]) => ({ x, y, litAt: null, expiresAt: 5000 })) }
  if (mutate) mutate(state)
  const ctx = trackContext()
  renderOilTrails(ctx, state, { x: 0, y: 0 }, landGrid())
  return { ctx, state }
}

it('[U09921] uses identical decorative ink for lit and unlit oil artwork', () => withSprites(() => {
  const grid = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ({ type: 'land', fire: true })))
  const state = { simulationTime: 100, oilTrails: [{ x: 1, y: 1, litAt: null, expiresAt: 1000 }, { x: 2, y: 1, litAt: null, expiresAt: 1000 }] }
  const ctx = trackContext()
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  const before = snapshot(ctx)
  // The connector is a stroke through both centres, not a stamped sprite.
  expect(before.segments).toEqual([[TILE_SIZE * 1.5, TILE_SIZE * 1.5, TILE_SIZE * 2.5, TILE_SIZE * 1.5]])
  expect(before.strokes).toBe(2) // dark ink plus sheen share one path
  clear(ctx)
  state.oilTrails.forEach(t => { t.litAt = 0 })
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  expect(snapshot(ctx)).toEqual(before)
}))

it('[U09929] draws horizontal, vertical and turn links as continuous centre-to-centre segments', () => withSprites(() => {
  // Horizontal run: one segment per edge, exactly between the mark centres.
  const horizontal = renderPattern([[1, 1], [2, 1], [3, 1]])
  expect(segments(horizontal.ctx)).toEqual([
    [TILE_SIZE * 1.5, TILE_SIZE * 1.5, TILE_SIZE * 2.5, TILE_SIZE * 1.5],
    [TILE_SIZE * 2.5, TILE_SIZE * 1.5, TILE_SIZE * 3.5, TILE_SIZE * 1.5]
  ])
  // Vertical run: the same single-track presentation on the y axis.
  const vertical = renderPattern([[1, 1], [1, 2]])
  expect(segments(vertical.ctx)).toEqual([[TILE_SIZE * 1.5, TILE_SIZE * 1.5, TILE_SIZE * 1.5, TILE_SIZE * 2.5]])
  // Turn: the two orthogonal edges stay and no diagonal shortcut is added.
  const turn = renderPattern([[1, 1], [2, 1], [2, 2]])
  expect(segments(turn.ctx)).toEqual([
    [TILE_SIZE * 1.5, TILE_SIZE * 1.5, TILE_SIZE * 2.5, TILE_SIZE * 1.5],
    [TILE_SIZE * 2.5, TILE_SIZE * 1.5, TILE_SIZE * 2.5, TILE_SIZE * 2.5]
  ])
  for (const { ctx } of [horizontal, vertical, turn]) {
    expect(ctx.beginPath).toHaveBeenCalledTimes(ctx.stroke.mock.calls.length / 2)
    expect(ctx.lineCap).toBe('round')
    expect(ctx.lineJoin).toBe('round')
  }
}))

it('[U09930] draws diagonal runs as one smooth track without stair steps', () => withSprites(() => {
  const diagonal = renderPattern([[1, 1], [2, 2], [3, 3]])
  expect(segments(diagonal.ctx)).toEqual([
    [TILE_SIZE * 1.5, TILE_SIZE * 1.5, TILE_SIZE * 2.5, TILE_SIZE * 2.5],
    [TILE_SIZE * 2.5, TILE_SIZE * 2.5, TILE_SIZE * 3.5, TILE_SIZE * 3.5]
  ])
  // Each connected mark strokes its single path once per ink pass; the last
  // mark has no neighbour and draws no track at all.
  expect(diagonal.ctx.stroke.mock.calls.length).toBe(4)
  expect(diagonal.ctx.strokeStyle).toBeTruthy()
  // Ignition must not recolour the base track: identical calls when lit.
  const before = snapshot(diagonal.ctx)
  clear(diagonal.ctx)
  diagonal.state.oilTrails.forEach(t => { t.litAt = 0 })
  renderOilTrails(diagonal.ctx, diagonal.state, { x: 0, y: 0 }, landGrid())
  expect(snapshot(diagonal.ctx)).toEqual(before)
}))

it('[U09931] omits tracks toward covered marks while keeping the visible ones', () => withSprites(() => {
  const grid = landGrid()
  grid[1][0].tags = ['trees']
  const ctx = trackContext()
  // The tree-covered mark draws nothing; the edge into it is omitted while
  // the remaining visible edge keeps its smooth single-track segment.
  renderOilTrails(ctx, { simulationTime: 100, oilTrails: [0, 1, 2].map(x => ({ x, y: 1, litAt: null, expiresAt: 500 })) }, { x: 0, y: 0 }, grid)
  expect(ctx.drawImage).toHaveBeenCalledTimes(2)
  expect(segments(ctx)).toEqual([[TILE_SIZE * 1.5, TILE_SIZE * 1.5, TILE_SIZE * 2.5, TILE_SIZE * 1.5]])
}))

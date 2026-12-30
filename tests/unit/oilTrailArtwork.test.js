import { expect, it, vi } from 'vitest'
import { TILE_SIZE } from '../../src/config.js'
import { prepareOilSprites, renderOilTrails } from '../../src/rendering/oilTrailRenderer.js'
import { beginMapMutationTransaction, commitMapMutationTransaction } from '../../src/rendering/prepared/mapMutationNotifier.js'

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

it('[U10085] samples new ordinary oil artwork positions at sub-tile vehicle centres', () => withSprites(() => {
  const grid = landGrid()
  const markA = { x: 1, y: 1, expiresAt: 5000 }, markB = { x: 2, y: 1, expiresAt: 5000 }
  const state = { simulationTime: 100, humanPlayer: 'player1', oilTrails: [markA] }
  const unit = { owner: 'player1', type: 'harvester', oilLeakActive: true, x: 22, y: 24 }
  const ctx = trackContext()
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid, [unit])
  state.oilTrails.push(markB)
  unit.x = 53; unit.y = 37
  clear(ctx)
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid, [unit])
  expect(segments(ctx)).toEqual([[38, 40, 69, 53]])
  // Render observation does not alter tile records, or follow the vehicle later.
  expect(markA).toEqual({ x: 1, y: 1, expiresAt: 5000 })
  expect(markB).toEqual({ x: 2, y: 1, expiresAt: 5000 })
  unit.x = 60; unit.y = 40
  clear(ctx)
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid, [unit])
  expect(segments(ctx)).toEqual([[38, 40, 69, 53]])
}))

it('[U10086] draws every oil stroke and pool before a spaced lit-only flame chain', () => withSprites(() => {
  const grid = landGrid(), ctx = trackContext(), order = []
  ctx.drawImage.mockImplementation((...args) => order.push(args.at(-1) === 10 ? 'pool' : 'flame'))
  ctx.stroke.mockImplementation(() => order.push('stroke'))
  ctx.fill.mockImplementation(() => order.push('flame'))
  const state = { simulationTime: 100, oilTrails: [{ x: 1, y: 1, litAt: 0, expiresAt: 5000 }, { x: 2, y: 1, litAt: 0, expiresAt: 5000 }, { x: 3, y: 1, litAt: null, expiresAt: 5000 }] }
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  expect(order.indexOf('flame')).toBeGreaterThan(order.lastIndexOf('pool'))
  expect(order.indexOf('flame')).toBeGreaterThan(order.lastIndexOf('stroke'))
  const xs = ctx.ellipse.mock.calls.map(call => call[0]).sort((a, b) => a - b)
  expect(xs.length).toBeGreaterThanOrEqual(5)
  expect(xs.length).toBeLessThan(12)
  expect(xs.at(-1)).toBeLessThan(TILE_SIZE * 3)
  expect(Math.min(...xs.slice(1).map((x, i) => x - xs[i]))).toBeGreaterThanOrEqual(5.5)
  expect(Math.max(...xs.slice(1).map((x, i) => x - xs[i]))).toBeLessThanOrEqual(9)
}))

it('[U10087] all child flame artwork from extinguished marks disappears immediately', () => withSprites(() => {
  const grid = landGrid(), ctx = trackContext()
  const a = { x: 1, y: 1, litAt: 0, expiresAt: 5000 }, b = { x: 2, y: 1, litAt: 0, expiresAt: 5000 }
  const state = { simulationTime: 100, oilTrails: [a, b] }
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  expect(ctx.ellipse.mock.calls.length).toBeGreaterThan(2)
  a.litAt = null
  ctx.ellipse.mockClear()
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  expect(ctx.ellipse.mock.calls.length).toBeGreaterThan(1)
  expect(ctx.ellipse.mock.calls.every(call => call[0] >= 64 && call[0] < 96)).toBe(true)
  b.expiresAt = 100
  ctx.ellipse.mockClear()
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  expect(ctx.ellipse).not.toHaveBeenCalled()
}))


it('[U10088] grid-fired oil keeps tile-owned child stamps and no duplicate centre', () => withSprites(() => {
  const grid = landGrid(), ctx = trackContext()
  grid[1][1].fire = true; grid[1][2].fire = true
  const first = { x: 1, y: 1, litAt: 0, expiresAt: 5000 }, second = { x: 2, y: 1, litAt: 0, expiresAt: 5000 }
  const state = { simulationTime: 100, oilTrails: [first, second] }
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  const positions = ctx.ellipse.mock.calls.map(call => call[0])
  expect(positions).toHaveLength(4)
  expect(positions.every(x => x > 48 && x < 80)).toBe(true)
  expect(Math.min(...positions.slice(1).map((x, i) => x - positions[i]))).toBeGreaterThanOrEqual(5.5)
  first.litAt = null
  grid[1][1].fire = false
  ctx.ellipse.mockClear()
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  expect(ctx.ellipse.mock.calls.map(call => call[0])).toEqual(positions.filter(x => x >= 64))
}))

it('[U13144] uses complete broad pools for three visible oil neighbours, not a grid of strokes', () => withSprites(() => {
  const grid = landGrid()
  const ctx = trackContext(), opacity = []
  ctx.drawImage.mockImplementation(() => opacity.push(ctx.globalAlpha))
  const state = { simulationTime: 100, oilTrails: [[1, 1], [2, 1], [1, 2], [2, 2]].map(([x, y]) => ({ x, y, litAt: null, expiresAt: 5000 })) }
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  expect(ctx.stroke).not.toHaveBeenCalled()
  expect(stamps(ctx)).toHaveLength(4)
  expect(stamps(ctx).every(call => call.slice(-2).every(size => size === 64))).toBe(true)
  expect(opacity).toEqual([0.7, 0.7, 0.7, 0.7])
  expect(stamps(ctx)[0].slice(-4)).toEqual([16, 16, 64, 64])
  // Removing one neighbour restores the existing thin turn; expired oil
  // is neither a visible spot nor a hidden geometric contributor.
  state.oilTrails[3].expiresAt = 100
  clear(ctx)
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  expect(ctx.stroke).toHaveBeenCalled()
  expect(stamps(ctx).every(call => call.slice(-2).every(size => size === 10))).toBe(true)
}))

it('[U13145] ignores hidden oil neighbours when classifying visible isolated artwork', () => withSprites(() => {
  const { ctx } = renderPattern([[1, 1], [2, 1], [1, 2], [2, 2]], state => {
    state.shadowOfWarEnabled = true
    state.visibilityMap = landGrid().map((row, y) => row.map((_, x) => ({ visible: x !== 2 || y !== 2 })))
  })
  expect(ctx.stroke).toHaveBeenCalled()
  expect(stamps(ctx).every(call => call.slice(-2).every(size => size === 10))).toBe(true)
}))


it('[U98438] resamples oil ink coordinates on map replacement without clearing valid records', () => withSprites(() => {
  const grid = landGrid()
  const mark = { x: 1, y: 1, expiresAt: 5000, litAt: null }
  const state = { simulationTime: 100, humanPlayer: 'player1', oilTrails: [mark] }
  const unit = { owner: 'player1', type: 'harvester', oilLeakActive: true, x: 22, y: 24 }
  const ctx = trackContext()
  const center = () => {
    const [,,,, x, y, w, h] = stamps(ctx)[0]
    return [x + w / 2, y + h / 2]
  }
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid, [unit])
  expect(center()).toEqual([38, 40])
  // Refreshes can reuse state identities; cached sub-tile centres must not
  // come from the old presentation. Authoritative tile records still exist.
  const transaction = beginMapMutationTransaction({ width: 6, height: 6 }, { replace: true })
  commitMapMutationTransaction(transaction)
  unit.x = 34; unit.y = 36
  clear(ctx)
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid, [unit])
  expect(center()).toEqual([50, 52])
  expect(state.oilTrails).toEqual([mark])
}))

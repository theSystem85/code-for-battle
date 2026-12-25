import { expect, it, vi } from 'vitest'
import { prepareOilSprites, renderOilTrails } from '../../src/rendering/oilTrailRenderer.js'

vi.mock('../../src/game/oilTrails.js', () => ({ getOilTrailAt: (state, x, y) => state.oilTrails.find(t => t.x === x && t.y === y) }))
vi.mock('../../src/game/tileDecals.js', () => ({ isDecalBlockedTile: () => false }))
vi.mock('../../src/game/decorationLayoutRegistry.js', () => ({ getRegisteredDecorationLayout: () => null }))

it('[U09921] uses identical decorative ink for lit and unlit oil artwork', () => {
  vi.stubGlobal('Path2D', class { lineTo() {} moveTo() {} ellipse() {} closePath() {} })
  try { prepareOilSprites() } finally { vi.unstubAllGlobals() }
  const ctx = { canvas: { width: 100, height: 100 }, save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), beginPath: vi.fn(), ellipse: vi.fn(), fill: vi.fn() }
  const grid = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ({ type: 'land', fire: true })))
  const state = { simulationTime: 100, oilTrails: [{ x: 1, y: 1, litAt: null, expiresAt: 1000 }, { x: 2, y: 1, litAt: null, expiresAt: 1000 }] }
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  const before = ctx.drawImage.mock.calls.map(x => x.slice(1))
  expect(before).toHaveLength(3)
  ctx.drawImage.mockClear()
  state.oilTrails.forEach(t => { t.litAt = 0 })
  renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
  expect(ctx.drawImage.mock.calls.map(x => x.slice(1))).toEqual(before)
})

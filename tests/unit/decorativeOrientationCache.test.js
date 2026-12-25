import { expect, it, vi } from 'vitest'
import { createDecorativeOrientationCache, decorativeOrientationIndex } from '../../src/rendering/decorativeOrientationCache.js'

function fixture() {
  const canvases = []
  const createCanvas = vi.fn(size => {
    const ctx = { save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), drawImage: vi.fn() }
    const canvas = { width: size, height: size, getContext: () => ctx, ctx }
    canvases.push(canvas)
    return canvas
  })
  return { canvases, createCanvas, source: { width: 40, height: 20 } }
}

it('[U10045] prebuilds exactly 16 complete-circle variants and draws cached canvases without rotation', () => {
  const { canvases, createCanvas, source } = fixture()
  const cache = createDecorativeOrientationCache(source, { createCanvas })
  expect(createCanvas).toHaveBeenCalledTimes(16)
  expect(cache.estimatedBytes).toBe(16 * 64 * 64 * 4)
  expect(canvases[0].ctx.rotate).toHaveBeenCalledWith(0)
  expect(canvases[15].ctx.rotate).toHaveBeenCalledWith(15 * Math.PI * 2 / 16)
  const ctx = { drawImage: vi.fn() }
  for (let i = 0; i < 10; i++) expect(cache.draw(ctx, Math.PI / 2, 100, 100, 20)).toBe(true)
  expect(ctx.drawImage).toHaveBeenLastCalledWith(canvases[4], 90, 90, 20, 20)
  expect(createCanvas).toHaveBeenCalledTimes(16)
})

it('[U10046] 32-angle mode wraps negative and full-turn inputs to the nearest variant', () => {
  const step = Math.PI * 2 / 32
  expect(decorativeOrientationIndex(-step, 32)).toBe(31)
  expect(decorativeOrientationIndex(2 * Math.PI + step, 32)).toBe(1)
  expect(decorativeOrientationIndex(step * 0.49, 32)).toBe(0)
  expect(decorativeOrientationIndex(step * 0.51, 32)).toBe(1)
  expect(decorativeOrientationIndex(NaN, 32)).toBeNull()
  expect(decorativeOrientationIndex(0, 7)).toBeNull()
  const { createCanvas, source } = fixture()
  const cache = createDecorativeOrientationCache(source, { createCanvas, angleCount: 32 })
  expect(cache.angleCount).toBe(32)
  expect(createCanvas).toHaveBeenCalledTimes(32)
})

it('[U10047] preserves source aspect ratio and fits the entire diagonal into each variant', () => {
  const { canvases, createCanvas, source } = fixture()
  createDecorativeOrientationCache(source, { createCanvas, pixelSize: 64 })
  const [, x, y, width, height] = canvases[2].ctx.drawImage.mock.calls[0]
  expect(width / height).toBeCloseTo(2)
  expect(Math.hypot(width, height)).toBeCloseTo(62)
  expect(x).toBe(-width / 2)
  expect(y).toBe(-height / 2)
  expect(source).toEqual({ width: 40, height: 20 })
})

it('[U10048] rejects unsupported dimensions and budgets before allocating', () => {
  const { createCanvas, source } = fixture()
  for (const options of [{ angleCount: 64 }, { pixelSize: 512 }, { byteLimit: 100 }, { pixelSize: 4 }]) {
    expect(() => createDecorativeOrientationCache(source, { ...options, createCanvas })).toThrow(RangeError)
  }
  expect(() => createDecorativeOrientationCache({ width: 0, height: 0 }, { createCanvas })).toThrow(TypeError)
  expect(createCanvas).not.toHaveBeenCalled()
})

it('[U10049] disposed and invalid draw requests produce no raster operations', () => {
  const { createCanvas, source } = fixture()
  const cache = createDecorativeOrientationCache(source, { createCanvas })
  const ctx = { drawImage: vi.fn() }
  expect(cache.draw(ctx, NaN, 10, 10)).toBe(false)
  expect(cache.draw(ctx, 0, Infinity, 10)).toBe(false)
  expect(cache.draw(ctx, 0, 10, 10, 0)).toBe(false)
  cache.dispose()
  cache.dispose()
  expect(cache.draw(ctx, 0, 10, 10)).toBe(false)
  expect(ctx.drawImage).not.toHaveBeenCalled()
})

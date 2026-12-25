import { expect, it, vi } from 'vitest'
import { drawDecorativeRipple } from '../../src/rendering/decorativeRipple.js'

function context() {
  return { save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), stroke: vi.fn(), globalAlpha: 0.8 }
}
const options = Object.freeze({ x: 30, y: 40, progress: 0.5, startRadius: 10, endRadius: 50 })

it('[U10000] draws one complete decorative ring and preserves context state', () => {
  const ctx = context()
  expect(drawDecorativeRipple(ctx, options)).toBe(true)
  expect(ctx.arc).toHaveBeenCalledWith(30, 40, 30, -Math.PI, Math.PI)
  expect(ctx.globalAlpha).toBeCloseTo(0.4)
  expect(ctx.save).toHaveBeenCalledOnce()
  expect(ctx.stroke).toHaveBeenCalledOnce()
  expect(ctx.restore).toHaveBeenCalledOnce()
})

it('[U10001] centers a directional arc on its display angle with the chosen stroke', () => {
  const ctx = context()
  drawDecorativeRipple(ctx, { ...options, direction: Math.PI / 2, span: Math.PI / 3, strokeWidth: 6, color: '#ffffff' })
  const arc = ctx.arc.mock.calls[0]
  expect(arc[3]).toBeCloseTo(Math.PI / 3)
  expect(arc[4]).toBeCloseTo(2 * Math.PI / 3)
  expect(ctx.lineWidth).toBe(6)
  expect(ctx.strokeStyle).toBe('#ffffff')
})

it('[U10002] skips inactive, invalid or zero-length samples without touching Canvas', () => {
  const ctx = context()
  for (const change of [{ enabled: false }, { progress: 0 }, { progress: 1 }, { span: 0 }, { startRadius: -1 }, { endRadius: Infinity }, { strokeWidth: 0 }, { opacity: 0 }, { x: NaN }]) {
    expect(drawDecorativeRipple(ctx, { ...options, ...change })).toBe(false)
  }
  expect(ctx.save).not.toHaveBeenCalled()
  expect(ctx.arc).not.toHaveBeenCalled()
})

it('[U10003] creates smooth increasing display radii and fades at the endpoints', () => {
  const samples = [0.01, 0.15, 0.5, 0.99].map(progress => {
    const ctx = context()
    drawDecorativeRipple(ctx, { ...options, progress })
    return { alpha: ctx.globalAlpha, radius: ctx.arc.mock.calls[0][2] }
  })
  expect(samples.map(s => s.radius)).toEqual([...samples.map(s => s.radius)].sort((a, b) => a - b))
  expect(samples[0].alpha).toBeLessThan(samples[1].alpha)
  expect(samples[1].alpha).toBeGreaterThan(samples[2].alpha)
  expect(samples[3].alpha).toBeLessThan(0.005)
})

it('[U10004] clamps span and opacity and restores Canvas even if drawing fails', () => {
  const ctx = context()
  ctx.stroke.mockImplementation(() => { throw new Error('test canvas error') })
  expect(() => drawDecorativeRipple(ctx, { ...options, span: 100, opacity: 4 })).toThrow('test canvas error')
  expect(ctx.arc).toHaveBeenCalledWith(30, 40, 30, -Math.PI, Math.PI)
  expect(ctx.globalAlpha).toBeCloseTo(0.4)
  expect(ctx.restore).toHaveBeenCalledOnce()
})

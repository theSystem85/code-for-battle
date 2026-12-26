import { expect, it, vi } from 'vitest'
import { contourGeometry, drawDisplayContour } from '../../src/rendering/displayContour.js'

const samples = [40, 70, 50, 25].map(radius => ({ radius, tone: 'neutral' }))

it('[U13154] preserves every illustration anchor and joins both tangents across the seam', () => {
  const shape = contourGeometry(samples)
  expect(shape).toHaveLength(4)
  shape.forEach((s, i) => {
    const next = shape[(i + 1) % shape.length]
    expect(Math.hypot(s.a.x, s.a.y)).toBeCloseTo(samples[i].radius)
    expect(s.b).toBe(next.a)
    expect(s.b.x - s.x2).toBeCloseTo(next.x1 - s.b.x)
    expect(s.b.y - s.y2).toBeCloseTo(next.y1 - s.b.y)
  })
})

it('[U13155] rejects absent or incomplete display data without filling gaps', () => {
  for (const bad of [null, undefined, {}, { radius: Infinity, tone: 'cool' }, { radius: 0, tone: 'warm' }]) {
    expect(contourGeometry([samples[0], bad, ...samples])).toEqual([])
  }
  expect(contourGeometry()).toEqual([])
})

it('[U13156] culls hidden arcs in logical coordinates including when the view is inside the outline', () => {
  const noop = () => {}
  const ctx = { canvas: { width: 200, height: 200 }, save: noop, restore: noop,
    translate: noop, setLineDash: noop, stroke: vi.fn() }
  const shape = contourGeometry(Array(16).fill({ radius: 90, tone: 'cool' }))
  drawDisplayContour(ctx, shape, 50, 50, 2)
  drawDisplayContour(ctx, shape, 195, 50, 2)
  expect(ctx.stroke).not.toHaveBeenCalled()
  drawDisplayContour(ctx, shape, 190, 50, 2)
  expect(ctx.stroke.mock.calls.length).toBeGreaterThan(0)
  expect(ctx.stroke.mock.calls.length).toBeLessThan(32)
})

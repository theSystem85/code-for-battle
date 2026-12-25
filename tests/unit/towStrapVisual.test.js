import { describe, expect, it, vi } from 'vitest'
import { drawTowStrap, getTowStrapGeometry } from '../../src/rendering/towStrapVisual.js'

describe('decorative tow strap', () => {
  it('[U10080] uses outer-edge anchors and a curved strap instead of a centre line', () => {
    const shape = getTowStrapGeometry(0, 0, 48, 0, 32)
    expect(shape).toEqual({ ax: 14, ay: 0, bx: 34, by: 0, cx: 24, cy: 6.4 })
    expect(getTowStrapGeometry(48, 0, 0, 0, 32)).toEqual({ ax: 34, ay: 0, bx: 14, by: 0, cx: 24, cy: 6.4 })
  })

  it('[U10081] translates and rotates geometry while preserving its gap', () => {
    const shape = getTowStrapGeometry(20, 10, 20, 58, 32)
    expect(shape).toEqual({ ax: 20, ay: 24, bx: 20, by: 44, cx: 13.6, cy: 34 })
  })

  it('[U10082] rejects coincident or invalid visual positions', () => {
    expect(getTowStrapGeometry(0, 0, 1, 0, 32)).toBeNull()
    expect(getTowStrapGeometry(0, NaN, 48, 0, 32)).toBeNull()
    expect(getTowStrapGeometry(0, 0, 48, 0, 0)).toBeNull()
  })

  it('[U10084] preserves a compact connection at existing 0.8 tile centre spacing', () => {
    const shape = getTowStrapGeometry(0, 0, 25.6, 0, 32)
    expect(shape.ax).toBeCloseTo(9.216)
    expect(shape.bx - shape.ax).toBeCloseTo(7.168)
    expect(shape.cy).toBeGreaterThan(0)
  })

  it('[U10083] draws shadow, webbing and two closed loops with balanced state', () => {
    const ctx = Object.fromEntries(['save', 'restore', 'beginPath', 'moveTo', 'quadraticCurveTo', 'stroke', 'arc'].map(name => [name, vi.fn()]))
    expect(drawTowStrap(ctx, 0, 0, 48, 0, 32)).toBe(true)
    expect(ctx.moveTo).toHaveBeenCalledWith(14, 0)
    expect(ctx.quadraticCurveTo).toHaveBeenCalledWith(24, 6.4, 34, 0)
    expect(ctx.stroke).toHaveBeenCalledTimes(4)
    expect(ctx.arc).toHaveBeenCalledTimes(2)
    expect(ctx.save).toHaveBeenCalledTimes(1)
    expect(ctx.restore).toHaveBeenCalledTimes(1)
  })
})

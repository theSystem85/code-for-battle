import { describe, expect, it, vi } from 'vitest'
import { renderCulledOrdinaryServiceCircles } from '../../src/rendering/ordinaryServiceCircleCulling.js'

const viewport = { width: 640, height: 400 }
const scroll = { x: 0, y: 0 }
const own = Object.freeze({ owner: 'player1', type: 'hospital', selected: true, health: 100, x: -6, y: 5, width: 3, height: 3 })
const context = () => ({ save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), stroke: vi.fn() })
function render(ctx, buildings, visible = [], owner = 'player1') {
  renderCulledOrdinaryServiceCircles(ctx, buildings, visible, scroll, owner, viewport.width, viewport.height)
}

describe('ordinary selected service circle retained after sprite frustum culling', () => {
  it('[U10068] paints a single visible portion for an offscreen own ordinary hospital without writing the building', () => {
    const ctx = context()
    render(ctx, [own])
    expect(ctx.stroke).toHaveBeenCalledTimes(1)
    expect(ctx.arc.mock.calls[0]).toEqual([-144, 208, Math.hypot(2, 2) * 2 * 32, 0, Math.PI * 2])
    expect(own).not.toHaveProperty('serviceRadius')
    expect(ctx.save).toHaveBeenCalledTimes(1)
    expect(ctx.restore).toHaveBeenCalledTimes(1)
  })

  it('[U10069] never double draws an included base or paints a sprite inside the existing frustum', () => {
    const ctx = context()
    render(ctx, [own], [own])
    render(ctx, [{ ...own, x: 1 }], [])
    expect(ctx.stroke).not.toHaveBeenCalled()
  })

  it('[U10070] culls the complete outside ring and ignores invalid or unavailable ordinary buildings', () => {
    const ctx = context()
    render(ctx, [
      { ...own, x: -20 }, { ...own, width: 0 }, { ...own, y: NaN },
      { ...own, selected: false }, { ...own, health: 0 },
      { ...own, constructionFinished: false }, { ...own, isBeingSold: true }
    ])
    expect(ctx.stroke).not.toHaveBeenCalled()
  })

  it('[U10071] ignores foreign owners without reading any of their display fields and ignores unrelated categories', () => {
    const ctx = context()
    const foreign = { owner: 'player2', get type() { throw new Error('must not inspect foreign display') } }
    render(ctx, [foreign, { ...own, type: 'unrelated' }])
    render(ctx, [{ ...own, owner: 'player' }], [], 'player2')
    expect(ctx.stroke).not.toHaveBeenCalled()
  })

  it('[U10072] accepts the ordinary local owner alias and keeps each matching ordinary category separate', () => {
    const ctx = context()
    render(ctx, [{ ...own, owner: 'player' }, { ...own, type: 'gasStation' }, { ...own, type: 'vehicleWorkshop' }])
    expect(ctx.stroke).toHaveBeenCalledTimes(3)
  })
})

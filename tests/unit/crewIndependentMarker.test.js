import { describe, expect, it, vi } from 'vitest'
import { drawCrewIndependentMarker } from '../../src/rendering/crewIndependentMarker.js'

function drawing() {
  const calls = []
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    fillRect: vi.fn((...args) => calls.push([ctx.fillStyle, ...args])),
    strokeRect: vi.fn((...args) => calls.push([ctx.strokeStyle, ...args]))
  }
  return { ctx, calls }
}

describe('crew-independent map marker', () => {
  const harvester = { type: 'harvester', health: 100, x: 64, y: 96, crewlessInstalled: true }
  const scroll = { x: 32, y: 32 }

  it('[U98423] shows the same permanent graphic for online and offline converted harvesters', () => {
    const active = drawing()
    const offline = drawing()
    drawCrewIndependentMarker(active.ctx, { ...harvester, crewlessActive: true }, scroll)
    drawCrewIndependentMarker(offline.ctx, { ...harvester, crewlessActive: false }, scroll)
    expect(active.calls).toEqual(offline.calls)
    expect(active.calls[0]).toEqual(['#13232f', 29, 59, 13, 13])
    expect(active.ctx.save).toHaveBeenCalledOnce()
    expect(active.ctx.restore).toHaveBeenCalledOnce()
  })

  it('[U98424] excludes unconverted and destroyed harvesters', () => {
    const { ctx } = drawing()
    drawCrewIndependentMarker(ctx, { ...harvester, crewlessInstalled: false }, scroll)
    drawCrewIndependentMarker(ctx, { ...harvester, health: 0 }, scroll)
    expect(ctx.fillRect).not.toHaveBeenCalled()
  })
})

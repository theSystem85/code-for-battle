import { describe, expect, it, vi } from 'vitest'
import { UnitRenderer } from '../../src/rendering/unitRenderer.js'

vi.mock('../../src/rendering.js', () => ({
  getMapRenderer: vi.fn(), getTextureManager: vi.fn(), getGameRenderer: vi.fn(),
  preloadTileTextures: vi.fn(), notifyTileMutation: vi.fn(), prepareSatelliteMinimap: vi.fn(), publishPreparedRuntimeMap: vi.fn()
}))

describe('crewless retrofit HUD', () => {
  it('[U07581] replaces the crew markers with the shared robot mark at the top center', () => {
    const renderer = Object.create(UnitRenderer.prototype)
    renderer.getSelectedHudBounds = () => ({ top: 17 })
    renderer.getAliveCrewRoles = vi.fn(() => ['driver','commander','gunner','loader'])
    const ctx = { save: vi.fn(), restore: vi.fn(), fillText: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), globalAlpha: 1 }
    renderer.renderCrewStatus(ctx, { selected: true, x: 34, y: 40, crewlessInstalled: true, crewlessActive: true }, { x: 5, y: 5 })
    expect(ctx.fillText).toHaveBeenCalledTimes(1)
    expect(ctx.fillText).toHaveBeenCalledWith('🤖', expect.any(Number), 17)
    expect(renderer.getAliveCrewRoles).not.toHaveBeenCalled()
  })

  it('[U07582] crosses out an unavailable machine and does not render icons on unselected units', () => {
    const renderer = Object.create(UnitRenderer.prototype)
    renderer.getSelectedHudBounds = () => ({ top: 17 })
    const ctx = { save: vi.fn(), restore: vi.fn(), fillText: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), globalAlpha: 1 }
    renderer.renderCrewStatus(ctx, { selected: false, crewlessInstalled: true }, { x: 0, y: 0 })
    expect(ctx.fillText).not.toHaveBeenCalled()
    renderer.renderCrewStatus(ctx, { selected: true, x: 10, y: 10, crewlessInstalled: true }, { x: 0, y: 0 })
    expect(ctx.globalAlpha).toBe(1)
    expect(ctx.stroke).toHaveBeenCalledOnce()
    expect(ctx.restore).toHaveBeenCalled()
  })
})

import { expect, it, vi } from 'vitest'
import { UnitRenderer } from '../../src/rendering/unitRenderer.js'
import { selectedUnits } from '../../src/inputHandler.js'
import { gameState } from '../../src/gameState.js'
import { TILE_SIZE } from '../../src/config.js'
import { renderHarvesterWithImage } from '../../src/rendering/harvesterImageRenderer.js'

vi.mock('../../src/main.js', () => ({}))
vi.mock('../../src/rendering.js', () => ({}))
vi.mock('../../src/inputHandler.js', () => ({ selectedUnits: [] }))
vi.mock('../../src/rendering/harvesterImageRenderer.js', () => ({
  isHarvesterImageLoaded: () => true,
  renderHarvesterWithImage: vi.fn(() => true)
}))

it('[U99043] keeps the slope lean and standard HUD without drawing a contour for a solo selection', () => {
  const unit = { type: 'harvester', selected: true, x: TILE_SIZE, y: TILE_SIZE }
  const renderer = {
    renderElevationBonus: vi.fn(),
    renderUtilityServiceRange: vi.fn(),
    renderSelection: vi.fn(),
    renderAlertMode: vi.fn()
  }
  const ctx = { stroke: vi.fn() }
  const { mapGrid, shadowOfWarEnabled } = gameState
  try {
    selectedUnits.push(unit)
    gameState.shadowOfWarEnabled = false
    gameState.mapGrid = Array.from({ length: 3 }, () => [{}, {}, { landLevel: 1 }])
    UnitRenderer.prototype.renderUnitBase.call(renderer, ctx, unit, { x: 0, y: 0 }, 320, 320, true)
    const center = 1.5 * TILE_SIZE
    expect(renderHarvesterWithImage).toHaveBeenCalledWith(ctx, unit, center, center, expect.any(Number))
    expect(renderHarvesterWithImage.mock.calls[0][4]).toBeLessThan(0)
    expect(renderer.renderUtilityServiceRange).toHaveBeenCalledWith(ctx, unit, center, center)
    expect(renderer.renderSelection).toHaveBeenCalledWith(ctx, unit, center, center)
    expect(ctx.stroke).not.toHaveBeenCalled()
  } finally {
    selectedUnits.pop()
    Object.assign(gameState, { mapGrid, shadowOfWarEnabled })
  }
})

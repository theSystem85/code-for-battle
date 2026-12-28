import { afterEach, describe, expect, it, vi } from 'vitest'
import { initializeZenMode, isZenModeEnabled, setZenMode, toggleZenMode } from '../../src/ui/zenMode.js'
import { getStoredItem, removeStoredItem } from '../../src/storage/indexedDbStorage.js'
import { UnitRenderer } from '../../src/rendering/unitRenderer.js'
import { BuildingRenderer } from '../../src/rendering/buildingRenderer.js'

vi.mock('../../src/rendering.js', () => ({
  getMapRenderer: vi.fn(), getTextureManager: vi.fn(), getGameRenderer: vi.fn(),
  preloadTileTextures: vi.fn(), notifyTileMutation: vi.fn(), prepareSatelliteMinimap: vi.fn(), publishPreparedRuntimeMap: vi.fn()
}))

afterEach(() => {
  setZenMode(false)
  removeStoredItem('rts_zen_mode')
})

describe('local Zen Mode', () => {
  it('[U99921] defaults off, synchronizes the sidebar, and persists the setting', () => {
    document.body.innerHTML = '<button id="zenModeBtn"></button>'
    initializeZenMode()
    expect(isZenModeEnabled()).toBe(false)
    document.getElementById('zenModeBtn').click()
    expect(getStoredItem('rts_zen_mode')).toBe('true')
    expect(document.getElementById('zenModeBtn').getAttribute('aria-pressed')).toBe('true')
    expect(document.body.classList.contains('zen-mode')).toBe(true)
    toggleZenMode()
    expect(isZenModeEnabled()).toBe(false)
    expect(getStoredItem('rts_zen_mode')).toBe('false')
  })

  it('[U99922] does not draw selected entity HUDs but retains physical connections', () => {
    const unitRenderer = Object.create(UnitRenderer.prototype)
    const buildingRenderer = Object.create(BuildingRenderer.prototype)
    const unit = { id: 'harvester1', selected: true, health: 50 }
    const building = { id: 'power1', selected: true, health: 50 }
    const context = {}
    unitRenderer.renderTowCable = vi.fn()
    unitRenderer.renderFuelHose = vi.fn()
    unitRenderer.renderAmmoHose = vi.fn()
    setZenMode(true)
    unitRenderer.renderSelection(context, unit, 0, 0)
    unitRenderer.renderUnitOverlay(context, unit, {}, 100, 100, true)
    buildingRenderer.renderBuildingOverlays(context, building, {})
    unitRenderer.renderOverlays(context, [unit], {}, null, [unit], true)
    expect(unitRenderer.renderTowCable).toHaveBeenCalledOnce()
    expect(unitRenderer.renderFuelHose).toHaveBeenCalledOnce()
    expect(unitRenderer.renderAmmoHose).toHaveBeenCalledOnce()
    expect(unit).toEqual({ id: 'harvester1', selected: true, health: 50 })
    expect(building).toEqual({ id: 'power1', selected: true, health: 50 })
  })
})

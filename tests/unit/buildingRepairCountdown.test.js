import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/gameState.js', () => ({
  gameState: {
    buildingsAwaitingRepair: [],
    simulationTime: 200
  }
}))

vi.mock('../../src/inputHandler.js', () => ({ selectedUnits: [] }))
vi.mock('../../src/buildingImageMap.js', () => ({ getBuildingImage: vi.fn() }))
vi.mock('../../src/rendering/turretImageRenderer.js', () => ({
  renderTurretWithImages: vi.fn(),
  turretImagesAvailable: vi.fn(() => false)
}))

beforeEach(() => {
  vi.resetModules()
})

describe('building repair countdown HUD', () => {
  it('[U07044] draws only an active production building progress bar in blue', async() => {
    globalThis.Image = class Image {}
    const { BuildingRenderer } = await import('../../src/rendering/buildingRenderer.js')
    const fillRect = vi.fn()
    const ctx = {
      fillRect,
      restore: vi.fn(),
      save: vi.fn(),
      set fillStyle(_value) {}
    }

    const renderer = new BuildingRenderer()
    renderer.renderFactoryProductionProgress(ctx, { productionProgress: 0.4 }, 20, 30, 100, 64)
    renderer.renderFactoryProductionProgress(ctx, {}, 20, 30, 100, 64)

    expect(fillRect).toHaveBeenCalledTimes(2)
    expect(fillRect).toHaveBeenNthCalledWith(2, 20, 14, 40, 3)
  })

  it('[U00549] never draws the timeout fill wider than the building', async() => {
    globalThis.Image = class Image {}
    const { gameState } = await import('../../src/gameState.js')
    const { BuildingRenderer } = await import('../../src/rendering/buildingRenderer.js')
    const building = { id: 'repairing-building' }
    gameState.buildingsAwaitingRepair = [{ building, remainingCooldown: 100 }]
    const fillRect = vi.fn()
    const ctx = {
      fillRect,
      restore: vi.fn(),
      save: vi.fn(),
      set fillStyle(_value) {}
    }

    new BuildingRenderer().renderPendingRepairCountdown(ctx, building, 20, 30, 96, 64)

    expect(fillRect).toHaveBeenNthCalledWith(1, 20, 17, 96, 3)
    expect(fillRect).toHaveBeenNthCalledWith(2, 20, 17, 96, 3)
  })

  it('[U00550] uses prepared Tesla source rectangles with proportional construction cropping', async() => {
    globalThis.Image = class Image {}
    const { BuildingRenderer } = await import('../../src/rendering/buildingRenderer.js')
    const image = { width: 384, height: 384 }
    const sprite = {
      image,
      sourceRect: { x: 10, y: 20, width: 384, height: 384 }
    }
    const renderer = new BuildingRenderer()
    renderer.setPreparedSpriteRegistry({ get: vi.fn(() => sprite) })
    const drawImage = vi.fn()
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      drawImage
    }

    renderer.drawTeslaCoilImage(
      ctx,
      renderer.getPreparedSprite('building:teslaCoil:base'),
      { teslaState: 'charging', teslaChargeStartTime: 0 },
      5,
      7,
      64,
      64
    )

    expect(drawImage).toHaveBeenCalledWith(
      image,
      10,
      71,
      384,
      333,
      5,
      15.5,
      64,
      55.5
    )
  })
})

it('[U13147] draws an offline civilian building at the same opacity as its online sprite', async() => {
  globalThis.Image = class Image {}
  const { BuildingRenderer } = await import('../../src/rendering/buildingRenderer.js')
  const renderer = new BuildingRenderer()
  const plant = { id: 'power-art', owner: 'player1', type: 'powerPlant', x: 2, y: 2, width: 2, height: 2, health: 100, maxHealth: 100, constructionFinished: true }
  renderer.setPreparedSpriteRegistry({ get: () => ({ image: { width: 64, height: 64 } }) })
  for (const method of ['renderTurret', 'renderServiceRadius', 'renderSelection', 'renderOwnerIndicator', 'renderRepairAnimation', 'renderPendingRepairCountdown', 'renderPowerDisconnectedBadge']) {
    renderer[method] = vi.fn()
  }
  const ctx = { globalAlpha: 1, save: vi.fn(), restore: vi.fn() }
  const opacity = []
  renderer.drawBuildingImageNatural = vi.fn(() => opacity.push(ctx.globalAlpha))
  renderer.renderBuildingBase(ctx, plant, [], { x: 0, y: 0 })
  plant.powerDisconnected = true
  renderer.renderBuildingBase(ctx, plant, [], { x: 0, y: 0 })
  expect(opacity).toEqual([1, 1])
  expect(renderer.renderPowerDisconnectedBadge).toHaveBeenLastCalledWith(ctx, plant, 64, 64, 64, 64, false)
})

it('[U13148] renders both approved Tactical Plate badges at map scale without overlap or alpha leakage', async() => {
  globalThis.Image = class Image {
    complete = true
    naturalWidth = 64
  }
  const { BuildingRenderer } = await import('../../src/rendering/buildingRenderer.js')
  const renderer = new BuildingRenderer()
  const plant = { type: 'powerPlant', powerDisconnected: true }
  let savedAlpha = 1
  const calls = []
  const ctx = {
    globalAlpha: 0.6,
    save() { savedAlpha = this.globalAlpha },
    restore() { this.globalAlpha = savedAlpha },
    drawImage(image, x, y, w, h) { calls.push({ image, x, y, w, h, opacity: this.globalAlpha }) }
  }
  renderer.renderRepairAnimation(ctx, plant, 10, 20, 96, 96, true)
  renderer.renderPowerDisconnectedBadge(ctx, plant, 10, 20, 96, 96, true)
  expect(calls.map(c => c.image.src)).toEqual(['/icons/building-status/repair.svg', '/icons/building-status/power-off.svg'])
  expect(calls.map(c => [c.x, c.y, c.w, c.h])).toEqual([[24, 52, 32, 32], [60, 52, 32, 32]])
  expect(calls[0].opacity).toBeGreaterThan(0.6 * 0.8)
  expect(calls[0].opacity).toBeLessThanOrEqual(0.6)
  expect(calls[1].opacity).toBe(0.6)
  expect(ctx.globalAlpha).toBe(0.6)

  calls.length = 0
  renderer.renderRepairAnimation(ctx, plant, 10, 20, 96, 96, false)
  plant.powerDisconnected = false
  renderer.renderPowerDisconnectedBadge(ctx, plant, 10, 20, 96, 96, false)
  expect(calls).toHaveLength(0)
  plant.powerDisconnected = true
  plant.isBeingSold = true
  renderer.renderPowerDisconnectedBadge(ctx, plant, 10, 20, 96, 96)
  expect(calls).toHaveLength(0)
  plant.isBeingSold = false
  renderer.powerBadgeImage.complete = false
  renderer.renderPowerDisconnectedBadge(ctx, plant, 10, 20, 96, 96)
  expect(calls).toHaveLength(0)
  renderer.powerBadgeImage.complete = true
  renderer.renderPowerDisconnectedBadge(ctx, plant, 10, 20, 96, 96)
  expect(calls[0]).toMatchObject({ x: 42, y: 52, w: 32, h: 32 })
  expect(calls[0].image).toBe(renderer.powerBadgeImage)
})


it('[U99891] shows the repair badge during an awaiting order and keeps paired icons separate', async() => {
  globalThis.Image = class Image { complete = true; naturalWidth = 64 }
  const { gameState } = await import('../../src/gameState.js')
  const { BuildingRenderer } = await import('../../src/rendering/buildingRenderer.js')
  const renderer = new BuildingRenderer()
  const building = { type: 'hospital', powerDisconnected: true }
  const ctx = { globalAlpha: 1, save: vi.fn(), restore: vi.fn(), drawImage: vi.fn() }
  gameState.buildingsUnderRepair = []
  gameState.buildingsAwaitingRepair = [{ building, remainingCooldown: 7 }]
  renderer.renderRepairAnimation(ctx, building, 10, 20, 96, 96)
  expect(ctx.drawImage).toHaveBeenCalledWith(renderer.repairBadgeImage, 24, 52, 32, 32)
  gameState.buildingsAwaitingRepair = []
  renderer.renderRepairAnimation(ctx, building, 10, 20, 96, 96)
  expect(ctx.drawImage).toHaveBeenCalledTimes(1)
})

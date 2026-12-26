import { describe, it, expect, vi } from 'vitest'
import { PreparedSpriteRegistry } from '../../src/rendering/prepared/preparedSpriteRegistry.js'
import { prepareFactoryExitSprites, renderFactoryExitEffects } from '../../src/rendering/factoryExitRenderer.js'
import { projectBuildingSourcePoint, buildingPerspective } from '../../src/rendering/buildingPerspective.js'

function context() {
  return { scale: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })), fill: vi.fn(), transform: vi.fn(),
    drawImage: vi.fn(), fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(), rect: vi.fn(), clip: vi.fn(),
    arc: vi.fn(), ellipse: vi.fn(), globalAlpha: 1 }
}

describe('prepared factory garage rendering', () => {
  it.each([1, 3])('[U01553] prepares only the bounded glow once at DPR %s and reuses them for draws', density => {
    const registry = new PreparedSpriteRegistry({ assetGeneration: 1, density, byteBudget: 1024 * 1024 })
    const source = { width: 96 * density, height: 96 * density }
    registry.register(`test@${density}:building:vehicleFactory:base`, { image: source }, { decodedBytes: 0 })
    const contexts = []
    const create = vi.spyOn(document, 'createElement').mockImplementation(() => {
      const ctx = context()
      contexts.push(ctx)
      return { width: 0, height: 0, getContext: () => ctx }
    })
    try {
      prepareFactoryExitSprites(registry, 'test')
      expect(registry.decodedBytes).toBe((16 * density) ** 2 * 4)
      expect(registry.get('factoryExit:interior')).toBeFalsy()
      expect(registry.get('factoryExit:shadow')).toBeFalsy()
      const ctx = context()
      const scroll = { x: 0, y: 0 }
      const unit = { x: 160, y: 160, factoryExit: { factoryX: 5, factoryY: 5, elapsed: 600, duration: 1200, phase: 'moving' } }
      for (let i = 0; i < 10; i++) {
        renderFactoryExitEffects(ctx, unit, scroll, registry)
      }
      expect(create).toHaveBeenCalledTimes(1)
      expect(ctx.clip).not.toHaveBeenCalled()
      expect(ctx.drawImage).toHaveBeenCalledTimes(10)
      const mask = registry.get('factoryExit:glow')
      registry.dispose()
      expect(mask.width).toBe(0)
    } finally { create.mockRestore() }
  })
})

describe('clipOutsideFactoryBody', () => {
  it('[U01554] clips exiting units with an even-odd mask around the factory body and ignores others', async() => {
    const { clipOutsideFactoryBody } = await import('../../src/rendering/factoryExitRenderer.js')
    const calls = []
    const ctx = new Proxy({}, { get: (_t, key) => (...args) => calls.push([key, ...args]) })
    expect(clipOutsideFactoryBody(ctx, { x: 0, y: 0 }, { x: 0, y: 0 })).toBe(false)
    const unit = { x: 100, y: 120, factoryExit: { factoryX: 3, factoryY: 3 } }
    expect(clipOutsideFactoryBody(ctx, unit, { x: 0, y: 0 })).toBe(true)
    expect(calls.at(-1)).toEqual(['clip', 'evenodd'])
    expect(calls.some(([key]) => key === 'rect')).toBe(true)
  })
})


it('[U14993] prepares hangar shading at the calibrated size and draws it on the preserved source landmark', () => {
  const density = 3
  const registry = new PreparedSpriteRegistry({ assetGeneration: 1, density, byteBudget: 1024 * 1024 })
  registry.register('test@3:building:planeFactory:base', { image: { width: 96 * density, height: 96 * density } }, { decodedBytes: 0 })
  const create = vi.spyOn(document, 'createElement').mockImplementation(() => ({ width: 0, height: 0, getContext: () => context() }))
  try {
    prepareFactoryExitSprites(registry, 'test')
    const factor = 192 / (buildingPerspective.planeFactory.right - buildingPerspective.planeFactory.left)
    const width = 24 * factor
    const height = 28 * factor
    const shade = registry.get('factoryExit:hangarShadow')
    expect(shade.width).toBe(Math.ceil(width * density))
    expect(shade.height).toBe(Math.ceil(height * density))
    const state = { factoryX: 5, factoryY: 5, planeFactory: true, elapsed: 200, duration: 1200, phase: 'moving' }
    const unit = { x: 150, y: 170, factoryExit: state }
    const before = { ...state }
    const ctx = context()
    renderFactoryExitEffects(ctx, unit, { x: 4, y: 8 }, registry)
    const p = projectBuildingSourcePoint('planeFactory', 96, 96, 32, 82)
    const [image, px, py, w, h] = ctx.drawImage.mock.calls[0]
    expect(image).toBe(shade)
    expect(px).toBeCloseTo(160 - 4 + p.x)
    expect(py).toBeCloseTo(160 - 8 + p.y)
    expect(w).toBeCloseTo(width)
    expect(h).toBeCloseTo(height)
    expect(state).toEqual(before)
  } finally { create.mockRestore(); registry.dispose() }
})

import { describe, it, expect } from 'vitest'
import { FIRE_SHEET_PATH } from '../../src/rendering/fireSprites.js'
import { parseSpriteSheetMetadataFromFilename } from '../../src/rendering/spriteSheetAnimation.js'
import { getFireSeverity } from '../../src/game/fireSeverity.js'
import sharp from 'sharp'
import { resolve } from 'node:path'

describe('Fire atlas and severity', () => {
  it('[U07183] uses the atlas contract and an irregular, transparent flame base', async() => {
    expect(parseSpriteSheetMetadataFromFilename(FIRE_SHEET_PATH)).toMatchObject({ tileWidth: 64, tileHeight: 128, columns: 8, rows: 4, frameCount: 32 })
    const { data, info } = await sharp(resolve('public', FIRE_SHEET_PATH.slice(1))).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    expect(info).toMatchObject({ width: 512, height: 512, channels: 4 })
    for (let frame = 0; frame < 16; frame++) {
      const row = Math.floor(frame / 8) * 128
      const col = (frame % 8) * 64
      const rootHeights = []
      for (let x = 14; x < 50; x++) {
        let bottom = -1
        for (let y = 70; y < 121; y++) {
          const offset = ((row + y) * 512 + col + x) * 4
          if (data[offset + 3] > 100 && data[offset + 1] > 140) bottom = y
        }
        if (bottom >= 0) rootHeights.push(bottom)
      }
      expect(rootHeights.length).toBeGreaterThan(20)
      expect(Math.max(...rootHeights) - Math.min(...rootHeights)).toBeGreaterThan(7)
      for (let x = 0; x < 64; x++) {
        expect(data[((row + 127) * 512 + col + x) * 4 + 3]).toBe(0)
      }
    }
  })
  it('[U07184] bounds severity and grows only with simulation age', () => {
    expect([-10, 0, 20, 40, 60, 80, 10000].map(age => getFireSeverity({ age }))).toEqual([1, 1, 2, 3, 4, 5, 5])
  })
})

it('[U07185] renders shared edges only for visible neighbours and restores canvas state', async() => {
  const { vi } = await import('vitest')
  const ctx = {
    canvas: { width: 256, height: 256 }, save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), transform: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(),
    getTransform: vi.fn(() => ({ a: 2, b: 0, c: 0, d: 2, e: 5, f: 7 })), setTransform: vi.fn()
  }
  const spriteModule = await import('../../src/rendering/fireSprites.js')
  vi.spyOn(spriteModule, 'getFireSprites').mockReturnValue({ width: 512, height: 512 })
  const { renderFires } = await import('../../src/rendering/fireRenderer.js')
  const { setFireDetail } = await import('../../src/config.js')
  setFireDetail('high')
  const fire = { x: 2, y: 2, age: 80, suppression: 0 }
  const neighbour = { x: 3, y: 2, age: 80, suppression: 0 }
  const grid = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => ({})))
  grid[2][2].fire = fire
  grid[2][3].fire = neighbour
  const visibilityMap = []
  visibilityMap[2] = []
  visibilityMap[2][2] = { visible: true }
  const state = { fires: [fire, neighbour], shadowOfWarEnabled: true, visibilityMap }
  renderFires(ctx, state, grid, [], { x: 0, y: 0 })
  expect(ctx.drawImage).toHaveBeenCalledTimes(2)
  visibilityMap[2][3] = { visible: true }
  ctx.drawImage.mockClear()
  renderFires(ctx, state, grid, [], { x: 0, y: 0 })
  expect(ctx.drawImage).toHaveBeenCalledTimes(6)
  expect(ctx.translate).not.toHaveBeenCalled()
  expect(ctx.transform).not.toHaveBeenCalled()
  expect(ctx.setTransform).toHaveBeenCalledTimes(6)
  expect(ctx.save).toHaveBeenCalledTimes(2)
  expect(ctx.save.mock.calls.length).toBe(ctx.restore.mock.calls.length)
  const primarySamples = ctx.drawImage.mock.calls.filter((_call, index) => index % 2 === 0)
  expect(new Set(primarySamples.map(call => `${call[1]}:${call[2]}`)).size).toBeGreaterThan(1)
  expect(primarySamples[0].slice(1, 3)).not.toEqual(primarySamples[1].slice(1, 3))
  // Legacy/nonstandard contexts use the previous save/transform path.
  const legacy = { ...ctx, getTransform: undefined, setTransform: undefined }
  ctx.drawImage.mockClear()
  renderFires(legacy, state, grid, [], { x: 0, y: 0 })
  expect(ctx.drawImage).toHaveBeenCalledTimes(6)
  expect(ctx.transform).toHaveBeenCalledTimes(3)
  expect(ctx.save.mock.calls.length).toBe(ctx.restore.mock.calls.length)
  vi.restoreAllMocks()
})

it('[U09272] skips only complete offscreen high-fire stamps and retains upward smoke at the lower viewport edge', async() => {
  const { vi } = await import('vitest')
  const ctx = {
    canvas: { width: 256, height: 256 }, save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), transform: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(),
    getTransform: vi.fn(() => ({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 })), setTransform: vi.fn()
  }
  const spriteModule = await import('../../src/rendering/fireSprites.js')
  vi.spyOn(spriteModule, 'getFireSprites').mockReturnValue({ width: 512, height: 512 })
  const { renderFires } = await import('../../src/rendering/fireRenderer.js')
  const { setFireDetail } = await import('../../src/config.js')
  setFireDetail('high')
  const fires = [2, 4, 8].map(y => ({ x: 2, y, age: 80, suppression: 0 }))
  const grid = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({})))
  for (const fire of fires) grid[fire.y][fire.x].fire = fire
  const state = { simulationTime: 2000, fires }
  renderFires(ctx, state, grid, [], { x: 0, y: 150 })
  // y=-60.4 is fully above the screen, y=3.6 is visible and y=131.6 still
  // has an upward plume entering the bottom of the 128 CSS pixel viewport.
  expect(ctx.drawImage).toHaveBeenCalledTimes(4)
  const positions = ctx.setTransform.mock.calls.slice(0, -1).map(args => args[5])
  expect(positions[0]).toBeCloseTo(7.2)
  expect(positions[1]).toBeCloseTo(263.2)
  // Unsupported transform modes retain the conservative previous path.
  ctx.drawImage.mockClear()
  ctx.getTransform.mockReturnValue({ a: 2, b: 0.1, c: 0, d: 2, e: 0, f: 0 })
  renderFires(ctx, state, grid, [], { x: 0, y: 150 })
  expect(ctx.drawImage).toHaveBeenCalledTimes(6)
  vi.restoreAllMocks()
})


it('[U09822] paints live visible carpet tiles with the ordinary fire atlas and a bounded decorative flash', async() => {
  const { vi } = await import('vitest')
  const ctx = {
    canvas: { width: 512, height: 512 }, save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), rotate: vi.fn(), transform: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(),
    ellipse: vi.fn(), beginPath: vi.fn(), fill: vi.fn(), moveTo: vi.fn(), quadraticCurveTo: vi.fn(),
    getTransform: vi.fn(() => ({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 })), setTransform: vi.fn()
  }
  const spriteModule = await import('../../src/rendering/fireSprites.js')
  vi.spyOn(spriteModule, 'getFireSprites').mockReturnValue({ width: 512, height: 512 })
  const { renderFires } = await import('../../src/rendering/fireRenderer.js')
  const { setFireDetail, TILE_SIZE } = await import('../../src/config.js')
  const { FLARE_CARPET_COOLDOWN } = await import('../../src/game/oilTrails.js')
  setFireDetail('high')
  const grid = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({})))
  const visible = { x: 2, y: 2, kind: 'carpet', litAt: 100, expiresAt: 20100 }
  const hidden = { ...visible, x: 3 }
  const expired = { ...visible, x: 4, expiresAt: 300 }
  const oil = { ...visible, x: 5, kind: undefined }
  const visibilityMap = []
  visibilityMap[2] = []
  visibilityMap[2][2] = visibilityMap[2][4] = visibilityMap[2][5] = { visible: true }
  const state = { simulationTime: 400, oilTrails: [visible, hidden, oil, expired], shadowOfWarEnabled: true, visibilityMap }
  const decor = { type: 'flareTank', tileX: 2, tileY: 2, flareJet: { cells: [{ x: 3, y: 2 }], next: 0 }, health: 100, direction: 0, x: 2 * TILE_SIZE, y: 2 * TILE_SIZE, flareCarpetReadyAt: 100 + FLARE_CARPET_COOLDOWN }
  renderFires(ctx, state, grid, [decor], { x: 0, y: 0 })
  expect(ctx.drawImage).toHaveBeenCalledTimes(4) // Oil belongs to the ground pass.
  expect(ctx.rotate).toHaveBeenCalledTimes(2)
  expect(ctx.save.mock.calls.length).toBe(ctx.restore.mock.calls.length)
  const after = JSON.stringify(state)
  ctx.drawImage.mockClear()
  renderFires(ctx, state, grid, [decor], { x: 0, y: 0 })
  expect(JSON.stringify(state)).toBe(after)
  ctx.drawImage.mockClear()
  state.simulationTime = 900
  renderFires(ctx, state, grid, [decor], { x: 0, y: 0 })
  expect(ctx.drawImage).toHaveBeenCalledTimes(2)
  ctx.drawImage.mockClear()
  state.simulationTime = 20100
  renderFires(ctx, state, grid, [decor], { x: 0, y: 0 })
  expect(ctx.drawImage).not.toHaveBeenCalled()
  vi.restoreAllMocks()
})

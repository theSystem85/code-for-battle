import { describe, expect, it, vi } from 'vitest'
import {
  FOG_OVERLAY_ALPHA,
  ShadowOfWarOverlayRenderer,
  boxBlurAlphaChannel,
  buildShadowOfWarOverlayPixels
} from '../../src/rendering/shadowOfWarOverlay.js'
import { installVisibilityMapRevisionWatchers } from '../../src/rendering/visibilityMapRevision.js'

function createRendererWithUpload() {
  const renderer = new ShadowOfWarOverlayRenderer()
  renderer.overlayCtx.createImageData = (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) })
  renderer.overlayCtx.putImageData = vi.fn()
  return renderer
}

function createVisibilityMap(width, height, fill) {
  const map = []
  for (let y = 0; y < height; y++) {
    const row = []
    for (let x = 0; x < width; x++) {
      row.push({ discovered: false, visible: false, ...fill(x, y) })
    }
    map.push(row)
  }
  return map
}

function sampleAlpha(pixels, width, x, y) {
  const index = (y * width + x) * 4 + 3
  return pixels[index]
}

function sampleColor(pixels, width, x, y) {
  const index = (y * width + x) * 4
  return [pixels[index], pixels[index + 1], pixels[index + 2], pixels[index + 3]]
}

describe('shadowOfWarOverlay.js', () => {
  it('[U13500] smooths fog opacity from clear interior to fully shrouded exterior', () => {
    const map = createVisibilityMap(24, 24, (x, y) => {
      const dx = x - 12
      const dy = y - 12
      const inside = dx * dx + dy * dy <= 16
      return { discovered: true, visible: inside }
    })
    const baked = buildShadowOfWarOverlayPixels(map)
    const { width, pixels, superSample } = baked
    const center = sampleAlpha(pixels, width, 12 * superSample, 12 * superSample)
    expect(center).toBeLessThan(8)

    const samples = []
    for (let radius = 4; radius <= 10; radius++) {
      const px = 12 * superSample + radius * superSample
      samples.push(sampleAlpha(pixels, width, px, 12 * superSample))
    }
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]).toBeGreaterThanOrEqual(samples[i - 1] - 4)
    }
    expect(samples[samples.length - 1]).toBeGreaterThan(120)
  })

  it('[U13501] keeps explored-but-hidden fog uniform without per-tile seams', () => {
    const map = createVisibilityMap(20, 20, (x, y) => ({
      discovered: true,
      visible: x < 6 && y < 6
    }))
    const baked = buildShadowOfWarOverlayPixels(map)
    const { width, pixels, superSample } = baked
    const alphas = []
    for (let tileY = 8; tileY < 16; tileY++) {
      for (let tileX = 8; tileX < 16; tileX++) {
        alphas.push(sampleAlpha(pixels, width, tileX * superSample + 1, tileY * superSample + 1))
      }
    }
    const avg = alphas.reduce((sum, value) => sum + value, 0) / alphas.length
    const variance = alphas.reduce((sum, value) => sum + (value - avg) ** 2, 0) / alphas.length
    expect(avg).toBeGreaterThan(Math.round(FOG_OVERLAY_ALPHA * 255) - 16)
    expect(avg).toBeLessThan(Math.round(FOG_OVERLAY_ALPHA * 255) + 16)
    expect(variance).toBeLessThan(25)
  })

  it('[U13502] rebuilds the cached overlay only when visibility hashes change', () => {
    const map = createVisibilityMap(8, 8, () => ({ discovered: true, visible: false }))
    installVisibilityMapRevisionWatchers(map)
    const renderer = createRendererWithUpload()
    expect(renderer.ensureOverlayBake(map)).toBe(true)
    expect(renderer.bakeCount).toBe(1)
    expect(renderer.ensureOverlayBake(map)).toBe(true)
    expect(renderer.bakeCount).toBe(1)
    map[4][4].visible = true
    expect(renderer.ensureOverlayBake(map)).toBe(true)
    expect(renderer.bakeCount).toBe(2)
  })

  it('[U13503] preserves opaque shroud color outside discovered territory', () => {
    const map = createVisibilityMap(12, 12, (x, y) => ({
      discovered: x > 5,
      visible: x > 9 && y > 3 && y < 9
    }))
    const baked = buildShadowOfWarOverlayPixels(map)
    const { width, pixels } = baked
    const color = sampleColor(pixels, width, 2 * baked.superSample, 6 * baked.superSample)
    expect(color[0]).toBe(17)
    expect(color[3]).toBe(255)
  })

  it('[U13504] box blur leaves a flat field unchanged', () => {
    const source = Uint8Array.from({ length: 16 }, () => 200)
    const blurred = boxBlurAlphaChannel(source, 4, 4, 2)
    expect(Array.from(blurred)).toEqual(Array.from(source))
  })
})

it('[U13505] seals every uncharted supersample including diagonal boundaries', () => {
  const map = createVisibilityMap(18, 12, (x, y) => ({ discovered: x + y < 16, visible: x + y < 10 }))
  const { pixels, width, superSample } = buildShadowOfWarOverlayPixels(map)
  const values = new Set()
  for (let y = 0; y < 12 * superSample; y++) {
    for (let x = 0; x < 18 * superSample; x++) {
      const color = sampleColor(pixels, width, x, y)
      if (!map[Math.floor(y / superSample)][Math.floor(x / superSample)].discovered) expect(color).toEqual([17, 17, 17, 255])
      else values.add(color[3])
    }
  }
  expect(values.has(0)).toBe(true)
  expect(values.has(255)).toBe(true)
  expect(values.size).toBeGreaterThan(15)
})

it('[U13506] invalidates cache for replacement cells in the visible window', () => {
  const map = createVisibilityMap(8, 8, () => ({ discovered: true, visible: true }))
  const renderer = createRendererWithUpload()
  const window = { startTileX: 2, startTileY: 2, endTileX: 6, endTileY: 6 }
  expect(renderer.ensureOverlayBake(map, window)).toBe(true)
  map[3][3] = { discovered: false, visible: false }
  expect(renderer.ensureOverlayBake(map, window)).toBe(true)
  expect(renderer.bakeCount).toBe(2)
  expect(renderer.cachedTileStates[3 * 8 + 3]).toBe(0)
})


it('[U13507] fails closed when the cached alpha upload fails', () => {
  const map = createVisibilityMap(2, 2, () => ({ discovered: false, visible: false }))
  const renderer = createRendererWithUpload()
  renderer.overlayCtx.putImageData.mockImplementation(() => { throw new Error('test upload failure') })
  expect(renderer.ensureOverlayBake(map)).toBe(false)
  const ctx = { save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn(), getTransform: () => ({ a: 1.5, d: 1.5, b: 0, c: 0, e: 0, f: 0 }) }
  renderer.drawViewport(ctx, { x: 0.3, y: 0.4 }, 0, 0, 2, 2, map)
  expect(ctx.drawImage).not.toHaveBeenCalled()
  expect(ctx.fillRect).toHaveBeenCalledTimes(2)
  expect(ctx.fillStyle).toBe('#111111')
})

it('[U15273] locks observed, explored-hidden and uncharted overlay opacity plateaus', () => {
  const map = createVisibilityMap(24, 24, (x, y) => {
    const distance = Math.hypot(x - 12, y - 12)
    return { discovered: distance < 10, visible: distance < 5 }
  })
  const baked = buildShadowOfWarOverlayPixels(map)
  const { width, pixels, superSample } = baked
  const sample = (tileX, tileY) => sampleAlpha(pixels, width, tileX * superSample + (superSample >> 1), tileY * superSample + (superSample >> 1))
  expect(sample(12, 12)).toBeLessThan(8)
  expect(sample(12, 19)).toBeGreaterThan(Math.round(FOG_OVERLAY_ALPHA * 255) - 8)
  expect(sample(12, 19)).toBeLessThan(Math.round(FOG_OVERLAY_ALPHA * 255) + 8)
  expect(sample(0, 0)).toBe(255)
  expect(sample(12, 19) - sample(12, 12)).toBeGreaterThan(110)
})

it('[U15274] matches a full overlay rebuild after incremental vision movement', () => {
  const map = createVisibilityMap(32, 32, (x, y) => {
    const distance = Math.hypot(x - 16, y - 16)
    return { discovered: distance < 12, visible: distance < 7 }
  })
  const renderer = createRendererWithUpload()
  expect(renderer.ensureOverlayBake(map)).toBe(true)
  for (let step = 1; step <= 8; step++) {
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const distance = Math.hypot(x - 16 - step * 0.5, y - 16)
        map[y][x].discovered = distance < 12 || map[y][x].discovered
        map[y][x].visible = distance < 7
      }
    }
    expect(renderer.ensureOverlayBake(map)).toBe(true)
  }
  const full = buildShadowOfWarOverlayPixels(map)
  expect(Array.from(renderer.workspace.pixels)).toEqual(Array.from(full.pixels))
  expect(renderer.lastBakeTiles).toBeLessThan(32 * 32)
})

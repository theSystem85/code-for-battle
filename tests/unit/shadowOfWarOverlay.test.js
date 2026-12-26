import { describe, expect, it } from 'vitest'
import {
  FOG_OVERLAY_ALPHA,
  FOG_OVERLAY_SUPERSAMPLE,
  ShadowOfWarOverlayRenderer,
  boxBlurAlphaChannel,
  buildShadowOfWarOverlayPixels
} from '../../src/rendering/shadowOfWarOverlay.js'
import { installVisibilityMapRevisionWatchers } from '../../src/rendering/visibilityMapRevision.js'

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
  it('[U11400] smooths fog opacity from clear interior to fully shrouded exterior', () => {
    const map = createVisibilityMap(24, 24, (x, y) => {
      const dx = x - 12
      const dy = y - 12
      const inside = dx * dx + dy * dy <= 16
      return { discovered: true, visible: inside }
    })
    const baked = buildShadowOfWarOverlayPixels(map, { superSample: 4, featherRadiusPx: 6 })
    const { width, pixels } = baked
    const center = sampleAlpha(pixels, width, 12 * FOG_OVERLAY_SUPERSAMPLE, 12 * FOG_OVERLAY_SUPERSAMPLE)
    expect(center).toBeLessThan(8)

    const samples = []
    for (let radius = 4; radius <= 10; radius++) {
      const px = 12 * FOG_OVERLAY_SUPERSAMPLE + radius * FOG_OVERLAY_SUPERSAMPLE
      samples.push(sampleAlpha(pixels, width, px, 12 * FOG_OVERLAY_SUPERSAMPLE))
    }
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]).toBeGreaterThanOrEqual(samples[i - 1] - 4)
    }
    expect(samples[samples.length - 1]).toBeGreaterThan(120)
  })

  it('[U11401] keeps explored-but-hidden fog uniform without per-tile seams', () => {
    const map = createVisibilityMap(20, 20, (x, y) => ({
      discovered: true,
      visible: x < 6 && y < 6
    }))
    const baked = buildShadowOfWarOverlayPixels(map, { superSample: 4, featherRadiusPx: 6 })
    const { width, pixels } = baked
    const alphas = []
    for (let tileY = 8; tileY < 16; tileY++) {
      for (let tileX = 8; tileX < 16; tileX++) {
        alphas.push(sampleAlpha(pixels, width, tileX * FOG_OVERLAY_SUPERSAMPLE + 2, tileY * FOG_OVERLAY_SUPERSAMPLE + 2))
      }
    }
    const avg = alphas.reduce((sum, value) => sum + value, 0) / alphas.length
    const variance = alphas.reduce((sum, value) => sum + (value - avg) ** 2, 0) / alphas.length
    expect(avg).toBeGreaterThan(Math.round(FOG_OVERLAY_ALPHA * 255) - 20)
    expect(variance).toBeLessThan(25)
  })

  it('[U11402] rebuilds the cached overlay only when visibility hashes change', () => {
    const map = createVisibilityMap(8, 8, () => ({ discovered: true, visible: false }))
    installVisibilityMapRevisionWatchers(map)
    const renderer = new ShadowOfWarOverlayRenderer()
    expect(renderer.ensureOverlayBake(map)).toBe(true)
    expect(renderer.bakeCount).toBe(1)
    expect(renderer.ensureOverlayBake(map)).toBe(true)
    expect(renderer.bakeCount).toBe(1)
    map[4][4].visible = true
    expect(renderer.ensureOverlayBake(map)).toBe(true)
    expect(renderer.bakeCount).toBe(2)
  })

  it('[U11403] preserves shroud color outside discovered territory', () => {
    const map = createVisibilityMap(12, 12, (x, y) => ({
      discovered: x > 5,
      visible: x > 9 && y > 3 && y < 9
    }))
    const baked = buildShadowOfWarOverlayPixels(map)
    const { width, pixels } = baked
    const color = sampleColor(pixels, width, 2 * FOG_OVERLAY_SUPERSAMPLE, 6 * FOG_OVERLAY_SUPERSAMPLE)
    expect(color[0]).toBe(17)
    expect(color[3]).toBeGreaterThan(200)
  })

  it('[U11404] box blur leaves a flat field unchanged', () => {
    const source = Uint8Array.from({ length: 16 }, () => 200)
    const blurred = boxBlurAlphaChannel(source, 4, 4, 2)
    expect(Array.from(blurred)).toEqual(Array.from(source))
  })
})

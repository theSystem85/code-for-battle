import { TILE_SIZE } from '../config.js'
import { installVisibilityMapRevisionWatchers } from './visibilityMapRevision.js'

export const UNDISCOVERED_COLOR_RGB = Object.freeze([17, 17, 17])
export const FOG_OVERLAY_RGB = Object.freeze([30, 30, 30])
export const FOG_OVERLAY_ALPHA = 0.6
/** Feather radius in overlay pixels (maps to the legacy 6px screen gradient). */
export const FOG_FEATHER_RADIUS_PX = 6
/** Supersamples per map tile edge when baking the cached overlay. */
export const FOG_OVERLAY_SUPERSAMPLE = 4

function clampByte(value) {
  return value < 0 ? 0 : value > 255 ? 255 : value
}

function createScratch(width, height) {
  return new Uint8Array(width * height)
}

/**
 * Separable box blur on an 8-bit alpha field (clamped edges).
 */
export function boxBlurAlphaChannel(source, width, height, radius) {
  const safeRadius = Math.max(0, Math.floor(radius))
  if (!safeRadius) return Uint8Array.from(source)
  const temp = createScratch(width, height)
  const result = createScratch(width, height)
  const windowSize = safeRadius * 2 + 1

  for (let y = 0; y < height; y++) {
    let sum = 0
    for (let dx = -safeRadius; dx <= safeRadius; dx++) {
      const x = Math.min(width - 1, Math.max(0, dx))
      sum += source[y * width + x]
    }
    for (let x = 0; x < width; x++) {
      temp[y * width + x] = Math.round(sum / windowSize)
      const removeX = Math.max(0, x - safeRadius)
      const addX = Math.min(width - 1, x + safeRadius + 1)
      sum += source[y * width + addX] - source[y * width + removeX]
    }
  }

  for (let x = 0; x < width; x++) {
    let sum = 0
    for (let dy = -safeRadius; dy <= safeRadius; dy++) {
      const y = Math.min(height - 1, Math.max(0, dy))
      sum += temp[y * width + x]
    }
    for (let y = 0; y < height; y++) {
      result[y * width + x] = Math.round(sum / windowSize)
      const removeY = Math.max(0, y - safeRadius)
      const addY = Math.min(height - 1, y + safeRadius + 1)
      sum += temp[addY * width + x] - temp[removeY * width + x]
    }
  }

  return result
}

function fillTileField(visibilityMap, mapWidth, mapHeight, superSample, picker) {
  const width = mapWidth * superSample
  const height = mapHeight * superSample
  const field = createScratch(width, height)
  for (let py = 0; py < height; py++) {
    const tileY = Math.min(mapHeight - 1, Math.floor(py / superSample))
    const row = visibilityMap[tileY]
    for (let px = 0; px < width; px++) {
      const tileX = Math.min(mapWidth - 1, Math.floor(px / superSample))
      const cell = row?.[tileX]
      field[py * width + px] = picker(cell) ? 255 : 0
    }
  }
  return { field, width, height }
}

/**
 * Builds per-pixel overlay RGBA for the fog/shroud composite (pure rendering math).
 */
export function buildShadowOfWarOverlayPixels(visibilityMap, options = {}) {
  if (!visibilityMap?.length || !visibilityMap[0]?.length) {
    return { width: 0, height: 0, pixels: new Uint8ClampedArray(0) }
  }
  const superSample = options.superSample ?? FOG_OVERLAY_SUPERSAMPLE
  const featherRadius = options.featherRadiusPx ?? FOG_FEATHER_RADIUS_PX
  const fogAlpha = options.fogAlpha ?? FOG_OVERLAY_ALPHA
  const mapHeight = visibilityMap.length
  const mapWidth = visibilityMap[0].length

  const visibleField = fillTileField(
    visibilityMap,
    mapWidth,
    mapHeight,
    superSample,
    cell => Boolean(cell?.visible)
  )
  const discoveredField = fillTileField(
    visibilityMap,
    mapWidth,
    mapHeight,
    superSample,
    cell => Boolean(cell?.discovered)
  )

  const softenedVisible = boxBlurAlphaChannel(
    visibleField.field,
    visibleField.width,
    visibleField.height,
    featherRadius
  )
  const softenedDiscovered = boxBlurAlphaChannel(
    discoveredField.field,
    discoveredField.width,
    discoveredField.height,
    featherRadius
  )

  const pixelCount = visibleField.width * visibleField.height
  const pixels = new Uint8ClampedArray(pixelCount * 4)
  for (let i = 0; i < pixelCount; i++) {
    const discoveredStrength = softenedDiscovered[i] / 255
    const hiddenStrength = 1 - softenedVisible[i] / 255
    const shroudStrength = 1 - discoveredStrength
    const fogStrength = discoveredStrength * hiddenStrength

    let r = 0
    let g = 0
    let b = 0
    let a = 0
    if (shroudStrength > 0.0001) {
      r = UNDISCOVERED_COLOR_RGB[0]
      g = UNDISCOVERED_COLOR_RGB[1]
      b = UNDISCOVERED_COLOR_RGB[2]
      a = shroudStrength
    }
    if (fogStrength > 0.0001) {
      const fogA = fogStrength * fogAlpha
      const inv = 1 - fogA
      r = Math.round(FOG_OVERLAY_RGB[0] * fogA + r * inv)
      g = Math.round(FOG_OVERLAY_RGB[1] * fogA + g * inv)
      b = Math.round(FOG_OVERLAY_RGB[2] * fogA + b * inv)
      a = fogA + a * inv
    }

    const offset = i * 4
    pixels[offset] = clampByte(r)
    pixels[offset + 1] = clampByte(g)
    pixels[offset + 2] = clampByte(b)
    pixels[offset + 3] = clampByte(Math.round(a * 255))
  }

  return {
    width: visibleField.width,
    height: visibleField.height,
    pixels,
    mapWidth,
    mapHeight,
    superSample
  }
}

export class ShadowOfWarOverlayRenderer {
  constructor() {
    this.overlayCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null
    this.overlayCtx = this.overlayCanvas?.getContext('2d', { alpha: true }) ?? null
    this.cachedVisibilityMap = null
    this.cachedHashA = 0
    this.cachedHashB = 0
    this.cachedMapWidth = 0
    this.cachedMapHeight = 0
    this.cachedSuperSample = FOG_OVERLAY_SUPERSAMPLE
    this.bakeCount = 0
  }

  invalidate() {
    this.cachedVisibilityMap = null
  }

  ensureOverlayBake(visibilityMap) {
    if (!this.overlayCanvas || !this.overlayCtx || !visibilityMap?.length) return false
    const mapHeight = visibilityMap.length
    const mapWidth = visibilityMap[0]?.length || 0
    if (!mapWidth || !mapHeight) return false

    const state = installVisibilityMapRevisionWatchers(visibilityMap)
    const visibilityChanged =
      visibilityMap !== this.cachedVisibilityMap ||
      mapWidth !== this.cachedMapWidth ||
      mapHeight !== this.cachedMapHeight ||
      state?.hashA !== this.cachedHashA ||
      state?.hashB !== this.cachedHashB
    if (!visibilityChanged) return true

    const baked = buildShadowOfWarOverlayPixels(visibilityMap, {
      superSample: this.cachedSuperSample,
      featherRadiusPx: FOG_FEATHER_RADIUS_PX
    })
    if (!baked.width || !baked.height) return false

    if (this.overlayCanvas.width !== baked.width || this.overlayCanvas.height !== baked.height) {
      this.overlayCanvas.width = baked.width
      this.overlayCanvas.height = baked.height
    }
    try {
      const ImageDataCtor = globalThis.ImageData
      if (typeof ImageDataCtor !== 'undefined') {
        this.overlayCtx.putImageData(new ImageDataCtor(baked.pixels, baked.width, baked.height), 0, 0)
      } else {
        const imageData = this.overlayCtx.createImageData(baked.width, baked.height)
        if (imageData.data.length === baked.pixels.length) {
          imageData.data.set(baked.pixels)
          this.overlayCtx.putImageData(imageData, 0, 0)
        }
      }
    } catch {
      // Headless canvas mocks may not support full-size uploads; cache metadata still invalidates correctly.
    }

    this.cachedVisibilityMap = visibilityMap
    this.cachedHashA = state?.hashA ?? 0
    this.cachedHashB = state?.hashB ?? 0
    this.cachedMapWidth = mapWidth
    this.cachedMapHeight = mapHeight
    this.bakeCount++
    return true
  }

  drawViewport(ctx, scrollOffset, startTileX, startTileY, endTileX, endTileY, visibilityMap) {
    if (!this.ensureOverlayBake(visibilityMap)) return
    const superSample = this.cachedSuperSample
    const sourceX = Math.max(0, startTileX * superSample)
    const sourceY = Math.max(0, startTileY * superSample)
    const sourceW = (endTileX - startTileX) * superSample
    const sourceH = (endTileY - startTileY) * superSample
    const destX = startTileX * TILE_SIZE - scrollOffset.x
    const destY = startTileY * TILE_SIZE - scrollOffset.y
    const destW = (endTileX - startTileX) * TILE_SIZE + 1
    const destH = (endTileY - startTileY) * TILE_SIZE + 1

    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(
      this.overlayCanvas,
      sourceX,
      sourceY,
      sourceW,
      sourceH,
      destX,
      destY,
      destW,
      destH
    )
    ctx.restore()
  }
}

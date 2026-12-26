import { TILE_SIZE } from '../config.js'
import { installVisibilityMapRevisionWatchers } from './visibilityMapRevision.js'

export const UNDISCOVERED_COLOR_RGB = Object.freeze([17, 17, 17])
export const FOG_OVERLAY_RGB = Object.freeze([30, 30, 30])
export const FOG_OVERLAY_ALPHA = 0.6
/** Feather radius in cached samples; four samples per tile make a broad visual fade. */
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
    cell => Boolean(cell?.discovered && cell?.visible)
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
  // A second smaller separable pass rounds the soft contour instead of
  // reproducing the rectangular first kernel at diagonal tile transitions.
  const softenedDiscovered = boxBlurAlphaChannel(
    boxBlurAlphaChannel(discoveredField.field, discoveredField.width, discoveredField.height, featherRadius),
    discoveredField.width, discoveredField.height, Math.floor(featherRadius / 2)
  )

  const pixelCount = visibleField.width * visibleField.height
  const pixels = new Uint8ClampedArray(pixelCount * 4)
  const width = visibleField.width
  const height = visibleField.height
  const discovered = discoveredField.field
  // Never feather into uncharted terrain. An additional one-sample opaque
  // ring on the known side prevents canvas bilinear filtering from leaking
  // underlying pixels even when the camera or device pixel ratio is fractional.
  const touchesUnknown = (x, y) => {
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= height) continue
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx
        if (xx >= 0 && xx < width && !discovered[yy * width + xx]) return true
      }
    }
    return false
  }
  for (let i = 0; i < pixelCount; i++) {
    const offset = i * 4
    if (!discovered[i] || (softenedDiscovered[i] !== 255 && touchesUnknown(i % width, Math.floor(i / width)))) {
      pixels[offset] = UNDISCOVERED_COLOR_RGB[0]
      pixels[offset + 1] = UNDISCOVERED_COLOR_RGB[1]
      pixels[offset + 2] = UNDISCOVERED_COLOR_RGB[2]
      pixels[offset + 3] = 255
      continue
    }
    // The soft boundary is displaced entirely onto previously discovered land.
    // Keep an opaque plateau beyond the strict guard; ease away from it
    // with zero slope so the tile-shaped guard itself is not a visible step.
    const known = Math.min(1, Math.max(0, (softenedDiscovered[i] / 255 - 0.6) / 0.4))
    const shroud = 1 - known * known * (3 - 2 * known)
    const hiddenLinear = 1 - softenedVisible[i] / 255
    const hidden = hiddenLinear * hiddenLinear * (3 - 2 * hiddenLinear)
    const fog = (1 - shroud) * hidden * fogAlpha
    const alpha = shroud + fog
    if (alpha <= 0) continue
    for (let channel = 0; channel < 3; channel++) {
      pixels[offset + channel] = clampByte(Math.round((UNDISCOVERED_COLOR_RGB[channel] * shroud + FOG_OVERLAY_RGB[channel] * fog) / alpha))
    }
    pixels[offset + 3] = clampByte(Math.round(alpha * 255))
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
    this.cachedTileStates = null
    this.bakeCount = 0
  }

  invalidate() {
    this.cachedVisibilityMap = null
  }

  // Existing visibility mutations normally change the shared revision hash.
  // Check visible and halo cell values too: an array-cell replacement cannot
  // be observed by property setters on the old object.
  visibleWindowChanged(visibilityMap, window, mapWidth, mapHeight) {
    if (!this.cachedTileStates) return true
    const halo = Math.ceil((FOG_FEATHER_RADIUS_PX + Math.floor(FOG_FEATHER_RADIUS_PX / 2)) / this.cachedSuperSample) + 1
    const minX = window ? Math.max(0, window.startTileX - halo) : 0
    const minY = window ? Math.max(0, window.startTileY - halo) : 0
    const maxX = window ? Math.min(mapWidth, window.endTileX + halo) : mapWidth
    const maxY = window ? Math.min(mapHeight, window.endTileY + halo) : mapHeight
    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        const cell = visibilityMap[y]?.[x]
        if (this.cachedTileStates[y * mapWidth + x] !== (cell?.discovered ? (cell.visible ? 2 : 1) : 0)) return true
      }
    }
    return false
  }

  ensureOverlayBake(visibilityMap, window = null) {
    if (!this.overlayCanvas || !this.overlayCtx || !visibilityMap?.length) return false
    const mapHeight = visibilityMap.length
    const mapWidth = visibilityMap[0]?.length || 0
    if (!mapWidth || !mapHeight) return false

    const state = installVisibilityMapRevisionWatchers(visibilityMap)
    const visibilityChanged =
      visibilityMap !== this.cachedVisibilityMap ||
      mapWidth !== this.cachedMapWidth ||
      mapHeight !== this.cachedMapHeight ||
      (!window && (state?.hashA !== this.cachedHashA || state?.hashB !== this.cachedHashB)) ||
      this.visibleWindowChanged(visibilityMap, window, mapWidth, mapHeight)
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
      const imageData = this.overlayCtx.createImageData(baked.width, baked.height)
      if (imageData.data.length !== baked.pixels.length) return false
      imageData.data.set(baked.pixels)
      this.overlayCtx.putImageData(imageData, 0, 0)
    } catch {
      // Failure cannot be treated as a successful transparent cache.
      this.invalidate()
      return false
    }

    this.cachedTileStates = new Uint8Array(mapWidth * mapHeight)
    for (let y = 0; y < mapHeight; y++) {
      for (let x = 0; x < mapWidth; x++) {
        const cell = visibilityMap[y]?.[x]
        this.cachedTileStates[y * mapWidth + x] = cell?.discovered ? (cell.visible ? 2 : 1) : 0
      }
    }
    this.cachedVisibilityMap = visibilityMap
    this.cachedHashA = state?.hashA ?? 0
    this.cachedHashB = state?.hashB ?? 0
    this.cachedMapWidth = mapWidth
    this.cachedMapHeight = mapHeight
    this.bakeCount++
    return true
  }

  // Seal the authoritative unknown pixels even if cache creation/upload fails.
  // Contiguous runs avoid per-tile seams; round outward in device pixels so
  // partially covered pixel edges never disclose uncharted terrain.
  paintAuthoritativeRuns(ctx, scrollOffset, startTileX, startTileY, endTileX, endTileY, visibilityMap, fallback) {
    const matrix = ctx.getTransform?.()
    const a = matrix?.a > 0 && !matrix.b && !matrix.c ? matrix.a : 1
    const d = matrix?.d > 0 && !matrix.b && !matrix.c ? matrix.d : 1
    const e = matrix?.e || 0
    const f = matrix?.f || 0
    const floorX = x => (Math.floor(x * a + e) - e) / a
    const ceilX = x => (Math.ceil(x * a + e) - e) / a
    const floorY = y => (Math.floor(y * d + f) - f) / d
    const ceilY = y => (Math.ceil(y * d + f) - f) / d
    const roundX = x => (Math.round(x * a + e) - e) / a
    const roundY = y => (Math.round(y * d + f) - f) / d
    ctx.save()
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    // Fallback paints explored dimming first, then the fully opaque unknown.
    for (const kind of fallback ? [1, 0] : [0]) {
      ctx.fillStyle = kind === 0 ? '#111111' : 'rgba(30, 30, 30, 0.6)'
      for (let y = startTileY; y < endTileY; y++) {
        let start = -1
        const top = (kind === 0 ? floorY : roundY)(y * TILE_SIZE - scrollOffset.y)
        const bottom = (kind === 0 ? ceilY : roundY)((y + 1) * TILE_SIZE - scrollOffset.y)
        for (let x = startTileX; x <= endTileX; x++) {
          const cell = visibilityMap[y]?.[x]
          const state = cell?.discovered ? (cell.visible ? 2 : 1) : 0
          if (x < endTileX && state === kind) { if (start < 0) start = x; continue }
          if (start < 0) continue
          const left = (kind === 0 ? floorX : roundX)(start * TILE_SIZE - scrollOffset.x)
          const right = (kind === 0 ? ceilX : roundX)(x * TILE_SIZE - scrollOffset.x)
          ctx.fillRect(left, top, right - left, bottom - top)
          start = -1
        }
      }
    }
    ctx.restore()
  }

  drawViewport(ctx, scrollOffset, startTileX, startTileY, endTileX, endTileY, visibilityMap) {
    const window = { startTileX, startTileY, endTileX, endTileY }
    const prepared = this.ensureOverlayBake(visibilityMap, window)
    if (prepared) {
      const superSample = this.cachedSuperSample
      // Include a small source margin to preserve interpolation under scrolling;
      // keep exact world-to-cache scale, never stretch a cropped image by +1px.
      const left = Math.max(0, startTileX - 1)
      const top = Math.max(0, startTileY - 1)
      const right = Math.min(this.cachedMapWidth, endTileX + 1)
      const bottom = Math.min(this.cachedMapHeight, endTileY + 1)
      ctx.save()
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(
        this.overlayCanvas,
        left * superSample, top * superSample,
        (right - left) * superSample, (bottom - top) * superSample,
        left * TILE_SIZE - scrollOffset.x, top * TILE_SIZE - scrollOffset.y,
        (right - left) * TILE_SIZE, (bottom - top) * TILE_SIZE
      )
      ctx.restore()
    }
    this.paintAuthoritativeRuns(ctx, scrollOffset, startTileX, startTileY, endTileX, endTileY, visibilityMap, !prepared)
  }
}

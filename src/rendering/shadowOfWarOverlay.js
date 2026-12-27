import { TILE_SIZE } from '../config.js'
import { consumeVisibilityDirtyTiles, installVisibilityMapRevisionWatchers } from './visibilityMapRevision.js'

export const UNDISCOVERED_COLOR_RGB = Object.freeze([17, 17, 17])
export const FOG_OVERLAY_RGB = Object.freeze([30, 30, 30])
// FEAT-d4bf66c8f9ec430ab73cf03c367cc5a4: observed 0%, explored-hidden 50%, uncharted 100%.
export const FOG_OVERLAY_ALPHA = 0.5
/** Feather radius in cached samples; two samples per tile keep a broad visual fade. */
export const FOG_FEATHER_RADIUS_PX = 3
/** Supersamples per map tile edge when baking the cached overlay. */
export const FOG_OVERLAY_SUPERSAMPLE = 2

const DISCOVERED_SECOND_BLUR = Math.floor(FOG_FEATHER_RADIUS_PX / 2)
const UNKNOWN_GUARD_PX = 1
const BAKE_HALO_TILES = Math.ceil(
  (FOG_FEATHER_RADIUS_PX + DISCOVERED_SECOND_BLUR + UNKNOWN_GUARD_PX) / FOG_OVERLAY_SUPERSAMPLE
)
const FILL_HALO_TILES = BAKE_HALO_TILES + Math.ceil(FOG_FEATHER_RADIUS_PX / FOG_OVERLAY_SUPERSAMPLE) + 1
const FULL_BAKE_CHANGED_RATIO = 0.28

const SMOOTHSTEP_255 = (() => {
  const table = new Uint8Array(256)
  for (let i = 0; i < 256; i++) {
    const t = i / 255
    table[i] = Math.round(t * t * (3 - 2 * t) * 255)
  }
  return table
})()

function tileState(cell) {
  return cell?.discovered ? (cell.visible ? 2 : 1) : 0
}

const LOCK_PLATEAU_255 = (() => {
  const table = new Uint8Array(256)
  for (let i = 0; i < 256; i++) {
    table[i] = i <= 40 ? 0 : i >= 215 ? 255 : (((i - 40) * 255) / 175) | 0
  }
  return table
})()

function createScratch(width, height) {
  return new Uint8Array(width * height)
}

/**
 * Separable box blur on an 8-bit alpha field (clamped edges).
 */
export function boxBlurAlphaChannel(source, width, height, radius, dest = null, temp = null) {
  const safeRadius = Math.max(0, Math.floor(radius))
  if (!safeRadius) {
    if (dest && dest !== source) {
      dest.set(source)
      return dest
    }
    return dest || Uint8Array.from(source)
  }
  const scratch = temp && temp.length >= width * height ? temp : createScratch(width, height)
  const result = dest && dest.length >= width * height ? dest : createScratch(width, height)
  blurHorizontal(source, scratch, width, height, safeRadius, 0, 0, width, height)
  blurVertical(scratch, result, width, height, safeRadius, 0, 0, width, height)
  return result
}

function blurHorizontal(source, dest, width, height, radius, x0, y0, x1, y1) {
  const windowSize = radius * 2 + 1
  const startY = Math.max(0, y0)
  const endY = Math.min(height, y1)
  const startX = Math.max(0, x0)
  const endX = Math.min(width, x1)
  for (let y = startY; y < endY; y++) {
    const row = y * width
    let sum = 0
    for (let dx = -radius; dx <= radius; dx++) {
      const x = Math.min(width - 1, Math.max(0, startX + dx))
      sum += source[row + x]
    }
    for (let x = startX; x < endX; x++) {
      dest[row + x] = ((sum + (windowSize >> 1)) / windowSize) | 0
      const removeX = Math.max(0, x - radius)
      const addX = Math.min(width - 1, x + radius + 1)
      sum += source[row + addX] - source[row + removeX]
    }
  }
}

function blurVertical(source, dest, width, height, radius, x0, y0, x1, y1) {
  const windowSize = radius * 2 + 1
  const startY = Math.max(0, y0)
  const endY = Math.min(height, y1)
  const startX = Math.max(0, x0)
  const endX = Math.min(width, x1)
  for (let x = startX; x < endX; x++) {
    let sum = 0
    for (let dy = -radius; dy <= radius; dy++) {
      const y = Math.min(height - 1, Math.max(0, startY + dy))
      sum += source[y * width + x]
    }
    for (let y = startY; y < endY; y++) {
      dest[y * width + x] = ((sum + (windowSize >> 1)) / windowSize) | 0
      const removeY = Math.max(0, y - radius)
      const addY = Math.min(height - 1, y + radius + 1)
      sum += source[addY * width + x] - source[removeY * width + x]
    }
  }
}

function sortTileList(list) {
  list.sort((a, b) => a - b)
  return list
}

function blurHorizontalMasked(source, dest, width, height, radius, superSample, tiles, mapWidth) {
  const windowSize = radius * 2 + 1
  let i = 0
  while (i < tiles.length) {
    const index = tiles[i]
    const tileY = (index / mapWidth) | 0
    const runStart = index - tileY * mapWidth
    let runEnd = runStart + 1
    i++
    while (i < tiles.length && tiles[i] === tileY * mapWidth + runEnd) {
      runEnd++
      i++
    }
    const startX = runStart * superSample
    const endX = Math.min(width, runEnd * superSample)
    const startY = tileY * superSample
    const endY = Math.min(height, startY + superSample)
    for (let y = startY; y < endY; y++) {
      const row = y * width
      let sum = 0
      for (let dx = -radius; dx <= radius; dx++) {
        const x = Math.min(width - 1, Math.max(0, startX + dx))
        sum += source[row + x]
      }
      for (let x = startX; x < endX; x++) {
        dest[row + x] = ((sum + (windowSize >> 1)) / windowSize) | 0
        const removeX = Math.max(0, x - radius)
        const addX = Math.min(width - 1, x + radius + 1)
        sum += source[row + addX] - source[row + removeX]
      }
    }
  }
}

function blurVerticalMasked(source, dest, width, height, radius, superSample, tiles, mapWidth) {
  const windowSize = radius * 2 + 1
  // Column runs need tiles grouped by x; the caller keeps a column-sorted view.
  let i = 0
  while (i < tiles.length) {
    const index = tiles[i]
    const tileY = (index / mapWidth) | 0
    const tileX = index - tileY * mapWidth
    let runEnd = tileY + 1
    i++
    while (i < tiles.length) {
      const next = tiles[i]
      const nextY = (next / mapWidth) | 0
      const nextX = next - nextY * mapWidth
      if (nextX !== tileX || nextY !== runEnd) break
      runEnd++
      i++
    }
    const startY = tileY * superSample
    const endY = Math.min(height, runEnd * superSample)
    const startX = tileX * superSample
    const endX = Math.min(width, startX + superSample)
    for (let x = startX; x < endX; x++) {
      let sum = 0
      for (let dy = -radius; dy <= radius; dy++) {
        const y = Math.min(height - 1, Math.max(0, startY + dy))
        sum += source[y * width + x]
      }
      for (let y = startY; y < endY; y++) {
        dest[y * width + x] = ((sum + (windowSize >> 1)) / windowSize) | 0
        const removeY = Math.max(0, y - radius)
        const addY = Math.min(height - 1, y + radius + 1)
        sum += source[addY * width + x] - source[removeY * width + x]
      }
    }
  }
}

function fillTileFieldRect(visibilityMap, field, mapWidth, mapHeight, superSample, picker, tileX0, tileY0, tileX1, tileY1) {
  const width = mapWidth * superSample
  const startTileX = Math.max(0, tileX0)
  const startTileY = Math.max(0, tileY0)
  const endTileX = Math.min(mapWidth, tileX1)
  const endTileY = Math.min(mapHeight, tileY1)
  for (let tileY = startTileY; tileY < endTileY; tileY++) {
    const row = visibilityMap[tileY]
    const valueBase = tileY * superSample
    for (let tileX = startTileX; tileX < endTileX; tileX++) {
      const value = picker(row?.[tileX]) ? 255 : 0
      const startX = tileX * superSample
      for (let oy = 0; oy < superSample; oy++) {
        const offset = (valueBase + oy) * width + startX
        field.fill(value, offset, offset + superSample)
      }
    }
  }
}

function fillTileFieldMasked(visibilityMap, field, mapWidth, superSample, visibleOnly, tiles) {
  const width = mapWidth * superSample
  for (let i = 0; i < tiles.length; i++) {
    const index = tiles[i]
    const tileY = (index / mapWidth) | 0
    const tileX = index - tileY * mapWidth
    const cell = visibilityMap[tileY]?.[tileX]
    const value = visibleOnly
      ? (cell?.discovered && cell?.visible ? 255 : 0)
      : (cell?.discovered ? 255 : 0)
    const startX = tileX * superSample
    const valueBase = tileY * superSample
    for (let oy = 0; oy < superSample; oy++) {
      const offset = (valueBase + oy) * width + startX
      field.fill(value, offset, offset + superSample)
    }
  }
}

function markUnknownGuard(discovered, guard, width, height, x0, y0, x1, y1) {
  const startX = Math.max(0, x0)
  const startY = Math.max(0, y0)
  const endX = Math.min(width, x1)
  const endY = Math.min(height, y1)
  for (let y = startY; y < endY; y++) {
    const row = y * width
    for (let x = startX; x < endX; x++) {
      if (!discovered[row + x]) {
        guard[row + x] = 1
        continue
      }
      const left = x > 0 ? x - 1 : 0
      const right = x + 1 < width ? x + 1 : width - 1
      const up = y > 0 ? y - 1 : 0
      const down = y + 1 < height ? y + 1 : height - 1
      guard[row + x] = (
        !discovered[up * width + left] || !discovered[up * width + x] || !discovered[up * width + right] ||
        !discovered[row + left] || !discovered[row + right] ||
        !discovered[down * width + left] || !discovered[down * width + x] || !discovered[down * width + right]
      ) ? 1 : 0
    }
  }
}

function markUnknownGuardMasked(discovered, guard, width, height, superSample, tiles, mapWidth) {
  for (let i = 0; i < tiles.length; i++) {
    const index = tiles[i]
    const tileY = (index / mapWidth) | 0
    const tileX = index - tileY * mapWidth
    markUnknownGuard(
      discovered, guard, width, height,
      tileX * superSample, tileY * superSample,
      tileX * superSample + superSample, tileY * superSample + superSample
    )
  }
}

function writeOverlayPixel(pixels, discovered, softenedDiscovered, softenedVisible, guard, fogAlpha255, i) {
  const offset = i * 4
  if (!discovered[i] || (softenedDiscovered[i] !== 255 && guard[i])) {
    pixels[offset] = UNDISCOVERED_COLOR_RGB[0]
    pixels[offset + 1] = UNDISCOVERED_COLOR_RGB[1]
    pixels[offset + 2] = UNDISCOVERED_COLOR_RGB[2]
    pixels[offset + 3] = 255
    return
  }
  const knownLinear = LOCK_PLATEAU_255[softenedDiscovered[i]]
  const knownClamped = knownLinear <= 153 ? 0 : Math.min(255, (((knownLinear - 153) * 255 + 51) / 102) | 0)
  const shroud = 255 - SMOOTHSTEP_255[knownClamped]
  const hidden = SMOOTHSTEP_255[255 - LOCK_PLATEAU_255[softenedVisible[i]]]
  const fog = ((((255 - shroud) * hidden * fogAlpha255) + 32512) / 65025) | 0
  const alpha = shroud + fog
  if (alpha <= 0) {
    pixels[offset] = 0
    pixels[offset + 1] = 0
    pixels[offset + 2] = 0
    pixels[offset + 3] = 0
    return
  }
  pixels[offset] = ((UNDISCOVERED_COLOR_RGB[0] * shroud + FOG_OVERLAY_RGB[0] * fog) + (alpha >> 1)) / alpha | 0
  pixels[offset + 1] = ((UNDISCOVERED_COLOR_RGB[1] * shroud + FOG_OVERLAY_RGB[1] * fog) + (alpha >> 1)) / alpha | 0
  pixels[offset + 2] = ((UNDISCOVERED_COLOR_RGB[2] * shroud + FOG_OVERLAY_RGB[2] * fog) + (alpha >> 1)) / alpha | 0
  pixels[offset + 3] = alpha
}

function compositeOverlayRect(pixels, discovered, softenedDiscovered, softenedVisible, guard, width, fogAlpha, x0, y0, x1, y1) {
  const startX = Math.max(0, x0)
  const startY = Math.max(0, y0)
  const endX = Math.min(width, x1)
  const height = pixels.length / (width * 4)
  const endY = Math.min(height, y1)
  const fogAlpha255 = Math.round(fogAlpha * 255)
  for (let y = startY; y < endY; y++) {
    for (let x = startX; x < endX; x++) {
      writeOverlayPixel(pixels, discovered, softenedDiscovered, softenedVisible, guard, fogAlpha255, y * width + x)
    }
  }
}

function compositeOverlayMasked(pixels, discovered, softenedDiscovered, softenedVisible, guard, width, fogAlpha, superSample, tiles, mapWidth) {
  const fogAlpha255 = Math.round(fogAlpha * 255)
  for (let i = 0; i < tiles.length; i++) {
    const index = tiles[i]
    const tileY = (index / mapWidth) | 0
    const tileX = index - tileY * mapWidth
    const startX = tileX * superSample
    const startY = tileY * superSample
    for (let oy = 0; oy < superSample; oy++) {
      const row = (startY + oy) * width
      for (let ox = 0; ox < superSample; ox++) {
        writeOverlayPixel(pixels, discovered, softenedDiscovered, softenedVisible, guard, fogAlpha255, row + startX + ox)
      }
    }
  }
}

function ensureWorkspace(workspace, width, height) {
  const pixels = width * height
  if (workspace.width === width && workspace.height === height && workspace.pixels) return workspace
  workspace.width = width
  workspace.height = height
  workspace.visible = new Uint8Array(pixels)
  workspace.discovered = new Uint8Array(pixels)
  workspace.softVisible = new Uint8Array(pixels)
  workspace.softDiscovered = new Uint8Array(pixels)
  workspace.blurTemp = new Uint8Array(pixels)
  workspace.guard = new Uint8Array(pixels)
  workspace.firstPass = new Uint8Array(pixels)
  workspace.pixels = new Uint8ClampedArray(pixels * 4)
  return workspace
}

function dilateMask(sourceTiles, dest, destTiles, mapWidth, mapHeight, radius) {
  dest.fill(0)
  destTiles.length = 0
  for (let i = 0; i < sourceTiles.length; i++) {
    const index = sourceTiles[i]
    const y = (index / mapWidth) | 0
    const x = index - y * mapWidth
    const y0 = Math.max(0, y - radius)
    const y1 = Math.min(mapHeight - 1, y + radius)
    const x0 = Math.max(0, x - radius)
    const x1 = Math.min(mapWidth - 1, x + radius)
    for (let yy = y0; yy <= y1; yy++) {
      const row = yy * mapWidth
      for (let xx = x0; xx <= x1; xx++) {
        const destIndex = row + xx
        if (dest[destIndex]) continue
        dest[destIndex] = 1
        destTiles.push(destIndex)
      }
    }
  }
}

function bakeOverlayRegion(visibilityMap, workspace, options, tileRect) {
  const superSample = options.superSample ?? FOG_OVERLAY_SUPERSAMPLE
  const featherRadius = options.featherRadiusPx ?? FOG_FEATHER_RADIUS_PX
  const fogAlpha = options.fogAlpha ?? FOG_OVERLAY_ALPHA
  const mapHeight = visibilityMap.length
  const mapWidth = visibilityMap[0].length
  const width = mapWidth * superSample
  const height = mapHeight * superSample
  ensureWorkspace(workspace, width, height)

  const tileX0 = tileRect ? tileRect.x0 : 0
  const tileY0 = tileRect ? tileRect.y0 : 0
  const tileX1 = tileRect ? tileRect.x1 : mapWidth
  const tileY1 = tileRect ? tileRect.y1 : mapHeight

  fillTileFieldRect(
    visibilityMap, workspace.visible, mapWidth, mapHeight, superSample,
    cell => Boolean(cell?.discovered && cell?.visible),
    tileX0, tileY0, tileX1, tileY1
  )
  fillTileFieldRect(
    visibilityMap, workspace.discovered, mapWidth, mapHeight, superSample,
    cell => Boolean(cell?.discovered),
    tileX0, tileY0, tileX1, tileY1
  )

  const secondBlur = Math.floor(featherRadius / 2)
  const blurHalo = featherRadius + secondBlur
  const px0 = tileX0 * superSample
  const py0 = tileY0 * superSample
  const px1 = tileX1 * superSample
  const py1 = tileY1 * superSample
  const blurX0 = Math.max(0, px0 - blurHalo)
  const blurY0 = Math.max(0, py0 - blurHalo)
  const blurX1 = Math.min(width, px1 + blurHalo)
  const blurY1 = Math.min(height, py1 + blurHalo)

  blurHorizontal(workspace.visible, workspace.blurTemp, width, height, featherRadius, blurX0, blurY0 - featherRadius, blurX1, blurY1 + featherRadius)
  blurVertical(workspace.blurTemp, workspace.softVisible, width, height, featherRadius, blurX0, blurY0, blurX1, blurY1)

  blurHorizontal(workspace.discovered, workspace.blurTemp, width, height, featherRadius, blurX0, blurY0 - blurHalo, blurX1, blurY1 + blurHalo)
  blurVertical(workspace.blurTemp, workspace.firstPass, width, height, featherRadius, blurX0, blurY0 - secondBlur, blurX1, blurY1 + secondBlur)
  blurHorizontal(workspace.firstPass, workspace.blurTemp, width, height, secondBlur, blurX0, blurY0 - secondBlur, blurX1, blurY1 + secondBlur)
  blurVertical(workspace.blurTemp, workspace.softDiscovered, width, height, secondBlur, blurX0, blurY0, blurX1, blurY1)

  const guardX0 = Math.max(0, px0 - UNKNOWN_GUARD_PX)
  const guardY0 = Math.max(0, py0 - UNKNOWN_GUARD_PX)
  const guardX1 = Math.min(width, px1 + UNKNOWN_GUARD_PX)
  const guardY1 = Math.min(height, py1 + UNKNOWN_GUARD_PX)
  markUnknownGuard(workspace.discovered, workspace.guard, width, height, guardX0, guardY0, guardX1, guardY1)
  compositeOverlayRect(
    workspace.pixels, workspace.discovered, workspace.softDiscovered, workspace.softVisible, workspace.guard,
    width, fogAlpha, px0, py0, px1, py1
  )

  return {
    width,
    height,
    pixels: workspace.pixels,
    mapWidth,
    mapHeight,
    superSample,
    dirty: { x: px0, y: py0, width: px1 - px0, height: py1 - py0 }
  }
}

function bakeOverlayMasked(visibilityMap, workspace, options, fillTiles, outTiles, fillTilesByColumn, outTilesByColumn) {
  const superSample = options.superSample ?? FOG_OVERLAY_SUPERSAMPLE
  const featherRadius = options.featherRadiusPx ?? FOG_FEATHER_RADIUS_PX
  const fogAlpha = options.fogAlpha ?? FOG_OVERLAY_ALPHA
  const mapHeight = visibilityMap.length
  const mapWidth = visibilityMap[0].length
  const width = mapWidth * superSample
  const height = mapHeight * superSample
  ensureWorkspace(workspace, width, height)

  fillTileFieldMasked(visibilityMap, workspace.visible, mapWidth, superSample, true, fillTiles)
  fillTileFieldMasked(visibilityMap, workspace.discovered, mapWidth, superSample, false, fillTiles)

  const secondBlur = Math.floor(featherRadius / 2)
  blurHorizontalMasked(workspace.visible, workspace.blurTemp, width, height, featherRadius, superSample, fillTiles, mapWidth)
  blurVerticalMasked(workspace.blurTemp, workspace.softVisible, width, height, featherRadius, superSample, outTilesByColumn, mapWidth)

  blurHorizontalMasked(workspace.discovered, workspace.blurTemp, width, height, featherRadius, superSample, fillTiles, mapWidth)
  blurVerticalMasked(workspace.blurTemp, workspace.firstPass, width, height, featherRadius, superSample, fillTilesByColumn, mapWidth)
  blurHorizontalMasked(workspace.firstPass, workspace.blurTemp, width, height, secondBlur, superSample, fillTiles, mapWidth)
  blurVerticalMasked(workspace.blurTemp, workspace.softDiscovered, width, height, secondBlur, superSample, outTilesByColumn, mapWidth)

  markUnknownGuardMasked(workspace.discovered, workspace.guard, width, height, superSample, outTiles, mapWidth)
  compositeOverlayMasked(
    workspace.pixels, workspace.discovered, workspace.softDiscovered, workspace.softVisible, workspace.guard,
    width, fogAlpha, superSample, outTiles, mapWidth
  )

  const bounds = maskBoundsFromTiles(outTiles, mapWidth)
  return {
    width,
    height,
    pixels: workspace.pixels,
    mapWidth,
    mapHeight,
    superSample,
    dirty: {
      x: bounds.x0 * superSample,
      y: bounds.y0 * superSample,
      width: (bounds.x1 - bounds.x0) * superSample,
      height: (bounds.y1 - bounds.y0) * superSample
    },
    dirtyTiles: outTiles.length
  }
}

function maskBoundsFromTiles(tiles, mapWidth) {
  let minX = mapWidth
  let minY = Number.POSITIVE_INFINITY
  let maxX = -1
  let maxY = -1
  for (let i = 0; i < tiles.length; i++) {
    const index = tiles[i]
    const y = (index / mapWidth) | 0
    const x = index - y * mapWidth
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  return { x0: minX, y0: minY, x1: maxX + 1, y1: maxY + 1 }
}

function sortTilesByColumn(source, dest, mapWidth) {
  dest.length = source.length
  const counts = sortTilesByColumn.counts && sortTilesByColumn.counts.length >= mapWidth
    ? sortTilesByColumn.counts
    : (sortTilesByColumn.counts = new Uint16Array(mapWidth))
  counts.fill(0, 0, mapWidth)
  for (let i = 0; i < source.length; i++) {
    const index = source[i]
    counts[index - ((index / mapWidth) | 0) * mapWidth]++
  }
  let offset = 0
  for (let x = 0; x < mapWidth; x++) {
    const count = counts[x]
    counts[x] = offset
    offset += count
  }
  for (let i = 0; i < source.length; i++) {
    const index = source[i]
    const x = index - ((index / mapWidth) | 0) * mapWidth
    dest[counts[x]++] = index
  }
  return dest
}

/**
 * Builds per-pixel overlay RGBA for the fog/shroud composite (pure rendering math).
 */
export function buildShadowOfWarOverlayPixels(visibilityMap, options = {}) {
  if (!visibilityMap?.length || !visibilityMap[0]?.length) {
    return { width: 0, height: 0, pixels: new Uint8ClampedArray(0) }
  }
  const workspace = options.workspace || {}
  const baked = bakeOverlayRegion(visibilityMap, workspace, options, null)
  return {
    width: baked.width,
    height: baked.height,
    pixels: options.workspace ? baked.pixels : Uint8ClampedArray.from(baked.pixels),
    mapWidth: baked.mapWidth,
    mapHeight: baked.mapHeight,
    superSample: baked.superSample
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
    this.cachedCells = null
    this.workspace = {}
    this.uploadBuffer = null
    this.uploadImageData = null
    this.changedMask = null
    this.outMask = null
    this.fillMask = null
    this.consumedDirtyTiles = []
    this.changedTiles = []
    this.outTiles = []
    this.fillTiles = []
    this.outTilesByColumn = []
    this.fillTilesByColumn = []
    this.pendingMask = null
    this.bakeCount = 0
    this.lastBakePixels = 0
    this.lastBakeTiles = 0
  }

  invalidate() {
    this.cachedVisibilityMap = null
  }

  ensureMasks(mapWidth, mapHeight) {
    const size = mapWidth * mapHeight
    if (this.changedMask?.length === size) return
    this.changedMask = new Uint8Array(size)
    this.outMask = new Uint8Array(size)
    this.fillMask = new Uint8Array(size)
    this.pendingMask = new Uint8Array(size)
  }

  // Existing visibility mutations normally change the shared revision hash.
  // Check visible and halo cell values too: an array-cell replacement cannot
  // be observed by property setters on the old object.
  visibleWindowChanged(visibilityMap, window, mapWidth, mapHeight, hashChanged = true) {
    if (!this.cachedTileStates) return true
    const halo = BAKE_HALO_TILES
    const minX = window ? Math.max(0, window.startTileX - halo) : 0
    const minY = window ? Math.max(0, window.startTileY - halo) : 0
    const maxX = window ? Math.min(mapWidth, window.endTileX + halo) : mapWidth
    const maxY = window ? Math.min(mapHeight, window.endTileY + halo) : mapHeight
    for (let y = minY; y < maxY; y++) {
      const row = visibilityMap[y]
      for (let x = minX; x < maxX; x++) {
        const index = y * mapWidth + x
        const cell = row?.[x]
        if (this.cachedCells && this.cachedCells[index] !== cell) return true
        if (hashChanged && this.cachedTileStates[index] !== tileState(cell)) return true
      }
    }
    return false
  }

  rememberCells(visibilityMap, mapWidth, mapHeight) {
    if (!this.cachedCells || this.cachedCells.length !== mapWidth * mapHeight) {
      this.cachedCells = new Array(mapWidth * mapHeight)
    }
    for (let y = 0; y < mapHeight; y++) {
      const row = visibilityMap[y]
      for (let x = 0; x < mapWidth; x++) {
        this.cachedCells[y * mapWidth + x] = row?.[x]
      }
    }
  }

  collectDirtyTiles(visibilityMap, mapWidth, mapHeight, dirtyTiles = null) {
    this.ensureMasks(mapWidth, mapHeight)
    this.changedMask.fill(0)
    this.changedTiles.length = 0
    if (!this.cachedTileStates || this.cachedTileStates.length !== mapWidth * mapHeight) {
      return { changed: mapWidth * mapHeight, full: true }
    }
    let changed = 0
    if (dirtyTiles?.length) {
      for (let i = 0; i < dirtyTiles.length; i++) {
        const index = dirtyTiles[i]
        const y = (index / mapWidth) | 0
        const x = index - y * mapWidth
        const cell = visibilityMap[y]?.[x]
        const next = tileState(cell)
        if (this.cachedCells) this.cachedCells[index] = cell
        if (this.cachedTileStates[index] === next) continue
        this.cachedTileStates[index] = next
        this.changedMask[index] = 1
        this.changedTiles.push(index)
        changed++
      }
    } else {
      for (let y = 0; y < mapHeight; y++) {
        const row = visibilityMap[y]
        for (let x = 0; x < mapWidth; x++) {
          const next = tileState(row?.[x])
          const index = y * mapWidth + x
          if (this.cachedTileStates[index] === next) continue
          this.cachedTileStates[index] = next
          this.changedMask[index] = 1
          this.changedTiles.push(index)
          changed++
        }
      }
    }
    if (!changed) return null
    if (changed >= mapWidth * mapHeight * FULL_BAKE_CHANGED_RATIO) {
      this.pendingMask.fill(0)
      return { changed, full: true }
    }
    for (let i = 0; i < this.changedTiles.length; i++) {
      this.pendingMask[this.changedTiles[i]] = 1
    }
    return { changed, full: false }
  }

  prepareBakeTiles(mapWidth, mapHeight, window) {
    this.changedTiles.length = 0
    const halo = FILL_HALO_TILES
    const minX = window ? Math.max(0, window.startTileX - halo) : 0
    const minY = window ? Math.max(0, window.startTileY - halo) : 0
    const maxX = window ? Math.min(mapWidth, window.endTileX + halo) : mapWidth
    const maxY = window ? Math.min(mapHeight, window.endTileY + halo) : mapHeight
    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        const index = y * mapWidth + x
        if (!this.pendingMask[index]) continue
        this.changedTiles.push(index)
        this.pendingMask[index] = 0
      }
    }
    if (!this.changedTiles.length) return false
    dilateMask(this.changedTiles, this.outMask, this.outTiles, mapWidth, mapHeight, BAKE_HALO_TILES)
    dilateMask(this.changedTiles, this.fillMask, this.fillTiles, mapWidth, mapHeight, FILL_HALO_TILES)
    sortTileList(this.outTiles)
    sortTileList(this.fillTiles)
    sortTilesByColumn(this.outTiles, this.outTilesByColumn, mapWidth)
    sortTilesByColumn(this.fillTiles, this.fillTilesByColumn, mapWidth)
    return true
  }

  pendingIntersectsWindow(mapWidth, mapHeight, window) {
    if (!this.pendingMask) return false
    const halo = FILL_HALO_TILES
    const minX = window ? Math.max(0, window.startTileX - halo) : 0
    const minY = window ? Math.max(0, window.startTileY - halo) : 0
    const maxX = window ? Math.min(mapWidth, window.endTileX + halo) : mapWidth
    const maxY = window ? Math.min(mapHeight, window.endTileY + halo) : mapHeight
    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        if (this.pendingMask[y * mapWidth + x]) return true
      }
    }
    return false
  }

  uploadOverlayPixels(baked, dirty) {
    const fullUpload = !dirty || (dirty.x === 0 && dirty.y === 0 && dirty.width === baked.width && dirty.height === baked.height)
    if (fullUpload) {
      if (!this.uploadImageData || this.uploadImageData.width !== baked.width || this.uploadImageData.height !== baked.height) {
        this.uploadImageData = this.overlayCtx.createImageData(baked.width, baked.height)
      }
      if (this.uploadImageData.data.length !== baked.pixels.length) return false
      this.uploadImageData.data.set(baked.pixels)
      this.overlayCtx.putImageData(this.uploadImageData, 0, 0)
      return true
    }
    const needed = dirty.width * dirty.height * 4
    if (!this.uploadBuffer || this.uploadBuffer.length !== needed) {
      this.uploadBuffer = new Uint8ClampedArray(needed)
    }
    for (let y = 0; y < dirty.height; y++) {
      const src = ((dirty.y + y) * baked.width + dirty.x) * 4
      this.uploadBuffer.set(baked.pixels.subarray(src, src + dirty.width * 4), y * dirty.width * 4)
    }
    if (!this.uploadImageData || this.uploadImageData.width !== dirty.width || this.uploadImageData.height !== dirty.height) {
      this.uploadImageData = this.overlayCtx.createImageData(dirty.width, dirty.height)
    }
    if (this.uploadImageData.data.length !== needed) return false
    this.uploadImageData.data.set(this.uploadBuffer)
    this.overlayCtx.putImageData(this.uploadImageData, dirty.x, dirty.y)
    return true
  }

  ensureOverlayBake(visibilityMap, window = null) {
    if (!this.overlayCanvas || !this.overlayCtx || !visibilityMap?.length) return false
    const mapHeight = visibilityMap.length
    const mapWidth = visibilityMap[0]?.length || 0
    if (!mapWidth || !mapHeight) return false

    const state = installVisibilityMapRevisionWatchers(visibilityMap)
    const dirtyTiles = consumeVisibilityDirtyTiles(state, this.consumedDirtyTiles)
    const mapReplaced =
      visibilityMap !== this.cachedVisibilityMap ||
      mapWidth !== this.cachedMapWidth ||
      mapHeight !== this.cachedMapHeight
    const hashChanged = state?.hashA !== this.cachedHashA || state?.hashB !== this.cachedHashB
    const visibilityChanged =
      mapReplaced ||
      Boolean(dirtyTiles) ||
      hashChanged ||
      this.pendingIntersectsWindow(mapWidth, mapHeight, window) ||
      this.visibleWindowChanged(visibilityMap, window, mapWidth, mapHeight, hashChanged)
    if (!visibilityChanged) return true

    const dirty = mapReplaced
      ? { changed: mapWidth * mapHeight, full: true }
      : this.collectDirtyTiles(visibilityMap, mapWidth, mapHeight, dirtyTiles)
    if (!dirty && !this.pendingIntersectsWindow(mapWidth, mapHeight, window)) {
      this.cachedHashA = state?.hashA ?? 0
      this.cachedHashB = state?.hashB ?? 0
      return true
    }
    if (dirty && !dirty.full && !this.prepareBakeTiles(mapWidth, mapHeight, window)) {
      this.cachedHashA = state?.hashA ?? 0
      this.cachedHashB = state?.hashB ?? 0
      return true
    }
    if (!dirty && !this.prepareBakeTiles(mapWidth, mapHeight, window)) {
      this.cachedHashA = state?.hashA ?? 0
      this.cachedHashB = state?.hashB ?? 0
      return true
    }

    const baked = dirty?.full
      ? bakeOverlayRegion(visibilityMap, this.workspace, {
        superSample: this.cachedSuperSample,
        featherRadiusPx: FOG_FEATHER_RADIUS_PX
      }, null)
      : bakeOverlayMasked(visibilityMap, this.workspace, {
        superSample: this.cachedSuperSample,
        featherRadiusPx: FOG_FEATHER_RADIUS_PX
      }, this.fillTiles, this.outTiles, this.fillTilesByColumn, this.outTilesByColumn)
    if (!baked.width || !baked.height) return false

    if (this.overlayCanvas.width !== baked.width || this.overlayCanvas.height !== baked.height) {
      this.overlayCanvas.width = baked.width
      this.overlayCanvas.height = baked.height
      this.uploadImageData = null
    }
    try {
      if (!this.uploadOverlayPixels(baked, dirty?.full ? null : baked.dirty)) {
        this.invalidate()
        return false
      }
    } catch {
      this.invalidate()
      return false
    }

    if (!this.cachedTileStates || this.cachedTileStates.length !== mapWidth * mapHeight) {
      this.cachedTileStates = new Uint8Array(mapWidth * mapHeight)
    }
    if (dirty?.full) {
      this.pendingMask?.fill(0)
      for (let y = 0; y < mapHeight; y++) {
        const row = visibilityMap[y]
        for (let x = 0; x < mapWidth; x++) {
          this.cachedTileStates[y * mapWidth + x] = tileState(row?.[x])
        }
      }
      this.rememberCells(visibilityMap, mapWidth, mapHeight)
    } else if (!this.cachedCells) {
      this.rememberCells(visibilityMap, mapWidth, mapHeight)
    }
    this.cachedVisibilityMap = visibilityMap
    this.cachedHashA = state?.hashA ?? 0
    this.cachedHashB = state?.hashB ?? 0
    this.cachedMapWidth = mapWidth
    this.cachedMapHeight = mapHeight
    this.lastBakePixels = baked.dirty.width * baked.dirty.height
    this.lastBakeTiles = baked.dirtyTiles ?? (mapWidth * mapHeight)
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
    const identity = a === 1 && d === 1 && e === 0 && f === 0
    const floorX = identity ? Math.floor : x => (Math.floor(x * a + e) - e) / a
    const ceilX = identity ? Math.ceil : x => (Math.ceil(x * a + e) - e) / a
    const floorY = identity ? Math.floor : y => (Math.floor(y * d + f) - f) / d
    const ceilY = identity ? Math.ceil : y => (Math.ceil(y * d + f) - f) / d
    const roundX = identity ? Math.round : x => (Math.round(x * a + e) - e) / a
    const roundY = identity ? Math.round : y => (Math.round(y * d + f) - f) / d
    ctx.save()
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    for (const kind of fallback ? [1, 0] : [0]) {
      ctx.fillStyle = kind === 0 ? '#111111' : 'rgba(30, 30, 30, 0.5)'
      for (let y = startTileY; y < endTileY; y++) {
        let start = -1
        const top = (kind === 0 ? floorY : roundY)(y * TILE_SIZE - scrollOffset.y)
        const bottom = (kind === 0 ? ceilY : roundY)((y + 1) * TILE_SIZE - scrollOffset.y)
        for (let x = startTileX; x <= endTileX; x++) {
          const cell = visibilityMap[y]?.[x]
          const state = tileState(cell)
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

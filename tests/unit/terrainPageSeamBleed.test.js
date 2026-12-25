// BUG-49a6d11da6814285a1da05031574f83e — regression coverage for the cached terrain page
// seam hardening. Ground pages carry a transparent padding ring; the bake now
// keeps a 1px opaque bleed of the outermost ground column/row inside the first
// right/bottom padding column/row so a subpixel rounding gap at a page boundary
// can never expose the black canvas background.
//
// These tests rasterize the real MapRenderer page bake with a minimal
// pixel-accurate 2D context double (no node dependencies), then assert:
//   1. the baked page keeps left/top padding transparent (never paints over
//      neighbours or decorations) while the first right/bottom padding
//      column/row carries opaque ground-coloured bleed,
//   2. ordinary compositing is unchanged — the neighbouring page's opaque
//      content still determines every visible boundary pixel,
//   3. a hostile per-page texel-rounding inconsistency (the failure mode that
//      produced one-pixel black lines at 512px page boundaries in browsers)
//      leaves no uncovered pixel, while the same composite without the bleed
//      demonstrably does — proving the assertion catches the regression.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TILE_SIZE } from '../../src/config.js'
import { MapRenderer } from '../../src/rendering/mapRenderer.js'
import { createTerrainByteBudget } from '../../src/rendering/prepared/terrainCacheState.js'

const PAGE_PX = 16 * TILE_SIZE + 5 // 517: tiles + padding*2 + 1

function makeTextureManager() {
  return {
    integratedSpriteSheetMode: false,
    integratedRenderSignature: 'seam-test',
    allTexturesLoaded: false,
    tileTextureCache: { land: [], street: [], water: [] },
    waterFrames: [],
    waterFrameIndex: 0,
    getCurrentWaterFrame: () => null,
    getTileVariation: () => 0,
    getIntegratedTileForMapTile: () => null,
    getDecalTileCandidatesByTags: () => [],
    hasGroundDetails: false
  }
}

function parseColor(value) {
  if (typeof value !== 'string') return [255, 255, 255, 255]
  const text = value.trim()
  if (text.startsWith('#')) {
    const hex = text.slice(1)
    if (hex.length === 3) {
      return [parseInt(hex[0] + hex[0], 16), parseInt(hex[1] + hex[1], 16), parseInt(hex[2] + hex[2], 16), 255]
    }
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 255]
  }
  const match = /rgba?\(([^)]+)\)/.exec(text)
  if (match) {
    const parts = match[1].split(',').map(part => Number(part.trim()))
    return [parts[0] | 0, parts[1] | 0, parts[2] | 0, parts.length > 3 ? Math.round(parts[3] * 255) : 255]
  }
  return [255, 255, 255, 255]
}

// Minimal pixel-accurate 2D context: supports the surface the flat terrain
// bake uses (fillRect/clearRect under a scale transform, raw pixel strips via
// getImageData/putImageData, nearest drawImage with self-copy) and nothing
// that would hide a seam.
function makeRasterContext(canvas) {
  const state = {
    canvas,
    fillStyle: '#000000',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  }
  const stack = []

  const buffer = () => {
    const width = canvas.width
    const height = canvas.height
    const data = new Uint8ClampedArray(width * height * 4)
    return { width, height, data }
  }
  let pixels = buffer()

  const syncSize = () => {
    if (pixels.width !== canvas.width || pixels.height !== canvas.height) pixels = buffer()
  }

  const setPixel = (x, y, r, g, b, a) => {
    syncSize()
    if (x < 0 || y < 0 || x >= pixels.width || y >= pixels.height) return
    const offset = (y * pixels.width + x) * 4
    pixels.data[offset] = r
    pixels.data[offset + 1] = g
    pixels.data[offset + 2] = b
    pixels.data[offset + 3] = a
  }

  const deviceRect = (x, y, width, height) => {
    const { a, d, e, f } = state.transform
    return {
      x0: Math.floor(x * a + e),
      y0: Math.floor(y * d + f),
      x1: Math.ceil((x + width) * a + e),
      y1: Math.ceil((y + height) * d + f)
    }
  }

  return {
    get canvas() { return canvas },
    set canvas(value) { canvas = value },
    get fillStyle() { return state.fillStyle },
    set fillStyle(value) { state.fillStyle = value },
    get globalAlpha() { return state.globalAlpha },
    set globalAlpha(value) { state.globalAlpha = value },
    get globalCompositeOperation() { return state.globalCompositeOperation },
    set globalCompositeOperation(value) { state.globalCompositeOperation = value },
    get imageSmoothingEnabled() { return state.imageSmoothingEnabled },
    set imageSmoothingEnabled(value) { state.imageSmoothingEnabled = Boolean(value) },
    setTransform(a, b, c, d, e, f) {
      state.transform = { a, b, c, d, e, f }
    },
    getTransform() { return { ...state.transform } },
    save() { stack.push({ ...state, transform: { ...state.transform } }) },
    restore() {
      const previous = stack.pop()
      if (previous) Object.assign(state, previous)
    },
    clearRect(x, y, width, height) {
      const rect = deviceRect(x, y, width, height)
      for (let py = Math.max(0, rect.y0); py < Math.min(pixels.height, rect.y1); py++) {
        for (let px = Math.max(0, rect.x0); px < Math.min(pixels.width, rect.x1); px++) {
          setPixel(px, py, 0, 0, 0, 0)
        }
      }
    },
    fillRect(x, y, width, height) {
      const [r, g, b, a] = parseColor(state.fillStyle)
      const alpha = Math.round(a * state.globalAlpha)
      if (alpha === 0) return
      const rect = deviceRect(x, y, width, height)
      for (let py = Math.max(0, rect.y0); py < Math.min(pixels.height, rect.y1); py++) {
        for (let px = Math.max(0, rect.x0); px < Math.min(pixels.width, rect.x1); px++) {
          setPixel(px, py, r, g, b, alpha)
        }
      }
    },
    drawImage(image, ...args) {
      let sourceX = 0
      let sourceY = 0
      let sourceWidth = image.width
      let sourceHeight = image.height
      let dx
      let dy
      let dw
      let dh
      if (args.length >= 8) {
        ;[sourceX, sourceY, sourceWidth, sourceHeight, dx, dy, dw, dh] = args
      } else if (args.length >= 4) {
        ;[dx, dy, dw, dh] = args
      } else {
        ;[dx, dy] = args
        dw = image.width
        dh = image.height
      }
      const sourceBuffer = image === canvas ? pixels : image.getContext?.('2d')?.__rasterPixels?.()
      if (!sourceBuffer) return
      const { a, d, e, f } = state.transform
      const target = deviceRect(dx, dy, dw, dh)
      for (let py = Math.max(0, target.y0); py < Math.min(pixels.height, target.y1); py++) {
        for (let px = Math.max(0, target.x0); px < Math.min(pixels.width, target.x1); px++) {
          const u = (px + 0.5 - (dx * a + e)) / (dw * a)
          const v = (py + 0.5 - (dy * d + f)) / (dh * d)
          const tx = Math.floor(sourceX + u * sourceWidth)
          const ty = Math.floor(sourceY + v * sourceHeight)
          if (tx < sourceX || ty < sourceY || tx >= sourceX + sourceWidth || ty >= sourceY + sourceHeight) continue
          const offset = (ty * sourceBuffer.width + tx) * 4
          const alpha = sourceBuffer.data[offset + 3]
          if (alpha === 0) continue
          setPixel(px, py, sourceBuffer.data[offset], sourceBuffer.data[offset + 1], sourceBuffer.data[offset + 2], alpha)
        }
      }
    },
    getImageData(x, y, width, height) {
      syncSize()
      const data = new Uint8ClampedArray(width * height * 4)
      for (let py = 0; py < height; py++) {
        for (let px = 0; px < width; px++) {
          const source = (Math.min(pixels.height - 1, y + py) * pixels.width + Math.min(pixels.width - 1, x + px)) * 4
          const target = (py * width + px) * 4
          data[target] = pixels.data[source]
          data[target + 1] = pixels.data[source + 1]
          data[target + 2] = pixels.data[source + 2]
          data[target + 3] = pixels.data[source + 3]
        }
      }
      return { width, height, data }
    },
    putImageData(imageData, x, y) {
      syncSize()
      for (let py = 0; py < imageData.height; py++) {
        for (let px = 0; px < imageData.width; px++) {
          const source = (py * imageData.width + px) * 4
          setPixel(x + px, y + py,
            imageData.data[source], imageData.data[source + 1], imageData.data[source + 2], imageData.data[source + 3])
        }
      }
    },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() {},
    isContextLost() { return false },
    __rasterPixels() {
      syncSize()
      return pixels
    }
  }
}

function installRasterCanvases() {
  const originalCreateElement = document.createElement.bind(document)
  return vi.spyOn(document, 'createElement').mockImplementation((tagName, options) => {
    if (String(tagName).toLowerCase() !== 'canvas') return originalCreateElement(tagName, options)
    const events = new globalThis.EventTarget()
    const canvas = {
      width: 300,
      height: 150,
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      dispatchEvent: events.dispatchEvent.bind(events)
    }
    const context = makeRasterContext(canvas)
    canvas.getContext = () => context
    return canvas
  })
}

// Ordinary-looking neutral terrain: grass everywhere, one street column so the
// two sides of a page boundary carry different ground colours.
function makeGrid(width, height) {
  return Array.from({ length: height }, () =>
    Array.from({ length: width }, (_, x) => (x === 16 ? { type: 'street' } : { type: 'land', biome: 'grass' })))
}

function bakeChunk(renderer, grid, chunkX, chunkY, density = 1) {
  const startX = chunkX * 16
  const startY = chunkY * 16
  const chunk = renderer.getOrCreateChunk(chunkX, chunkY, startX, startY,
    Math.min(startX + 16, grid[0].length), Math.min(startY + 16, grid.length))
  if (density !== 1) {
    chunk.preparedRaster = { owner: { preparing: false, budget: renderer.terrainByteBudget }, image: null, density }
  }
  const rendered = renderer.updateChunkCache(chunk, grid, false, null,
    { skipWaterBase: true, skipWaterSot: true, countHit: false, countMiss: false })
  expect(rendered).not.toBeNull()
  return chunk
}

function pagePixels(chunk) {
  const image = chunk.preparedRaster?.image || chunk.canvas
  const context = image.getContext('2d')
  return { width: image.width, height: image.height, data: context.getImageData(0, 0, image.width, image.height).data }
}

const alphaAt = (pixels, x, y) => pixels.data[(y * pixels.width + x) * 4 + 3]
const rgbAt = (pixels, x, y) => {
  const offset = (y * pixels.width + x) * 4
  return [pixels.data[offset], pixels.data[offset + 1], pixels.data[offset + 2]]
}

// Continuous nearest-sampling composite of page rasters over a black backdrop.
// `sampleBias[i]` shifts page i's texel sampling without moving its drawn
// rectangle — the inconsistency a browser can introduce when it rounds each
// page draw independently (the failure mode that exposed one-pixel black
// bands at cached terrain page boundaries).
function compositePages({ pages, scroll, density, canvasWidth, canvasHeight, sampleBias = [0, 0] }) {
  const acc = new Float32Array(canvasWidth * canvasHeight * 4)
  pages.forEach((chunk, index) => {
    const pixels = pagePixels(chunk)
    const trueX = (chunk.offsetX - scroll.x) * density
    const trueY = (chunk.offsetY - scroll.y) * density
    const firstX = Math.floor(trueX + 0.5)
    const firstY = Math.floor(trueY + 0.5)
    const lastX = Math.floor(trueX + pixels.width * density + 0.5)
    const lastY = Math.floor(trueY + pixels.height * density + 0.5)
    const sampleX = trueX + (sampleBias[index] || 0)
    const sampleY = trueY
    for (let py = Math.max(0, firstY); py < Math.min(canvasHeight, lastY); py++) {
      for (let px = Math.max(0, firstX); px < Math.min(canvasWidth, lastX); px++) {
        const tx = Math.floor((px + 0.5 - sampleX) / density)
        const ty = Math.floor((py + 0.5 - sampleY) / density)
        const cx = Math.min(Math.max(tx, 0), pixels.width - 1)
        const cy = Math.min(Math.max(ty, 0), pixels.height - 1)
        const offset = (cy * pixels.width + cx) * 4
        const alpha = pixels.data[offset + 3] / 255
        if (alpha === 0) continue
        const target = (py * canvasWidth + px) * 4
        const inv = 1 - alpha
        acc[target] = pixels.data[offset] * alpha + acc[target] * inv
        acc[target + 1] = pixels.data[offset + 1] * alpha + acc[target + 1] * inv
        acc[target + 2] = pixels.data[offset + 2] * alpha + acc[target + 2] * inv
        acc[target + 3] = 255 * alpha + acc[target + 3] * inv
      }
    }
  })
  return acc
}

function uncoveredPixels(acc, canvasWidth, canvasHeight, bounds) {
  const gaps = []
  const x0 = bounds ? Math.max(0, Math.ceil(bounds.x0)) : 0
  const x1 = bounds ? Math.min(canvasWidth, Math.floor(bounds.x1)) : canvasWidth
  const y0 = bounds ? Math.max(0, Math.ceil(bounds.y0)) : 0
  const y1 = bounds ? Math.min(canvasHeight, Math.floor(bounds.y1)) : canvasHeight
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (acc[(y * canvasWidth + x) * 4 + 3] === 0) gaps.push({ x, y })
    }
  }
  return gaps
}

// Map content spans world [0, width*TILE_SIZE) x [0, height*TILE_SIZE);
// report uncovered pixels only inside that window, as page rasters are
// transparent outside the map.
function mapBounds(scroll, density, gridWidth, gridHeight) {
  return {
    x0: (0 - scroll.x) * density,
    x1: (gridWidth * TILE_SIZE - scroll.x) * density,
    y0: (0 - scroll.y) * density,
    y1: (gridHeight * TILE_SIZE - scroll.y) * density
  }
}

describe('terrain page seam bleed', () => {
  afterEach(() => vi.restoreAllMocks())

  it('[U11280] keeps page padding transparent on the leading edges and bleeds ground colour into the trailing padding', () => {
    installRasterCanvases()
    const renderer = new MapRenderer(makeTextureManager())
    renderer.terrainByteBudget = createTerrainByteBudget({ residentBytes: 32 * 1024 * 1024, stagingBytes: 16 * 1024 * 1024 })
    const grid = makeGrid(32, 16)
    const chunk = bakeChunk(renderer, grid, 0, 0)
    const pixels = pagePixels(chunk)
    expect(pixels.width).toBe(PAGE_PX)
    expect(pixels.height).toBe(PAGE_PX)
    // Leading edges stay transparent so a page never paints over its
    // neighbour's content or the decoration pass above it.
    for (const y of [0, 1, 200, 514, 516]) {
      expect(alphaAt(pixels, 0, y)).toBe(0)
      expect(alphaAt(pixels, 1, y)).toBe(0)
      expect(alphaAt(pixels, y, 0)).toBe(0)
      expect(alphaAt(pixels, y, 1)).toBe(0)
    }
    // First trailing padding column/row carries opaque bleed of the ground.
    for (const y of [2, 200, 513]) {
      expect(alphaAt(pixels, 514, y)).toBe(255)
      expect(rgbAt(pixels, 514, y)).toEqual(rgbAt(pixels, 513, y))
    }
    for (const x of [2, 200, 513]) {
      expect(alphaAt(pixels, x, 514)).toBe(255)
      expect(rgbAt(pixels, x, 514)).toEqual(rgbAt(pixels, x, 513))
    }
    // Corner covered by the bottom-row copy of the bled right column.
    expect(alphaAt(pixels, 514, 514)).toBe(255)
    // Deeper padding stays transparent and ground content is untouched.
    expect(alphaAt(pixels, 515, 200)).toBe(0)
    expect(alphaAt(pixels, 200, 515)).toBe(0)
    expect(rgbAt(pixels, 200, 200)).toEqual(rgbAt(pixels, 100, 100))
  })

  it('[U11281] scales the bleed with raster density', () => {
    installRasterCanvases()
    const renderer = new MapRenderer(makeTextureManager())
    renderer.terrainByteBudget = createTerrainByteBudget({ residentBytes: 32 * 1024 * 1024, stagingBytes: 16 * 1024 * 1024 })
    const grid = makeGrid(32, 16)
    const chunk = bakeChunk(renderer, grid, 0, 0, 2)
    const pixels = pagePixels(chunk)
    expect(pixels.width).toBe(Math.ceil(PAGE_PX * 2))
    // Content spans [2*density, (512+2)*density); first padding column 1028.
    expect(alphaAt(pixels, 1027, 400)).toBe(255)
    expect(alphaAt(pixels, 1028, 400)).toBe(255)
    expect(rgbAt(pixels, 1028, 400)).toEqual(rgbAt(pixels, 1027, 400))
    expect(alphaAt(pixels, 1030, 400)).toBe(0)
    expect(alphaAt(pixels, 400, 1028)).toBe(255)
    expect(alphaAt(pixels, 400, 1030)).toBe(0)
  })

  it('[U11282] keeps ordinary compositing unchanged at page boundaries', () => {
    installRasterCanvases()
    const renderer = new MapRenderer(makeTextureManager())
    renderer.terrainByteBudget = createTerrainByteBudget({ residentBytes: 32 * 1024 * 1024, stagingBytes: 16 * 1024 * 1024 })
    const grid = makeGrid(32, 16)
    const left = bakeChunk(renderer, grid, 0, 0)
    const right = bakeChunk(renderer, grid, 1, 0)
    const scroll = { x: 275.5, y: 0 }
    // Two pages cover world [0, 1024) => device [-277.5, 748.5); keep the
    // canvas inside the baked region so only real seams can be uncovered.
    const canvasWidth = 749
    const canvasHeight = 517
    const acc = compositePages({
      pages: [left, right],
      scroll,
      density: 1,
      canvasWidth,
      canvasHeight
    })
    // No uncovered pixel anywhere inside the map.
    expect(uncoveredPixels(acc, canvasWidth, canvasHeight,
      mapBounds(scroll, 1, grid[0].length, grid.length))).toEqual([])
    // The street column at world x=512 decides the boundary pixel: the right
    // page's opaque content is drawn over the left page's bleed, so every
    // boundary pixel shows the street, never a duplicated land edge.
    const street = rgbAt(pagePixels(right), 2, 260)
    const land = rgbAt(pagePixels(left), 260, 260)
    expect(street).not.toEqual(land)
    const pixelAt = (deviceX) => {
      const offset = (260 * canvasWidth + deviceX) * 4
      return [acc[offset], acc[offset + 1], acc[offset + 2]]
    }
    // Device 235 samples world 511 (land); devices 236/237 sample world 512+
    // (street). The bleed must not leak the land colour into the street side.
    expect(pixelAt(235)).toEqual(land)
    expect(pixelAt(236)).toEqual(street)
    expect(pixelAt(237)).toEqual(street)
  })

  it('[U11283] keeps every boundary pixel covered under hostile per-page rounding, which the unbled raster fails', () => {
    installRasterCanvases()
    const renderer = new MapRenderer(makeTextureManager())
    renderer.terrainByteBudget = createTerrainByteBudget({ residentBytes: 32 * 1024 * 1024, stagingBytes: 16 * 1024 * 1024 })
    const grid = makeGrid(32, 16)
    const left = bakeChunk(renderer, grid, 0, 0)
    const right = bakeChunk(renderer, grid, 1, 0)
    const canvasWidth = 749
    const canvasHeight = 517
    const scrolls = [
      { x: 275.5, y: 0 },
      { x: 276, y: 0 },
      { x: 250.25, y: 0 },
      { x: 512 - 100.5, y: 0 }
    ]
    // A browser that rounds each page draw independently can sample one page
    // up to a texel further than the other at the shared boundary. Without
    // the bleed this leaves a one-pixel uncovered band; with the bleed the
    // neighbour's opaque edge colour covers every pixel.
    const sampleBiases = [[0, 1], [0, 0.5], [0, 0.25], [-0.5, 0.5], [-1, 0]]
    for (const scroll of scrolls) {
      for (const sampleBias of sampleBiases) {
        const acc = compositePages({
          pages: [left, right],
          scroll,
          density: 1,
          canvasWidth,
          canvasHeight,
          sampleBias
        })
        expect(uncoveredPixels(acc, canvasWidth, canvasHeight,
          mapBounds(scroll, 1, grid[0].length, grid.length)), `scroll ${scroll.x} bias ${sampleBias}`).toEqual([])
      }
    }

    // Control: the same hostile composite on rasters without the trailing
    // bleed must expose the gap — otherwise this test proves nothing.
    const stripped = [left, right].map(chunk => {
      const pixels = pagePixels(chunk)
      const strippedData = new Uint8ClampedArray(pixels.data)
      // Remove the bleed column/row (and one extra padding column/row).
      for (let y = 0; y < pixels.height; y++) {
        strippedData[(y * pixels.width + (PAGE_PX - 3)) * 4 + 3] = 0
        strippedData[(y * pixels.width + (PAGE_PX - 2)) * 4 + 3] = 0
      }
      for (let x = 0; x < pixels.width; x++) {
        strippedData[((PAGE_PX - 3) * pixels.width + x) * 4 + 3] = 0
        strippedData[((PAGE_PX - 2) * pixels.width + x) * 4 + 3] = 0
      }
      const canvas = { width: pixels.width, height: pixels.height }
      const context = makeRasterContext(canvas)
      context.putImageData({ width: pixels.width, height: pixels.height, data: strippedData }, 0, 0)
      canvas.getContext = () => context
      return { ...chunk, preparedRaster: { owner: null, image: canvas, density: 1 } }
    })
    let gapFound = false
    for (const scroll of scrolls) {
      for (const sampleBias of sampleBiases) {
        const acc = compositePages({
          pages: stripped,
          scroll,
          density: 1,
          canvasWidth,
          canvasHeight,
          sampleBias
        })
        if (uncoveredPixels(acc, canvasWidth, canvasHeight,
          mapBounds(scroll, 1, grid[0].length, grid.length)).length > 0) {
          gapFound = true
          break
        }
      }
      if (gapFound) break
    }
    expect(gapFound).toBe(true)
  })
})

import { touchesReliefEdge } from '../game/landRelief.js'
import { buildCliffDepth, cliffContourMask, cliffHeightClass, cliffMacroRect, cliffTallRect, isPlateauTile, CLIFF_LEVELS, CLIFF_CELL, CLIFF_PADDING, CLIFF_TILE, CLIFF_TALL_CELL, CLIFF_TALL_PADDING, CLIFF_VARIANTS } from './cliffTerrain.js'
import { loadPreparedImage } from './prepared/imagePreparation.js'
import { TERRAIN_ASSET_MANIFEST } from './prepared/terrainAssetManifest.js'
import { TerrainCanvasCache } from './terrainCanvasCache.js'
import { organicTerrainCacheLimits } from './iosCanvasBudget.js'

// These functions run during chunk baking, never per entity or simulation tick.
export function terrainHash(x, y, seed = 0) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return (h ^ (h >>> 16)) >>> 0
}

export function normalizeBlobMask(mask) {
  return (mask & 15) |
    ((mask & 3) === 3 ? mask & 16 : 0) |
    ((mask & 6) === 6 ? mask & 32 : 0) |
    ((mask & 12) === 12 ? mask & 64 : 0) |
    ((mask & 9) === 9 ? mask & 128 : 0)
}

export const BLOB_MASKS = [...new Set(Array.from({ length: 256 }, (_, i) => normalizeBlobMask(i)))].sort((a, b) => a - b)
const BLOB_INDEX = new Map(BLOB_MASKS.map((mask, index) => [mask, index]))
export function terrainMask(grid, x, y, type) {
  const matches = (dx, dy) => grid[y + dy]?.[x + dx]?.type === type && !grid[y + dy]?.[x + dx]?.airstripStreet
  return normalizeBlobMask((matches(0, -1) ? 1 : 0) | (matches(1, 0) ? 2 : 0) |
    (matches(0, 1) ? 4 : 0) | (matches(-1, 0) ? 8 : 0) |
    (matches(1, -1) ? 16 : 0) | (matches(1, 1) ? 32 : 0) |
    (matches(-1, 1) ? 64 : 0) | (matches(-1, -1) ? 128 : 0))
}

const DIRECTIONS = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]]
const CORNERS = [137, 19, 38, 76]
const ORIENTATIONS = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
const MACRO_MASKS = new Set([3, 6, 9, 12])
const TERRAIN_TRANSITION_CACHE_LIMIT = 512
const SOT_EDGE_OVERLAP = 1
const SOT_DRAW_OFFSETS = Object.freeze({
  'top-left': Object.freeze({ x: 0, y: 0 }),
  'top-right': Object.freeze({ x: -SOT_EDGE_OVERLAP, y: 0 }),
  'bottom-right': Object.freeze({ x: -SOT_EDGE_OVERLAP, y: -SOT_EDGE_OVERLAP }),
  'bottom-left': Object.freeze({ x: 0, y: -SOT_EDGE_OVERLAP })
})
const ZERO_SOT_DRAW_OFFSET = Object.freeze({ x: 0, y: 0 })
const SHORE_CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]]
const SHORELINE_PATTERN_VARIATIONS = Object.freeze([
  Object.freeze({ primaryU: 2, secondaryU: 5, primaryV: 2, secondaryV: 5 }),
  Object.freeze({ primaryU: 3, secondaryU: 7, primaryV: 2, secondaryV: 5 }),
  Object.freeze({ primaryU: 2, secondaryU: 5, primaryV: 3, secondaryV: 7 }),
  Object.freeze({ primaryU: 3, secondaryU: 5, primaryV: 3, secondaryV: 5 }),
  Object.freeze({ primaryU: 4, secondaryU: 7, primaryV: 2, secondaryV: 7 }),
  Object.freeze({ primaryU: 2, secondaryU: 7, primaryV: 4, secondaryV: 5 })
])

// Each junction belongs to four cells. Both sides of a shared edge therefore
// interpolate exactly the same endpoints, including diagonal-only shoulders.
export function shorelineCornerMask(grid, x, y) {
  let mask = 0
  for (let corner = 0; corner < 4; corner++) {
    const [cx, cy] = SHORE_CORNERS[corner]
    for (let dy = cy - 1; dy <= cy; dy++) for (let dx = cx - 1; dx <= cx; dx++) {
      const tile = grid[y + dy]?.[x + dx]
      if (tile && !tile.airstripStreet && (tile.type === 'land' || tile.type === 'rock')) mask |= 1 << corner
    }
  }
  return mask
}

// IMP-027cac2c840949d78fd217a73e208ee2. Continue the dry tile's
// shared corner weights into the wet half of a mixed shoreline. Only
// chunk baking needs this projection. Uniform banks keep the cheap path.
export function shoreMaterial(grid, x, y, fallback) {
  let weights
  for (let i = 0; i < 4; i++) {
    const [cx, cy] = SHORE_CORNERS[i]
    for (let j = 0; j < 4; j++) {
      const [dx, dy] = SHORE_CORNERS[j]
      const tile = grid[y + cy - dy]?.[x + cx - dx]
      if (!tile || tile.type === 'water' || tile.airstripStreet) continue
      const layers = tile.biomeBlend?.layers
      if (!layers) continue
      weights ||= new Map()
      for (const layer of layers) {
        if (!weights.has(layer.biome)) weights.set(layer.biome, [0, 0, 0, 0])
        weights.get(layer.biome)[i] = layer.cornerWeights[j]
      }
      break
    }
  }
  if (!weights) return fallback
  // Extend the edge normal into water instead of introducing a strip of
  // the fallback biome where the far corners have no land neighbours.
  const entries = [...weights]
  const known = SHORE_CORNERS.map((_, i) => entries.some(([, w]) => w[i]))
  for (let i = 0; i < 4; i++) {
    if (known[i]) continue
    const adjacent = [(i + 1) % 4, (i + 3) % 4].filter(k => known[k])
    if (!adjacent.length) adjacent.push((i + 2) % 4)
    for (const [, w] of entries) w[i] = adjacent.reduce((sum, k) => sum + w[k], 0) / adjacent.length
  }
  const under = [0, 0, 0, 0]
  const layers = entries.map(([biome, cornerWeights]) => {
    const layer = { biome, cornerWeights, underlayWeights: [...under] }
    for (let i = 0; i < 4; i++) under[i] += cornerWeights[i]
    return layer
  })
  return { biome: fallback, layers, key: layers.map(l => l.biome + l.cornerWeights.join(',')).join('/') }
}

function interpolateCornerWeights(weights, u, v) {
  return (weights[0] * (1 - u) + weights[1] * u) * (1 - v) +
    (weights[3] * (1 - u) + weights[2] * u) * v
}

export function biomeTransitionCoverage(cornerWeights, u, v, underlayWeights = null) {
  if (!Array.isArray(cornerWeights) || cornerWeights.length !== 4) return 0
  if (underlayWeights) {
    // Smooth spatial interpolation preserves the partition of unity at every
    // junction. Conditional alpha reconstructs these weights with source-over,
    // even when adjacent tiles contain different subsets of the four materials.
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v)
    const source = interpolateCornerWeights(cornerWeights, su, sv)
    const total = source + interpolateCornerWeights(underlayWeights, su, sv)
    return total > 0 ? source / total : 0
  }
  const top = cornerWeights[0] * (1 - u) + cornerWeights[1] * u
  const bottom = cornerWeights[3] * (1 - u) + cornerWeights[2] * u
  const field = top * (1 - v) + bottom * v
  // Transition tiles are based on the neighboring biome. Their shared region
  // boundary (field 0.5) must therefore remain fully base-colored, while the
  // source material ramps smoothly toward the transition tile's interior.
  const alpha = Math.max(0, Math.min(1, (field - 0.5) * 2))
  return alpha * alpha * (3 - 2 * alpha)
}

export function shorelineCoverage(mask, u, v, featherWidth = 0.2, beachPattern = false) {
  const top = (mask & 1 ? 1 - u : 0) + (mask & 2 ? u : 0)
  const bottom = (mask & 8 ? 1 - u : 0) + (mask & 4 ? u : 0)
  // Sand/water uses the former beach-like biome contour. Both periodic terms
  // are zero at tile endpoints, so neighboring masks still meet without an
  // alpha seam while straight shores gain a clearly irregular silhouette.
  const patternVariant = Number.isInteger(beachPattern) ? beachPattern : beachPattern ? 0 : -1
  const wave = patternVariant >= 0
    ? (() => {
      const variation = SHORELINE_PATTERN_VARIATIONS[patternVariant % SHORELINE_PATTERN_VARIATIONS.length]
      // The envelope makes every variant exactly zero on all four tile
      // edges, allowing neighboring tiles to choose different variants.
      const edgeEnvelope = u * (1 - u) * v * (1 - v)
      return edgeEnvelope * (
        Math.sin(u * Math.PI * variation.primaryU) * 0.52 +
          Math.sin(u * Math.PI * variation.secondaryU) * 0.18 +
          Math.sin(v * Math.PI * variation.primaryV) * 0.52 +
          Math.sin(v * Math.PI * variation.secondaryV) * 0.18
      )
    })()
    : Math.sin(u * Math.PI * 4) * Math.sin(v * Math.PI * 4) *
      u * (1 - u) * v * (1 - v) * 0.6
  const alpha = Math.max(0, Math.min(1, 0.5 + (top * (1 - v) + bottom * v - 0.5 + wave) / featherWidth))
  return alpha * alpha * (3 - 2 * alpha)
}
const PLATEAU_DETAIL_SCALE = 2
const PLATEAU_DETAIL_FREQUENCY = 10
const positiveModulo = (value, divisor) => ((value % divisor) + divisor) % divisor

// Expand only across the exposed side of the corner. The two solid SOT legs
// stay on their owning tile, while the hypotenuse gets one shared pixel of
// overlap with its neighboring transition tile.
export function getSotDrawBounds(sx, sy, size, orientation) {
  const offset = getSotDrawOffset(orientation)
  return { x: sx + offset.x, y: sy + offset.y, size: size + (SOT_DRAW_OFFSETS[orientation] ? SOT_EDGE_OVERLAP : 0) }
}

// Returns shared immutable offsets so visible-tile rendering does not allocate
// a bounds object for every SOT.
export function getSotDrawOffset(orientation) {
  return SOT_DRAW_OFFSETS[orientation] || ZERO_SOT_DRAW_OFFSET
}

export function cliffVariant(x, y, level = 1) {
  // Irregular 256-tile Voronoi regions keep complete cliff systems in one
  // geology far longer than the former square 16x16 palette blocks.
  const regionSize = 256
  const regionX = Math.floor(x / regionSize), regionY = Math.floor(y / regionSize)
  let nearestDistance = Infinity, nearestHash = 0
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const candidateX = regionX + ox, candidateY = regionY + oy
    const hash = terrainHash(candidateX, candidateY, 211)
    const seedX = (candidateX + ((hash & 0xffff) / 0x10000)) * regionSize
    const seedY = (candidateY + (((hash >>> 16) & 0xffff) / 0x10000)) * regionSize
    const distance = (x - seedX) ** 2 + (y - seedY) ** 2
    if (distance < nearestDistance) {
      nearestDistance = distance
      nearestHash = hash
    }
  }
  // A complete geological region uses one exact palette. Terrace levels alter
  // fracture layout through their geometry, not their rock color family.
  return terrainHash(nearestHash, nearestHash >>> 16, level > 0 ? 223 : 227) % CLIFF_VARIANTS
}

function macroRunLength(depth, x, y, level, mask, heightClass) {
  const horizontal = mask === 3 || mask === 12
  if (!MACRO_MASKS.has(mask)) return 0
  // IMP-18cc3a34151f4a6b8861ccb947089972 — desynchronize terrace edges without
  // depending on the chunk origin. Each 11-cell band has two 4s and one 3.
  const along = horizontal ? x : y
  const cross = horizontal ? y : x
  const position = positiveModulo(along, 11)
  const shortSlot = terrainHash(Math.floor(along / 11), cross, mask * 31 + level) % 3
  const first = shortSlot === 0 ? 3 : 4
  const second = shortSlot === 2 ? 8 : 7
  const maxLength = (position < first ? first : position < second ? second : 11) - position
  for (let length = maxLength; length >= 1; length--) {
    let matches = true
    for (let offset = 0; offset < length; offset++) {
      const sampleX = x + (horizontal ? offset : 0)
      const sampleY = y + (horizontal ? 0 : offset)
      const sampleMask = cliffContourMask(depth, sampleX, sampleY, level)
      if (sampleMask !== mask || cliffHeightClass(depth, sampleX, sampleY, level) !== heightClass) {
        matches = false
        break
      }
    }
    if (matches) {
      const rockAt = (sampleX, sampleY) => {
        const localX = sampleX - depth.left, localY = sampleY - depth.top
        return localX >= 0 && localY >= 0 && localX < depth.width && localY < depth.rockDepth.length / depth.width && depth.rockDepth[localY * depth.width + localX] > 0
      }
      for (let offset = 0; offset < length && matches; offset++) {
        const sampleX = x + (horizontal ? offset : 0)
        const sampleY = y + (horizontal ? 0 : offset)
        if (mask === 3) matches = rockAt(sampleX, sampleY) && rockAt(sampleX, sampleY - 1)
        else if (mask === 12) matches = rockAt(sampleX, sampleY + 1) && rockAt(sampleX, sampleY + 2)
        else if (mask === 6) matches = rockAt(sampleX + 1, sampleY) && rockAt(sampleX + 2, sampleY)
        else matches = rockAt(sampleX, sampleY) && rockAt(sampleX - 1, sampleY)
      }
    }
    if (matches) return length
  }
  return 0
}
export function roadFringeMask(grid, x, y) {
  const tile = grid[y]?.[x]
  if (!tile || tile.airstripStreet || !['land', 'water'].includes(tile.type)) return 0
  // A raised deck cannot support an asphalt wedge over open water.
  if (tile.type === 'water' && (tile.bridgeGap || grid[y - 1]?.[x]?.bridge ||
    grid[y + 1]?.[x]?.bridge || grid[y][x - 1]?.bridge || grid[y][x + 1]?.bridge)) return 0
  const mask = terrainMask(grid, x, y, 'street')
  let corners = 0
  for (let i = 0; i < 4; i++) if ((mask & CORNERS[i]) === CORNERS[i]) corners |= 1 << i
  return corners
}
export function roadVisualMask(grid, x, y) {
  let mask = terrainMask(grid, x, y, 'street')
  // An SOT's legs participate in connectivity just like full tile edges.
  const oppositeLegs = [12, 9, 3, 6]
  for (let i = 0; i < 4; i++) {
    const [dx, dy] = DIRECTIONS[i]
    if (roadFringeMask(grid, x + dx, y + dy) & oppositeLegs[i]) mask |= 1 << i
  }
  const added = (mask & 15) & ~terrainMask(grid, x, y, 'street')
  for (const [diagonal, sides] of [[16, 3], [32, 6], [64, 12], [128, 9]]) {
    if ((mask & sides) === sides && (added & sides)) mask |= diagonal
  }
  // A fringe diagonal also supplies solid material at the shared corner.
  const diagonalCorners = [8, 1, 2, 4]
  for (let i = 4; i < 8; i++) {
    const [dx, dy] = DIRECTIONS[i]
    if (roadFringeMask(grid, x + dx, y + dy) & diagonalCorners[i - 4]) mask |= 1 << i
  }
  return normalizeBlobMask(mask)
}
export function cliffConnections(grid, x, y) {
  let mask = 0
  for (let i = 0; i < 8; i++) {
    const [dx, dy] = DIRECTIONS[i]
    if (grid[y + dy]?.[x + dx]?.type === 'rock') mask |= 1 << i
  }
  // Cardinal paths already cover these diagonal joins; avoid crossing ridges.
  for (const [diagonal, sides] of [[16, 3], [32, 6], [64, 12], [128, 9]]) if (mask & sides) mask &= ~diagonal
  return mask
}
export function isCliffChain(grid, x, y) {
  // Bounded two-cell neighborhood distinguishes pairs from chains of 3+.
  for (const [dx, dy] of DIRECTIONS) {
    const nx = x + dx, ny = y + dy
    if (grid[ny]?.[nx]?.type !== 'rock') continue
    for (const [ex, ey] of DIRECTIONS) {
      if (nx + ex === x && ny + ey === y) continue
      if (grid[ny + ey]?.[nx + ex]?.type === 'rock') return true
    }
  }
  return false
}

// Bake the 16 road-fringe variants once at their native logical size.
const ROAD_FRINGE_TILE = 32
const ROAD_FRINGE_DRAW_SIZE = ROAD_FRINGE_TILE + SOT_EDGE_OVERLAP
function prepareRoadFringeAtlas(details) {
  if (!details || !globalThis.document?.createElement) return null
  const canvas = document.createElement('canvas')
  canvas.width = 16 * ROAD_FRINGE_DRAW_SIZE
  canvas.height = ROAD_FRINGE_DRAW_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  for (let index = 0; index < 16; index++) {
    ctx.drawImage(details, index * ROAD_FRINGE_TILE, ROAD_FRINGE_TILE, ROAD_FRINGE_TILE, ROAD_FRINGE_TILE,
      index * ROAD_FRINGE_DRAW_SIZE, 0, ROAD_FRINGE_DRAW_SIZE, ROAD_FRINGE_DRAW_SIZE)
  }
  return canvas
}

export class OrganicTerrain {
  constructor(onReady, textureManager = null, options = {}) {
    this.ready = false
    this.textureManager = textureManager
    this.biomeImages = {}
    const organicCacheLimits = organicTerrainCacheLimits()
    this.biomeBlendMasks = new TerrainCanvasCache(organicCacheLimits)
    this.biomeTransitionTileCache = new TerrainCanvasCache(organicCacheLimits)
    this.biomeSotTileCache = new TerrainCanvasCache(organicCacheLimits)
    this.scratchMaskCanvas = null
    this.scratchCompositeCanvas = null
    this.maskPixels = null
    this.rasterBudgetToken = null
    this.rasterBudget = null
    this.rasterBudgetSize = 0
    this.image = null
    this.details = null
    this.roadFringeAtlas = null
    this.cliffs = null
    this.assetGeneration = 0
    this.assetState = 'idle'
    this.assetError = null
    this.assetProgress = { completed: 0, total: 0 }
    this.assetController = null
    this.assetLoader = options.assetLoader || ((entry, { signal }) =>
      loadPreparedImage(entry.src, { signal, imageFactory: options.imageFactory }))
    this.onReady = typeof onReady === 'function' ? onReady : () => {}
    this.lastAssetOptions = null
    this.readiness = this.prepareAssets()
    // The renderer can consume readiness explicitly during I20. Until then,
    // preserve constructor compatibility without an unhandled rejection.
    this.readiness.catch(() => {})
  }

  getProgress() {
    return { state: this.assetState, ...this.assetProgress }
  }

  cancel(reason = 'Organic terrain preparation cancelled') {
    if (!this.assetController?.signal.aborted) {
      this.assetController?.abort(new globalThis.DOMException(reason, 'AbortError'))
    }
  }

  retry() {
    if (this.assetState !== 'failed') return this.readiness
    this.readiness = this.prepareAssets(this.lastAssetOptions || {})
    this.readiness.catch(() => {})
    return this.readiness
  }

  async prepareAssets({ signal, assets = TERRAIN_ASSET_MANIFEST } = {}) {
    this.cancel('Organic terrain assets superseded')
    const generation = ++this.assetGeneration
    const controller = new globalThis.AbortController()
    this.assetController = controller
    this.lastAssetOptions = { signal, assets }
    const abortFromCaller = () => controller.abort(signal.reason || new globalThis.DOMException('Organic terrain preparation aborted', 'AbortError'))
    signal?.addEventListener?.('abort', abortFromCaller, { once: true })
    if (signal?.aborted) abortFromCaller()
    this.ready = false
    this.assetState = 'preparing'
    this.assetError = null
    this.assetProgress.completed = 0
    this.assetProgress.total = assets.length
    try {
      const decoded = await Promise.all(assets.map(async(entry) => {
        let image
        try {
          image = await this.assetLoader(entry, { signal: controller.signal })
        } catch {
          // Retry only the failed source. A superseded map must stay cancelled.
          controller.signal.throwIfAborted()
          image = await this.assetLoader(entry, { signal: controller.signal })
        }
        controller.signal.throwIfAborted()
        if (generation !== this.assetGeneration) throw new globalThis.DOMException('Organic terrain asset generation is stale', 'AbortError')
        if (!image) throw new Error(`Required organic terrain asset did not decode: ${entry.key}`)
        this.assetProgress.completed++
        return [entry.key, image]
      }))
      controller.signal.throwIfAborted()
      if (generation !== this.assetGeneration) throw new globalThis.DOMException('Organic terrain asset generation is stale', 'AbortError')
      const byKey = new Map(decoded)
      for (const required of TERRAIN_ASSET_MANIFEST) {
        if (!byKey.has(required.key)) throw new Error(`Missing required organic terrain asset: ${required.key}`)
      }
      const biomeImages = { grass: [], soil: [], snow: [], sand: [] }
      for (const [key, image] of decoded) {
        if (key.startsWith('biome:')) biomeImages[key.slice(6)]?.push(image)
      }
      this.image = byKey.get('atlas') || null
      this.details = byKey.get('details') || null
      this.roadFringeAtlas = prepareRoadFringeAtlas(this.details)
      this.cliffs = byKey.get('cliffs') || null
      this.biomeImages = biomeImages
      this.biomeBlendMasks.clear()
      this.biomeTransitionTileCache.clear()
      this.biomeSotTileCache.clear()
      this.ready = true
      this.assetState = 'ready'
      this.onReady()
      return this
    } catch (error) {
      this.ready = false
      this.assetError = error
      this.assetState = controller.signal.aborted || error?.name === 'AbortError' ? 'cancelled' : 'failed'
      throw error
    } finally {
      signal?.removeEventListener?.('abort', abortFromCaller)
    }
  }

  dispose() {
    this.cancel('Organic terrain disposed')
    this.assetGeneration++
    this.ready = false
    this.assetState = 'disposed'
    this.biomeBlendMasks.clear()
    this.biomeTransitionTileCache.clear()
    this.biomeSotTileCache.clear()
    this.biomeImages = {}
    this.image = null
    this.details = null
    this.roadFringeAtlas = null
    this.cliffs = null
    this.maskPixels = null
    if (this.scratchMaskCanvas) this.scratchMaskCanvas.width = this.scratchMaskCanvas.height = 0
    if (this.scratchCompositeCanvas) this.scratchCompositeCanvas.width = this.scratchCompositeCanvas.height = 0
    this.scratchMaskCanvas = null
    this.scratchCompositeCanvas = null
    this.rasterBudgetToken?.release()
    this.rasterBudgetToken = null
    this.rasterBudget = null
  }

  async prepareRasterCaches(size, yieldTask, budget) {
    if (budget && (this.rasterBudget !== budget || this.rasterBudgetSize !== size)) {
      this.biomeBlendMasks.clear()
      this.biomeTransitionTileCache.clear()
      this.biomeSotTileCache.clear()
      this.rasterBudgetToken?.release()
      this.rasterBudgetToken = null
      const bytesPerCanvas = size * size * 4
      const bytes = [this.biomeBlendMasks, this.biomeTransitionTileCache, this.biomeSotTileCache]
        .reduce((total, cache) => total + Math.min(cache.maxEntries, Math.floor(cache.maxBytes / bytesPerCanvas)) * bytesPerCanvas, 0)
      this.rasterBudgetToken = budget.reserve('terrainResident', bytes + bytesPerCanvas)
      this.rasterBudget = budget
      this.rasterBudgetSize = size
    }
    await this.biomeBlendMasks.prepare(size, yieldTask)
    await this.biomeTransitionTileCache.prepare(size, yieldTask)
    await this.biomeSotTileCache.prepare(size, yieldTask)
    const context = this.biomeBlendMasks.spares[0]?.getContext('2d')
    if (context) this.getMaskPixels(context, size)
  }

  resetScratchCanvas(canvas, size) {
    if (!canvas || canvas.width !== size || canvas.height !== size) {
      if (canvas) canvas.width = canvas.height = 0
      canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
    }
    const context = canvas.getContext('2d')
    if (!context || context.isContextLost?.()) return null
    context.setTransform?.(1, 0, 0, 1, 0, 0)
    context.globalAlpha = 1
    context.globalCompositeOperation = 'source-over'
    context.clearRect(0, 0, size, size)
    return { canvas, context }
  }

  paintShorelineMask(context, size, mask, featherWidth = 0.2, beachPattern = false) {
    const pixels = this.getMaskPixels(context, size)
    for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
      pixels.data[(py * size + px) * 4 + 3] = Math.round(255 * shorelineCoverage(
        mask,
        px / (size - 1),
        py / (size - 1),
        featherWidth,
        beachPattern
      ))
    }
    context.putImageData(pixels, 0, 0)
  }

  drawShoreMaterial(ctx, x, y, size, material) {
    if (!material.layers) return this.drawBiome(ctx, x, y, 0, 0, size, material)
    this.drawBiome(ctx, x, y, 0, 0, size, material.layers[0].biome)
    return this.drawBlendLayers(ctx, x, y, 0, 0, size, material.layers)
  }

  drawBiomeShoreUncached(ctx, x, y, sx, sy, size, mask, biome, patternVariant) {
    const maskScratch = this.resetScratchCanvas(this.scratchMaskCanvas, size)
    if (!maskScratch) return false
    this.scratchMaskCanvas = maskScratch.canvas
    this.paintShorelineMask(maskScratch.context, size, mask, 0.2, patternVariant)
    const compositeScratch = this.resetScratchCanvas(this.scratchCompositeCanvas, size)
    if (!compositeScratch) return false
    this.scratchCompositeCanvas = compositeScratch.canvas
    if (this.drawShoreMaterial(compositeScratch.context, x, y, size, biome) === false) return false
    compositeScratch.context.globalCompositeOperation = 'destination-in'
    compositeScratch.context.drawImage(maskScratch.canvas, 0, 0)
    compositeScratch.context.globalCompositeOperation = 'source-over'
    ctx.drawImage(compositeScratch.canvas, sx, sy)
    return true
  }

  acquireRaster(cache, key, size) {
    if (cache.acquire) return cache.acquire(key, size)
    // Compatibility for isolated renderer fixtures using plain Maps.
    if (cache.size >= TERRAIN_TRANSITION_CACHE_LIMIT) {
      const oldest = cache.keys().next().value
      const canvas = cache.get(oldest)
      cache.delete(oldest)
      if (canvas) canvas.width = canvas.height = 0
    }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    return canvas
  }

  getMaskPixels(context, size) {
    if (!this.maskPixels || this.maskPixels.width !== size || this.maskPixels.height !== size) {
      this.maskPixels = context.createImageData(size, size)
    }
    return this.maskPixels
  }

  drawBiome(ctx, x, y, sx, sy, size, biome) {
    const sources = this.biomeImages[biome] || this.biomeImages.grass
    const source = sources?.[terrainHash(x, y, 29) % sources.length]
    if (source?.complete && source.naturalWidth) {
      const sourceSize = source.naturalWidth
      const sourceX = ((x * size) % sourceSize + sourceSize) % sourceSize
      const sourceY = ((y * size) % source.naturalHeight + source.naturalHeight) % source.naturalHeight
      ctx.drawImage(source, sourceX, sourceY, size, size, sx, sy, size, size)
      return
    }

    // The atlas remains a safe fallback while source material images load.
    ctx.drawImage(this.image, (x & 7) * 64 + (terrainHash(x >> 3, y >> 3, 29) % 2) * 512, (y & 7) * 64, 64, 64, sx, sy, size, size)
  }

  getBiomeBlendMask(size, x, y, blend) {
    const directionSteps = 8
    const direction = ((Math.round((((blend.angle || 0) + Math.PI) / (Math.PI * 2)) * directionSteps) % directionSteps) + directionSteps) % directionSteps
    const coverage = Math.max(1, Math.min(8, Math.round(blend.alpha * 8)))
    const angle = (direction / directionSteps) * Math.PI * 2 - Math.PI
    const normalX = Math.cos(angle), normalY = Math.sin(angle)
    const tangentX = -normalY, tangentY = normalX
    const worldTangent = (x * size) * tangentX + (y * size) * tangentY
    const phase = ((Math.round((worldTangent / size) * 2) % 8) + 8) % 8
    const featherPixels = Math.max(1, Math.min(size, Number(blend.featherPixels) || size * 0.2))
    const key = `${size}|${direction}|${coverage}|${phase}|${featherPixels}`
    const cached = this.biomeBlendMasks.get(key)
    if (cached) return cached
    const canvas = this.acquireRaster(this.biomeBlendMasks, key, size)
    const context = canvas?.getContext('2d')
    if (!context) return null
    const pixels = this.getMaskPixels(context, size)
    const threshold = (coverage / 8 - 0.5) * size * 1.35
    for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
      const localX = px + 0.5 - size / 2
      const localY = py + 0.5 - size / 2
      const tangent = localX * tangentX + localY * tangentY
      const continuousTangent = tangent / size + phase / 2
      const wave = Math.sin(continuousTangent * Math.PI * 2) * size * 0.1 + Math.sin(continuousTangent * Math.PI * 5) * size * 0.035
      const distance = localX * normalX + localY * normalY + threshold + wave
      const alpha = Math.max(0, Math.min(1, 0.5 + distance / Math.max(3, featherPixels)))
      pixels.data[(py * size + px) * 4 + 3] = Math.round(alpha * 255)
    }
    context.putImageData(pixels, 0, 0)
    this.biomeBlendMasks.set(key, canvas)
    return canvas
  }

  getBiomeTransitionMask(size, cornerWeights, underlayWeights = null) {
    const key = `biome|${size}|${cornerWeights.join(':')}|${underlayWeights?.join(':') || 'legacy'}`
    let alphaMask = this.biomeBlendMasks.get(key)
    if (alphaMask) return alphaMask
    alphaMask = this.acquireRaster(this.biomeBlendMasks, key, size)
    const context = alphaMask?.getContext('2d')
    if (!context) return null
    const pixels = this.getMaskPixels(context, size)
    for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
      pixels.data[(py * size + px) * 4 + 3] = Math.round(255 * biomeTransitionCoverage(
        cornerWeights,
        px / (size - 1),
        py / (size - 1),
        underlayWeights
      ))
    }
    context.putImageData(pixels, 0, 0)
    this.biomeBlendMasks.set(key, alphaMask)
    return alphaMask
  }

  drawBiomeTransition(ctx, x, y, sx, sy, size, blend) {
    const cornerWeights = Array.isArray(blend.cornerWeights) && blend.cornerWeights.length === 4 ? blend.cornerWeights : null
    const key = `${size}|${x}|${y}|${blend.biome}|${blend.alpha}|${blend.angle}|${blend.featherPixels || 0}|${cornerWeights?.join(':') || 'directional'}|${blend.underlayWeights?.join(':') || 'legacy'}`
    let canvas = this.biomeTransitionTileCache.get(key)
    if (!canvas) {
      const mask = cornerWeights === null
        ? this.getBiomeBlendMask(size, x, y, blend)
        : this.getBiomeTransitionMask(size, cornerWeights, blend.underlayWeights)
      if (!mask) return false
      canvas = this.acquireRaster(this.biomeTransitionTileCache, key, size)
      const blendContext = canvas?.getContext('2d')
      if (!blendContext || blendContext.isContextLost?.()) {
        this.biomeTransitionTileCache.delete(key)
        return false
      }
      this.drawBiome(blendContext, x, y, 0, 0, size, blend.biome)
      blendContext.globalCompositeOperation = 'destination-in'
      blendContext.drawImage(mask, 0, 0)
      blendContext.globalCompositeOperation = 'source-over'
      this.biomeTransitionTileCache.set(key, canvas)
    }
    ctx.drawImage(canvas, sx, sy)
    return true
  }

  getShorelineMask(size, mask, featherWidth = 0.2, beachPattern = false) {
    const variant = Number.isInteger(beachPattern) ? beachPattern : beachPattern ? 0 : -1
    const key = `shore|${size}|${mask}|${featherWidth}|${variant >= 0 ? variant % SHORELINE_PATTERN_VARIATIONS.length : -1}`
    let alphaMask = this.biomeBlendMasks.get(key)
    if (alphaMask) return alphaMask
    alphaMask = this.acquireRaster(this.biomeBlendMasks, key, size)
    const context = alphaMask?.getContext('2d')
    if (!context) return null
    const pixels = this.getMaskPixels(context, size)
    for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
      pixels.data[(py * size + px) * 4 + 3] = Math.round(255 * shorelineCoverage(
        mask,
        px / (size - 1),
        py / (size - 1),
        featherWidth,
        beachPattern
      ))
    }
    context.putImageData(pixels, 0, 0)
    this.biomeBlendMasks.set(key, alphaMask)
    return alphaMask
  }

  drawBiomeShore(ctx, x, y, sx, sy, size, mask, biome) {
    const key = `shore|${size}|${x}|${y}|${mask}|${biome.key || biome}|${biome.biome || biome}`
    const patternVariant = (biome.biome || biome) === 'sand' ? terrainHash(x, y, 157) % SHORELINE_PATTERN_VARIATIONS.length : false
    let canvas = this.biomeTransitionTileCache.get(key)
    if (!canvas) {
      // BUG-fd1b1fff6e614f6686711ab875adace1: retry a missing raster before caching the composite.
      const alphaMask = this.getShorelineMask(size, mask, 0.2, patternVariant)
      if (!alphaMask) {
        return this.drawBiomeShoreUncached(ctx, x, y, sx, sy, size, mask, biome, patternVariant)
      }
      canvas = this.acquireRaster(this.biomeTransitionTileCache, key, size)
      const context = canvas?.getContext('2d')
      if (!context) {
        return this.drawBiomeShoreUncached(ctx, x, y, sx, sy, size, mask, biome, patternVariant)
      }
      if (this.drawShoreMaterial(context, x, y, size, biome) === false) {
        this.biomeTransitionTileCache.delete(key)
        return false
      }
      context.globalCompositeOperation = 'destination-in'
      context.drawImage(alphaMask, 0, 0)
      this.biomeTransitionTileCache.set(key, canvas)
    }
    ctx.drawImage(canvas, sx, sy)
    return true
  }

  drawBiomeSot(ctx, x, y, sx, sy, size, orientation, biome) {
    const corner = ORIENTATIONS.indexOf(orientation)
    if (corner < 0) return
    const key = `${size}|${x}|${y}|${orientation}|${biome}`
    let canvas = this.biomeSotTileCache.get(key)
    if (!canvas) {
      canvas = this.acquireRaster(this.biomeSotTileCache, key, size)
      const sotContext = canvas?.getContext('2d')
      if (!sotContext) return
      this.drawBiome(sotContext, x, y, 0, 0, size, biome)
      sotContext.globalCompositeOperation = 'destination-in'
      const variant = terrainHash(x, y) % 4
      sotContext.drawImage(this.details, (corner * 4 + variant) * 32, 0, 32, 32, 0, 0, size, size)
      sotContext.globalCompositeOperation = 'source-over'
      this.biomeSotTileCache.set(key, canvas)
    }
    const offset = getSotDrawOffset(orientation)
    const drawSize = size + SOT_EDGE_OVERLAP
    ctx.drawImage(canvas, 0, 0, size, size, sx + offset.x, sy + offset.y, drawSize, drawSize)
  }

  drawGrass(ctx, x, y, sx, sy, size, tile = null) {
    const configuredBiome = this.textureManager?.integratedBiomeTag || 'grass'
    const primaryBiome = tile?.biome || (configuredBiome === 'mixed' ? 'grass' : configuredBiome)
    const blend = tile?.biomeBlend
    this.drawBiome(ctx, x, y, sx, sy, size, blend?.layers?.[0]?.biome || primaryBiome)
    if (!blend?.biome || !(blend.alpha > 0)) return
    if (blend.layers) return this.drawBlendLayers(ctx, x, y, sx, sy, size, blend.layers)
    return this.drawBiomeTransition(ctx, x, y, sx, sy, size, blend)
  }

  drawBlendLayers(ctx, x, y, sx, sy, size, layers) {
    for (let i = 1; i < layers.length; i++) {
      if (this.drawBiomeTransition(ctx, x, y, sx, sy, size, layers[i]) === false) return false
    }
    return true
  }

  drawRoad(ctx, grid, x, y, sx, sy, size) {
    const index = BLOB_INDEX.get(roadVisualMask(grid, x, y)) * 4 + terrainHash(x, y) % 4
    ctx.drawImage(this.image, (index % 16) * 80, 512 + Math.floor(index / 16) * 80,
      80, 80, sx - size / 8, sy - size / 8, size * 1.25, size * 1.25)
  }

  drawRoadFringe(ctx, grid, x, y, sx, sy, size, nativeRaster = false) {
    const corners = roadFringeMask(grid, x, y)
    for (let corner = 0; corner < 4; corner++) {
      if (!(corners & (1 << corner))) continue
      const orientation = ORIENTATIONS[corner]
      if (nativeRaster && size === ROAD_FRINGE_TILE && this.roadFringeAtlas) {
        const index = corner * 4 + terrainHash(x, y) % 4
        const offset = getSotDrawOffset(orientation)
        ctx.drawImage(this.roadFringeAtlas, index * ROAD_FRINGE_DRAW_SIZE, 0, ROAD_FRINGE_DRAW_SIZE, ROAD_FRINGE_DRAW_SIZE,
          sx + offset.x, sy + offset.y, ROAD_FRINGE_DRAW_SIZE, ROAD_FRINGE_DRAW_SIZE)
      } else {
        this.drawTriangle(ctx, x, y, sx, sy, size, orientation, 'street')
      }
    }
  }

  drawTriangle(ctx, x, y, sx, sy, size, orientation, type) {
    const corner = ORIENTATIONS.indexOf(orientation)
    if (corner < 0) return
    const variant = terrainHash(x, y) % 4
    const offset = getSotDrawOffset(orientation)
    ctx.drawImage(this.details, (corner * 4 + variant) * 32, type === 'street' ? 32 : 0, 32, 32,
      sx + offset.x, sy + offset.y, size + SOT_EDGE_OVERLAP, size + SOT_EDGE_OVERLAP)
  }

  drawCoast(ctx, grid, x, y, sx, sy, size, sotInfo, sotMask = null) {
    const tile = grid[y][x]
    if (tile.type === 'water') {
      let grass = 0, road = 0
      for (let i = 0; i < 4; i++) {
        const [dx, dy] = DIRECTIONS[i], neighbor = grid[y + dy]?.[x + dx]
        if (!neighbor || neighbor.type === 'water') continue
        const neighborSot = sotMask?.[y + dy]?.[x + dx]
        const corner = ORIENTATIONS.indexOf(neighborSot?.orientation)
        // A water SOT contributes two water edges, despite its land cell type.
        if (neighborSot?.type === 'water' && corner >= 0 && ([12, 9, 3, 6][i] & (1 << corner))) continue
        if (neighbor.type === 'street' && !neighbor.airstripStreet) road |= 1 << i
        else grass |= 1 << i
      }
      if (grass) ctx.drawImage(this.details, grass * 32, 64, 32, 32, sx, sy, size, size)
      if (road) ctx.drawImage(this.details, road * 32, 96, 32, 32, sx, sy, size, size)
      // Existing SOT topology is retained; only its material and edge change.
      if (sotInfo && sotInfo.type !== 'water') this.drawTriangle(ctx, x, y, sx, sy, size, sotInfo.orientation, sotInfo.type)
    } else if (sotInfo?.type === 'water') {
      const corner = ORIENTATIONS.indexOf(sotInfo.orientation)
      if (corner >= 0) ctx.drawImage(this.details, corner * 32, tile.type === 'street' ? 160 : 128, 32, 32, sx, sy, size, size)
    }
  }

  drawDecoration(ctx, grid, x, y, sx, sy, size, sotInfo) {
    const tile = grid[y][x], h = terrainHash(x, y, 91)
    if (tile.type !== 'land' || tile.airstripStreet || tile.ore || tile.seedCrystal || tile.building || sotInfo || h % 19 !== 0) return
    // The fallback details row is green summer vegetation; never on snow.
    if (tile.biome === 'snow' || touchesReliefEdge(grid, x, y)) return
    for (const [dx, dy] of DIRECTIONS) if (grid[y + dy]?.[x + dx]?.type !== 'land') return
    const variant = (h >>> 8) % 12
    ctx.drawImage(this.details, variant * 32, 192, 32, 32, sx, sy, size, size)
  }

  drawCliffs(ctx, grid, startX, startY, endX, endY, offsetX, offsetY, size) {
    if (!this.cliffs?.complete || !this.cliffs.naturalWidth) return false
    const left = Math.max(-1, startX - 4), top = Math.max(-1, startY - 4)
    const right = Math.min(grid[0].length, endX + 4), bottom = Math.min(grid.length, endY + 4)
    const depth = buildCliffDepth(grid, left, top, right + 1, bottom + 1)
    const scale = size / CLIFF_TILE
    // Sparse, deterministic details keep broad plateau tops readable. Draw
    // them before the faces so enlarged artwork belongs to the plateau ground
    // texture and cannot paint over cliff walls.
    ctx.save()
    ctx.beginPath()
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      if (isPlateauTile(depth, x, y)) ctx.rect(x * size - offsetX, y * size - offsetY, size, size)
    }
    ctx.clip()
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      if (!isPlateauTile(depth, x, y) || terrainHash(x, y, 313) % PLATEAU_DETAIL_FREQUENCY !== 0) continue
      ctx.drawImage(this.cliffs, 16 * CLIFF_CELL, (terrainHash(x, y, 317) % CLIFF_VARIANTS) * CLIFF_CELL, CLIFF_CELL, CLIFF_CELL,
        x * size - offsetX - CLIFF_PADDING * scale - (size * (PLATEAU_DETAIL_SCALE - 1)) / 2,
        y * size - offsetY - CLIFF_PADDING * scale - (size * (PLATEAU_DETAIL_SCALE - 1)) / 2,
        CLIFF_CELL * scale * PLATEAU_DETAIL_SCALE, CLIFF_CELL * scale * PLATEAU_DETAIL_SCALE)
    }
    ctx.restore()

    // Faces originate only from plateau topology, while their transparent rim,
    // talus and shadow may cross the tile boundary without rectangular crops.
    // Lowest terrace first, then nested contours. Interiors have no rock sprite.
    for (const level of CLIFF_LEVELS) {
      const macroClaims = new Uint8Array(depth.values.length)
      for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
        const depthIndex = (y - depth.top) * depth.width + x - depth.left
        if (macroClaims?.[depthIndex]) continue
        const mask = cliffContourMask(depth, x, y, level)
        if (!mask || mask === 15) continue
        const variant = cliffVariant(x, y, level)
        const heightClass = cliffHeightClass(depth, x, y, level)
        const macroLength = macroRunLength(depth, x, y, level, mask, heightClass)
        if (macroLength) {
          const rect = cliffMacroRect(mask, macroLength, variant)
          const horizontal = mask === 3 || mask === 12
          const crossScale = heightClass === 2 ? scale : scale * 0.5
          for (let offset = 0; offset < macroLength; offset++) {
            macroClaims[depthIndex + (horizontal ? offset : offset * depth.width)] = 1
          }
          ctx.drawImage(this.cliffs, rect.x, rect.y, rect.width, rect.height,
            horizontal ? (x + .5) * size - offsetX - CLIFF_PADDING * scale : (x + 1) * size - offsetX - (CLIFF_PADDING + CLIFF_TILE) * crossScale,
            horizontal ? (y + 1) * size - offsetY - (CLIFF_PADDING + CLIFF_TILE) * crossScale : (y + .5) * size - offsetY - CLIFF_PADDING * scale,
            horizontal ? rect.width * scale : rect.width * crossScale,
            horizontal ? rect.height * crossScale : rect.height * scale)
          continue
        }
        const rect = heightClass === 2
          ? cliffTallRect(mask, variant)
          : { x: mask * CLIFF_CELL, y: variant * CLIFF_CELL, width: CLIFF_CELL, height: CLIFF_CELL }
        const padding = heightClass === 2 ? CLIFF_TALL_PADDING : CLIFF_PADDING
        ctx.drawImage(this.cliffs, rect.x, rect.y, rect.width, rect.height,
          (x + .5) * size - offsetX - padding * scale,
          (y + .5) * size - offsetY - padding * scale,
          (heightClass === 2 ? CLIFF_TALL_CELL : CLIFF_CELL) * scale,
          (heightClass === 2 ? CLIFF_TALL_CELL : CLIFF_CELL) * scale)
      }
    }
    // Every non-plateau rock remains an ordinary boulder, regardless of whether
    // it belongs to a short pair, a bend, or a thin cardinal chain.
    for (let y = Math.max(0, top); y < bottom; y++) for (let x = Math.max(0, left); x < right; x++) {
      if (grid[y][x].type === 'rock' && !isPlateauTile(depth, x, y)) {
        this.drawBoulder(ctx, x, y, x * size - offsetX, y * size - offsetY, size)
      }
    }
    return true
  }

  drawBoulder(ctx, x, y, sx, sy, size) {
    const variant = terrainHash(x, y, 37) % 6
    ctx.drawImage(this.details, variant * 48, 2304, 48, 48, sx - size / 4, sy - size / 4, size * 1.5, size * 1.5)
  }

  drawRock(ctx, grid, x, y, sx, sy, size) {
    if (isCliffChain(grid, x, y)) {
      let mask = cliffConnections(grid, x, y)
      // Thick barriers read as parallel ledges, not a lattice of cross-junctions.
      if ((mask & 5) === 5) mask = 5
      else if ((mask & 10) === 10) mask = 10
      const variant = terrainHash(x, y, 17) % 2
      ctx.drawImage(this.details, (mask % 16) * 64, 256 + (Math.floor(mask / 16) * 2 + variant) * 64,
        64, 64, sx - size / 2, sy - size / 2, size * 2, size * 2)
    } else {
      this.drawBoulder(ctx, x, y, sx, sy, size)
    }
  }
}

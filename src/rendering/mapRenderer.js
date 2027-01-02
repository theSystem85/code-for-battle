import { isZenModeEnabled } from '../ui/zenMode.js'
import { drawRelief } from './landRelief.js'
import { renderBridges } from './bridgeRenderer.js'
// rendering/mapRenderer.js
import {
  TILE_SIZE,
  TILE_COLORS,
  USE_TEXTURES,
  USE_PROCEDURAL_WATER_RENDERING,
  WATER_EFFECT_TONE,
  WATER_EFFECT_SATURATION,
  WATER_EFFECT_ZOOM,
  WATER_EFFECT_STRENGTH,
  WATER_EFFECT_SPEED,
  CRYSTAL_GLOW_ENABLED,
  MOBILE_CANVAS_PIXEL_RATIO_CAP
} from '../config.js'
import { IOS_MAX_CANVAS_PIXEL_RATIO, IOS_TERRAIN_RESIDENT_BUDGET_BYTES, isIosWebKit, terrainCacheLimits } from './iosCanvasBudget.js'
import { getSotDrawOffset, OrganicTerrain, roadFringeMask, shoreMaterial, shorelineCornerMask } from './organicTerrain.js'
import { getTileDecalSignature, isDecalBlockedTile } from '../game/tileDecals.js'
import { hasFixedOccupancy, hasMovableOccupancy } from '../game/occupancyTags.js'
import { getCanvasLogicalSize } from './renderingUtils.js'
import { RENDER_REVISION_DOMAINS } from './prepared/renderRevisionStore.js'
import {
  createTerrainByteBudget,
  getTerrainRasterBytes,
  TERRAIN_REVISION_HALOS,
  TerrainRevisionState,
  TerrainWarmQueue
} from './prepared/terrainCacheState.js'
import { TrackMarksRenderer } from './trackMarksRenderer.js'
import { CpuWaterPass } from './prepared/cpuWaterPass.js'
import { consumePendingTerrainSync, getMapMutationRevisionStore } from './prepared/mapMutationNotifier.js'
import { PROFILER_SPAN_IDS } from '../performance/profilerIds.js'
import { renderProfiler } from '../performance/renderProfiler.js'
import {
  RENDER_BYTE_BUDGET_OWNERS,
  RENDER_COUNTER_IDS,
  renderDiagnostics
} from '../performance/renderDiagnostics.js'
import {
  createStaticPagePreparationJob,
  StaticPageDependencyIndex
} from './staticPagePreparation.js'
import { SPRITE_TIER_IDS } from './spriteStreamingGeometry.js'
import { CrystalGlowRenderer } from './crystalGlow.js'
import { StaticTerrainPages, staticTerrainPageBytes, STATIC_TERRAIN_PAGE_LIMIT } from './prepared/staticTerrainPages.js'
// FEAT-4876a677595045ad8d7b27d0f6b36866 — opt-in decorative elevation fixture.
// Purely visual; inert unless the terrainElevationTest query parameter is set.
import { drawElevationFixture } from './elevationFixture.js'
import { ShadowOfWarOverlayRenderer } from './shadowOfWarOverlay.js'

const MIN_SOT_CLUSTER_SIZE = 5
const SHORE_SOURCE_OFFSETS = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]

function clampChannel(value) {
  return Math.max(0, Math.min(255, Math.round(value)))
}

function mixColor(colorA, colorB, amount) {
  return colorA.map((channel, index) => channel + (colorB[index] - channel) * amount)
}

function applySaturation(color, saturation) {
  const luma = color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722
  return color.map(channel => luma + (channel - luma) * saturation)
}

function toRgba(color, alpha = 1) {
  return `rgba(${clampChannel(color[0])}, ${clampChannel(color[1])}, ${clampChannel(color[2])}, ${alpha})`
}

function getSotComponentKey(x, y, tileType) {
  return `${tileType}:${x},${y}`
}

function getSotComponentInfo(mapGrid, startX, startY, tileType, analysisCache = null) {
  if (!mapGrid[startY]?.[startX] || mapGrid[startY][startX].type !== tileType) return null

  const cache = analysisCache ?? new Map()
  const cacheKey = getSotComponentKey(startX, startY, tileType)
  if (cache.has(cacheKey)) return cache.get(cacheKey)

  const visited = new Set([`${startX},${startY}`])
  const queue = [[startX, startY]]
  const tiles = []
  const maxY = mapGrid.length - 1
  const maxX = mapGrid[0]?.length - 1
  let enclosed = true

  while (queue.length) {
    const [x, y] = queue.shift()
    tiles.push([x, y])
    if (x === 0 || y === 0 || x === maxX || y === maxY) {
      enclosed = false
    }

    const neighbors = [
      [x, y - 1],
      [x + 1, y],
      [x, y + 1],
      [x - 1, y]
    ]

    for (const [nextX, nextY] of neighbors) {
      const neighbor = mapGrid[nextY]?.[nextX]
      if (!neighbor) {
        enclosed = false
        continue
      }

      if (neighbor.type === tileType) {
        const key = `${nextX},${nextY}`
        if (!visited.has(key)) {
          visited.add(key)
          queue.push([nextX, nextY])
        }
        continue
      }

      if (neighbor.type !== 'water') {
        enclosed = false
      }
    }
  }

  const info = { size: tiles.length, enclosed }
  for (const [x, y] of tiles) {
    cache.set(getSotComponentKey(x, y, tileType), info)
  }

  return info
}

function hasMinimumSotCluster(mapGrid, startX, startY, tileType, analysisCache = null, minSize = MIN_SOT_CLUSTER_SIZE) {
  const info = getSotComponentInfo(mapGrid, startX, startY, tileType, analysisCache)
  return Boolean(info && info.size >= minSize)
}

function isEnclosedSotIsland(mapGrid, startX, startY, tileType, analysisCache = null) {
  const info = getSotComponentInfo(mapGrid, startX, startY, tileType, analysisCache)
  return Boolean(info?.enclosed)
}

function areTilesInSameEnclosedSotComponent(mapGrid, firstX, firstY, secondX, secondY, tileType, analysisCache = null) {
  const firstInfo = getSotComponentInfo(mapGrid, firstX, firstY, tileType, analysisCache)
  const secondInfo = getSotComponentInfo(mapGrid, secondX, secondY, tileType, analysisCache)

  return Boolean(
    firstInfo &&
    secondInfo &&
    firstInfo === secondInfo &&
    firstInfo.enclosed &&
    firstInfo.size >= MIN_SOT_CLUSTER_SIZE
  )
}

function matchesInverseSotComponentPattern(mapGrid, waterX, waterY, tileType, positions, analysisCache = null) {
  const candidateTiles = positions.filter(([x, y]) => mapGrid[y]?.[x]?.type === tileType)
  if (candidateTiles.length < 2) return false

  const [firstTile, ...restTiles] = candidateTiles
  return restTiles.some(([x, y]) =>
    areTilesInSameEnclosedSotComponent(mapGrid, firstTile[0], firstTile[1], x, y, tileType, analysisCache)
  )
}

function hasSolidSotInterior(top, right, bottom, left, orientation, tileType) {
  switch (orientation) {
    case 'top-left':
      return right?.type === tileType && bottom?.type === tileType
    case 'top-right':
      return left?.type === tileType && bottom?.type === tileType
    case 'bottom-left':
      return top?.type === tileType && right?.type === tileType
    case 'bottom-right':
      return top?.type === tileType && left?.type === tileType
    default:
      return false
  }
}

function canApplySotCorner(mapGrid, x, y, tileType, orientation, top, right, bottom, left, analysisCache = null) {
  return hasMinimumSotCluster(mapGrid, x, y, tileType, analysisCache) &&
    hasSolidSotInterior(top, right, bottom, left, orientation, tileType)
}

function getInverseSotInfo(mapGrid, x, y, tileType, top, right, bottom, left, analysisCache = null) {
  if (tileType !== 'water') return null

  const candidates = ['street', 'land']
  for (const candidateType of candidates) {
    if (
      matchesInverseSotComponentPattern(
        mapGrid,
        x,
        y,
        candidateType,
        [[x, y - 1], [x - 1, y], [x - 1, y - 1]],
        analysisCache
      )
    ) {
      return { orientation: 'top-left', type: candidateType }
    }
    if (
      matchesInverseSotComponentPattern(
        mapGrid,
        x,
        y,
        candidateType,
        [[x, y - 1], [x + 1, y], [x + 1, y - 1]],
        analysisCache
      )
    ) {
      return { orientation: 'top-right', type: candidateType }
    }
    if (
      matchesInverseSotComponentPattern(
        mapGrid,
        x,
        y,
        candidateType,
        [[x, y + 1], [x - 1, y], [x - 1, y + 1]],
        analysisCache
      )
    ) {
      return { orientation: 'bottom-left', type: candidateType }
    }
    if (
      matchesInverseSotComponentPattern(
        mapGrid,
        x,
        y,
        candidateType,
        [[x, y + 1], [x + 1, y], [x + 1, y + 1]],
        analysisCache
      )
    ) {
      return { orientation: 'bottom-right', type: candidateType }
    }
  }

  return null
}

export class MapRenderer {
  constructor(textureManager) {
    this.navalOccupancyOverlay = new Set()
    this.textureManager = textureManager
    this.decalSpriteCache = new WeakMap()
    this.trackMarksRenderer = new TrackMarksRenderer()
    this.shadowOfWarOverlay = new ShadowOfWarOverlayRenderer()
    this.crystalGlowRenderer = new CrystalGlowRenderer()
    this.resourceSpriteCache = new WeakMap()
    this.crystalGlowTime = 0
    this.oilForegroundPages = []
    this.captureOilForeground = false
    this.createGlowCanvas = (width, height) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      return canvas
    }
    this.mobileMemoryProfile = Boolean(
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
      (typeof document !== 'undefined' && document.body?.classList.contains('is-touch'))
    )
    this.chunkSize = 16
    this.chunkPadding = 2
    this.maxCachedChunks = this.mobileMemoryProfile ? 56 : 48
    this.maxChunkWarmQueue = this.mobileMemoryProfile ? 40 : 96
    const maximumChunkPixels = this.chunkSize * TILE_SIZE + this.chunkPadding * 2 + 1
    const iosCanvasBudget = isIosWebKit()
    this.verifyTerrainSnapshots = iosCanvasBudget
    this.staticTerrainPageLimit = iosCanvasBudget ? IOS_TERRAIN_RESIDENT_BUDGET_BYTES : STATIC_TERRAIN_PAGE_LIMIT
    const terrainLimits = terrainCacheLimits({
      logicalChunkPixels: maximumChunkPixels,
      density: iosCanvasBudget
        ? Math.min(MOBILE_CANVAS_PIXEL_RATIO_CAP, IOS_MAX_CANVAS_PIXEL_RATIO)
        : 1,
      maxCachedChunks: this.maxCachedChunks,
      ios: iosCanvasBudget
    })
    this.maxCachedChunks = terrainLimits.maxCachedChunks
    this.chunkCache = new Map()
    this.chunkCanvasStats = { created: 0, reused: 0 }
    this.rasterBakeCount = 0
    this.recycledRaster = { canvas: null, ctx: null, token: null, bytes: 0 }
    this.preparedPages = null
    this.preparationSequence = 0
    this.chunkWarmQueue = new TerrainWarmQueue({
      maxEntries: this.maxChunkWarmQueue,
      maxJobAgeMs: 500
    })
    this.terrainRevisions = new TerrainRevisionState({ chunkSize: this.chunkSize })
    this.terrainByteBudget = createTerrainByteBudget({
      residentBytes: terrainLimits.residentBytes,
      stagingBytes: terrainLimits.stagingBytes
    })
    this.chunkWarmScheduled = false
    this.chunkWarmGeneration = 0
    this.chunkUseCounter = 0
    this.chunkWarmQueueCounter = 0
    this.pageDependencies = new StaticPageDependencyIndex()
    this.decorativePageDependencies = new StaticPageDependencyIndex()
    this.collectingPageAssets = null
    this.terrainSpriteTier = SPRITE_TIER_IDS.FINAL
    this.densityGeneration = 0
    this.idleChunksWarmedSinceLastFrame = 0
    this.pendingTopologyReconstructions = 0
    this.deferChunkWarmUntil = 0
    this.cachedUseTexture = null
    this.cachedMapWidth = 0
    this.cachedMapHeight = 0
    this.canUseOffscreen = typeof document !== 'undefined' && typeof document.createElement === 'function'
    this.frameChunkStats = this.createEmptyChunkStats()
    this.lastFrameChunkStats = this.createEmptyChunkStats()
    this.chunkStatKeys = Object.keys(this.frameChunkStats)
    this.activeChunkKeys = new Set()
    this.emptyActiveChunkKeys = new Set()
    this.chunkOptions = {
      skipWaterBase: false,
      skipWaterSot: false
    }
    this.chunkUpdateOptions = {
      skipWaterBase: false,
      skipWaterSot: false,
      precomputedState: null,
      countHit: true,
      countMiss: true
    }
    this.warmUpdateOptions = {
      skipWaterBase: false,
      skipWaterSot: false,
      precomputedState: null,
      countHit: false,
      countMiss: false
    }
    this.scrollDelta = { x: 0, y: 0 }
    this.lastScrollOffset = { x: 0, y: 0 }
    this.hasLastScrollOffset = false
    // Decorative art is deliberately kept out of the synchronous terrain page.
    // Visible pages advance only inside browser-reported idle capacity. Completed
    // pages remain drawable while the camera moves; scroll pressure must never
    // turn already-published artwork off again.
    this.decorativeWarmQueue = new Map()
    this.maxDecorativeWarmQueue = 12
    this.decorativeWarmScheduled = false
    this.decorativeIdleHeadroomMs = 2
    this.decorativeCameraMoving = false
    // Still-camera fallback budget when the browser reports no idle headroom
    // (or no requestIdleCallback). Bounded so a frame is never held long.
    this.decorativeStillBudgetMs = 3
    this.decorativeIdleTimeoutMs = 120
    this.decorativeFadeMs = 180
    this.warmDiscoveryState = {
      startChunkX: -1,
      startChunkY: -1,
      endChunkX: -1,
      endChunkY: -1,
      directionX: 0,
      directionY: 0,
      mutationGeneration: -1,
      mapGeneration: -1
    }
    this.prewarmedState = {
      mapGeneration: -1,
      mutationGeneration: -1,
      useTexture: null,
      integratedSignature: null,
      sotMaskVersion: -1,
      skipWaterBase: null,
      skipWaterSot: null
    }
    // Precomputed SOT (Smoothening Overlay Texture) mask for performance optimization
    // sotMask[y][x] = { orientation: 'top-left'|'top-right'|'bottom-left'|'bottom-right', type: 'street'|'water' } or null
    this.sotMask = null
    this.sotMaskVersion = 0
    this.waterTopologyRevision = 0
    this.lastWaterChange = null
    this.organicTerrain = new OrganicTerrain(() => this.invalidateAllChunks(), textureManager)
    this.integratedBiomeBlendCanvas = null
    this.integratedBiomeBlendContext = null
    this.cpuWaterPass = new CpuWaterPass()
    this.appliedMutationEpoch = 0
  }

  createEmptyChunkStats() {
    return {
      chunksDrawn: 0,
      chunkHits: 0,
      chunkMisses: 0,
      chunkRedraws: 0,
      chunksPrewarmed: 0,
      chunksEvicted: 0,
      chunksQueued: 0,
      chunksWarmed: 0,
      chunkFallbacks: 0,
      chunkCacheSize: 0,
      chunkWarmQueueSize: 0,
      directTilePasses: 0,
      chunkSignatureCalls: 0,
      topologyReconstructions: 0,
      warmBacklog: 0,
      warmMaxJobAgeMs: 0,
      warmExpiredJobs: 0,
      warmCancelledJobs: 0,
      preparedTerrainBytes: 0,
      preparedTerrainPages: 0,
      organicRasterBytes: 0,
      liveCacheCanvasCount: 0,
      liveCacheCanvasPixels: 0,
      totalRasterBakes: 0,
      terrainResidentBytes: 0,
      terrainStagingBytes: 0
    }
  }

  resetFrameChunkStats() {
    const stats = this.frameChunkStats
    for (const key of this.chunkStatKeys) stats[key] = 0
    stats.chunksWarmed = this.idleChunksWarmedSinceLastFrame
    stats.topologyReconstructions = this.pendingTopologyReconstructions
    this.idleChunksWarmedSinceLastFrame = 0
    this.pendingTopologyReconstructions = 0
  }

  getLastFrameChunkStats() {
    return { ...this.lastFrameChunkStats }
  }

  getStreetNeighborState(mapGrid, x, y) {
    const isStreetTile = (tileX, tileY) => mapGrid[tileY]?.[tileX]?.type === 'street'
    return {
      top: isStreetTile(x, y - 1),
      right: isStreetTile(x + 1, y),
      bottom: isStreetTile(x, y + 1),
      left: isStreetTile(x - 1, y),
      topLeft: isStreetTile(x - 1, y - 1),
      topRight: isStreetTile(x + 1, y - 1),
      bottomLeft: isStreetTile(x - 1, y + 1),
      bottomRight: isStreetTile(x + 1, y + 1)
    }
  }

  isFullStreetRenderTile(mapGrid, x, y) {
    if (mapGrid[y]?.[x]?.type !== 'street') return false
    const neighbors = this.getStreetNeighborState(mapGrid, x, y)
    return (neighbors.top && neighbors.left && neighbors.topLeft)
      || (neighbors.top && neighbors.right && neighbors.topRight)
      || (neighbors.bottom && neighbors.left && neighbors.bottomLeft)
      || (neighbors.bottom && neighbors.right && neighbors.bottomRight)
  }

  computeFullStreetSOTForTile(mapGrid, x, y, top, right, bottom, left) {
    if (top?.type === 'street' && left?.type === 'street' &&
      this.isFullStreetRenderTile(mapGrid, x, y - 1) &&
      this.isFullStreetRenderTile(mapGrid, x - 1, y)) {
      return { orientation: 'top-left', type: 'street' }
    }
    if (top?.type === 'street' && right?.type === 'street' &&
      this.isFullStreetRenderTile(mapGrid, x, y - 1) &&
      this.isFullStreetRenderTile(mapGrid, x + 1, y)) {
      return { orientation: 'top-right', type: 'street' }
    }
    if (bottom?.type === 'street' && left?.type === 'street' &&
      this.isFullStreetRenderTile(mapGrid, x, y + 1) &&
      this.isFullStreetRenderTile(mapGrid, x - 1, y)) {
      return { orientation: 'bottom-left', type: 'street' }
    }
    if (bottom?.type === 'street' && right?.type === 'street' &&
      this.isFullStreetRenderTile(mapGrid, x, y + 1) &&
      this.isFullStreetRenderTile(mapGrid, x + 1, y)) {
      return { orientation: 'bottom-right', type: 'street' }
    }
    return null
  }

  isStreetWaterTransitionTile(mapGrid, x, y) {
    if (mapGrid?.[y]?.[x]?.type !== 'street' || mapGrid[y][x].airstripStreet) return false
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dy) && mapGrid[y + dy]?.[x + dx]?.type === 'water') return true
      }
    }
    return false
  }

  /**
   * Compute the SOT (Smoothening Overlay Texture) mask for the entire map.
   * This should be called once when the map is loaded and when tile types change.
   * @param {Array} mapGrid - The map grid
   */
  computeSOTMask(mapGrid) {
    const profilerToken = renderProfiler.startSpan(PROFILER_SPAN_IDS.CHUNK_REBUILD)
    if (!mapGrid || !mapGrid.length || !mapGrid[0]?.length) {
      this.sotMask = null
      renderProfiler.endSpan(profilerToken)
      return
    }

    const mapHeight = mapGrid.length
    const mapWidth = mapGrid[0].length

    const analysisCache = new Map()

    // Initialize mask array
    this.sotMask = Array.from({ length: mapHeight })
    for (let y = 0; y < mapHeight; y++) {
      this.sotMask[y] = Array.from({ length: mapWidth }, () => null)
    }

    // Compute SOT for each terrain tile that can either receive an outer corner overlay
    // or host an inverse inner-terrain corner when water surrounds an island.
    for (let y = 0; y < mapHeight; y++) {
      for (let x = 0; x < mapWidth; x++) {
        const tile = mapGrid[y][x]
        if (tile.type !== 'land' && tile.type !== 'street' && tile.type !== 'water') continue

        const sotInfo = this.computeSOTForTile(mapGrid, x, y, mapWidth, mapHeight, tile.type, analysisCache)
        if (sotInfo) {
          this.sotMask[y][x] = sotInfo
        }
      }
    }

    this.sotMaskVersion++
    this.waterTopologyRevision++
    this.lastWaterChange = null
    this.frameChunkStats.topologyReconstructions++
    renderProfiler.endSpan(profilerToken)
  }

  /**
   * Compute SOT info for a single tile
   * @param {Array} mapGrid - The map grid
   * @param {number} x - Tile X coordinate
   * @param {number} y - Tile Y coordinate
   * @param {number} mapWidth - Map width in tiles
   * @param {number} mapHeight - Map height in tiles
   * @param {string} tileType - The type of the current tile ('land' or 'street')
   * @returns {Object|null} SOT info { orientation, type } or null
   */
  computeSOTForTile(mapGrid, x, y, mapWidth, mapHeight, tileType = 'land', analysisCache = null) {
    const top = y > 0 ? mapGrid[y - 1][x] : null
    const left = x > 0 ? mapGrid[y][x - 1] : null
    const bottom = y < mapHeight - 1 ? mapGrid[y + 1][x] : null
    const right = x < mapWidth - 1 ? mapGrid[y][x + 1] : null
    const isEnclosedIsland = (tileType === 'land' || tileType === 'street') &&
      isEnclosedSotIsland(mapGrid, x, y, tileType, analysisCache)

    const inverseSotInfo = getInverseSotInfo(mapGrid, x, y, tileType, top, right, bottom, left, analysisCache)
    if (inverseSotInfo) {
      return inverseSotInfo
    }

    if (tileType === 'street') {
      return null
    }

    const isLandLike = tile => tile && (tile.type === 'land' || tile.type === 'street' || tile.type === 'rock')

    // Only draw asphalt over water when both legs connect through the diagonal.
    if (tileType === 'water') {
      const fringe = roadFringeMask(mapGrid, x, y)
      if (fringe & 1) return { orientation: 'top-left', type: 'street' }
      if (fringe & 2) return { orientation: 'top-right', type: 'street' }
      if (fringe & 4) return { orientation: 'bottom-right', type: 'street' }
      if (fringe & 8) return { orientation: 'bottom-left', type: 'street' }

      if ((top?.type === 'rock' || left?.type === 'rock') && isLandLike(top) && isLandLike(left)) {
        return canApplySotCorner(mapGrid, x, y, tileType, 'top-left', top, right, bottom, left, analysisCache)
          ? { orientation: 'top-left', type: 'land' }
          : null
      }
      if ((top?.type === 'rock' || right?.type === 'rock') && isLandLike(top) && isLandLike(right)) {
        return canApplySotCorner(mapGrid, x, y, tileType, 'top-right', top, right, bottom, left, analysisCache)
          ? { orientation: 'top-right', type: 'land' }
          : null
      }
      if ((bottom?.type === 'rock' || left?.type === 'rock') && isLandLike(bottom) && isLandLike(left)) {
        return canApplySotCorner(mapGrid, x, y, tileType, 'bottom-left', top, right, bottom, left, analysisCache)
          ? { orientation: 'bottom-left', type: 'land' }
          : null
      }
      if ((bottom?.type === 'rock' || right?.type === 'rock') && isLandLike(bottom) && isLandLike(right)) {
        return canApplySotCorner(mapGrid, x, y, tileType, 'bottom-right', top, right, bottom, left, analysisCache)
          ? { orientation: 'bottom-right', type: 'land' }
          : null
      }
    }

    if (tileType === 'land') {
      const streetSotInfo = this.computeFullStreetSOTForTile(mapGrid, x, y, top, right, bottom, left)
      if (streetSotInfo) return streetSotInfo
    }

    // Check water corners (for both land and street tiles)
    if (!isEnclosedIsland && top && left && top.type === 'water' && left.type === 'water') {
      return canApplySotCorner(mapGrid, x, y, tileType, 'top-left', top, right, bottom, left, analysisCache)
        ? { orientation: 'top-left', type: 'water' }
        : null
    }
    if (!isEnclosedIsland && top && right && top.type === 'water' && right.type === 'water') {
      return canApplySotCorner(mapGrid, x, y, tileType, 'top-right', top, right, bottom, left, analysisCache)
        ? { orientation: 'top-right', type: 'water' }
        : null
    }
    if (!isEnclosedIsland && bottom && left && bottom.type === 'water' && left.type === 'water') {
      return canApplySotCorner(mapGrid, x, y, tileType, 'bottom-left', top, right, bottom, left, analysisCache)
        ? { orientation: 'bottom-left', type: 'water' }
        : null
    }
    if (!isEnclosedIsland && bottom && right && bottom.type === 'water' && right.type === 'water') {
      return canApplySotCorner(mapGrid, x, y, tileType, 'bottom-right', top, right, bottom, left, analysisCache)
        ? { orientation: 'bottom-right', type: 'water' }
        : null
    }

    return null
  }

  /**
   * Update SOT mask for a single tile and its neighbors when a tile mutation occurs.
   * This is more efficient than recomputing the entire mask.
   * @param {Array} mapGrid - The map grid
   * @param {number} tileX - The X coordinate of the changed tile
   * @param {number} tileY - The Y coordinate of the changed tile
   */
  updateSOTMaskForTile(mapGrid, tileX, tileY) {
    if (!mapGrid || !mapGrid.length || tileX < 0 || tileY < 0) return
    const bounds = { left: tileX, top: tileY, right: tileX + 1, bottom: tileY + 1 }
    this.notifyTerrainMutation(mapGrid, RENDER_REVISION_DOMAINS.TOPOLOGY, bounds, bounds)
  }

  updateSOTMaskInBounds(mapGrid, bounds) {
    if (!bounds) return
    if (!this.sotMask) {
      this.computeSOTMask(mapGrid)
      return
    }
    const profilerToken = renderProfiler.startSpan(PROFILER_SPAN_IDS.CHUNK_REBUILD)
    const mapHeight = mapGrid.length
    const mapWidth = mapGrid[0]?.length || 0
    const analysisCache = new Map()
    for (let y = bounds.top; y < bounds.bottom; y++) {
      for (let x = bounds.left; x < bounds.right; x++) {
        const tile = mapGrid[y]?.[x]
        if (tile && (tile.type === 'land' || tile.type === 'street' || tile.type === 'water')) {
          this.sotMask[y][x] = this.computeSOTForTile(
            mapGrid,
            x,
            y,
            mapWidth,
            mapHeight,
            tile.type,
            analysisCache
          )
        } else if (this.sotMask[y]) {
          this.sotMask[y][x] = null
        }
      }
    }
    // Bounded edits update retained water independently of the global
    // terrain version, which would otherwise evict every cached chunk.
    this.waterTopologyRevision++
    this.lastWaterChange = [bounds]
    this.pendingTopologyReconstructions++
    renderProfiler.endSpan(profilerToken)
  }

  notifyTerrainMutation(mapGrid, domain, oldBounds, newBounds = oldBounds) {
    const halo = TERRAIN_REVISION_HALOS[domain]
    const bounds = this.terrainRevisions.invalidate(mapGrid, domain, oldBounds, newBounds, halo)
    if (!bounds) return
    this.prewarmedState.mutationGeneration = -1
    this.cancelChunkWarmQueue()
    if (domain === RENDER_REVISION_DOMAINS.TOPOLOGY) {
      this.updateSOTMaskInBounds(mapGrid, bounds)
    }
  }

  notifySpriteTierPublication(publication) {
    if (!publication?.spriteId) return 0
    const basePageKeys = this.pageDependencies.publishAssetTier(
      publication.spriteId,
      publication.tier,
      publication.revision
    )
    const decorativePageKeys = this.decorativePageDependencies.publishAssetTier(
      publication.spriteId,
      publication.tier,
      publication.revision
    )
    const mapGrid = this.terrainRevisions.mapGrid
    if (!mapGrid) return 0
    let invalidated = 0
    for (const pageKey of basePageKeys) {
      const chunk = this.chunkCache.get(pageKey) || this.preparedPages?.pages.get(pageKey)
      if (!chunk) continue
      const bounds = { left: chunk.startX, top: chunk.startY, right: chunk.endX, bottom: chunk.endY }
      this.terrainRevisions.invalidate(mapGrid, RENDER_REVISION_DOMAINS.ASSET, bounds, bounds, 0)
      invalidated++
    }
    for (const pageKey of decorativePageKeys) {
      const chunk = this.chunkCache.get(pageKey)
      if (!chunk) continue
      chunk.decorativeAssetRevision = (chunk.decorativeAssetRevision || 0) + 1
      this.discardDecorativePreparation(this.decorativeWarmQueue.get(pageKey))
      invalidated++
    }
    return invalidated
  }

  attachMutationStore(mapGrid) {
    const shared = getMapMutationRevisionStore()
    if (!shared) {
      this.terrainRevisions.ensureMap(mapGrid)
      return this.terrainRevisions.store
    }
    const sync = consumePendingTerrainSync()
    this.terrainRevisions.attachStore(sync.store || shared, mapGrid)
    if (sync.mutationEpoch !== this.appliedMutationEpoch) {
      this.appliedMutationEpoch = sync.mutationEpoch
      this.prewarmedState.mutationGeneration = -1
      this.cancelChunkWarmQueue()
      if (sync.topologyBounds) this.updateSOTMaskInBounds(mapGrid, {
        left: Math.max(0, Math.floor(sync.topologyBounds.left)),
        top: Math.max(0, Math.floor(sync.topologyBounds.top)),
        right: Math.min(mapGrid[0]?.length || 0, Math.ceil(sync.topologyBounds.right)),
        bottom: Math.min(mapGrid.length, Math.ceil(sync.topologyBounds.bottom))
      })
    }
    return this.terrainRevisions.store
  }

  invalidateAllChunks() {
    this.preparationSequence++
    this.preparedPages?.close()
    this.preparedPages = null
    for (const chunk of this.chunkCache.values()) this.releaseChunkResources(chunk)
    this.chunkCache.clear()
    this.pageDependencies.clear()
    this.decorativePageDependencies.clear()
    this.chunkWarmQueue.clear()
    this.chunkWarmGeneration++
    this.prewarmedState.mapGeneration = -1
    this.chunkUseCounter = 0
    this.terrainRevisions.dispose()
    this.hasLastScrollOffset = false
    this.warmDiscoveryState.mapGeneration = -1
    // Also invalidate SOT mask since map dimensions may have changed
    this.sotMask = null
  }

  markTileDirty(tileX, tileY) {
    const mapGrid = this.terrainRevisions.mapGrid
    if (!mapGrid || tileX < 0 || tileY < 0) return
    const bounds = { left: tileX, top: tileY, right: tileX + 1, bottom: tileY + 1 }
    this.notifyTerrainMutation(mapGrid, RENDER_REVISION_DOMAINS.TOPOLOGY, bounds, bounds)
    this.terrainRevisions.invalidate(mapGrid, RENDER_REVISION_DOMAINS.SURFACE, bounds, bounds)
    this.terrainRevisions.invalidate(mapGrid, RENDER_REVISION_DOMAINS.RESOURCE, bounds, bounds)
    this.terrainRevisions.invalidate(mapGrid, RENDER_REVISION_DOMAINS.DECAL, bounds, bounds)
  }

  getChunkKey(chunkX, chunkY) {
    return `${chunkX},${chunkY}`
  }

  ensureCacheValidity(mapGrid, useTexture) {
    const mapHeight = mapGrid.length
    const mapWidth = mapGrid[0]?.length || 0
    const mapChanged = this.terrainRevisions.mapGrid && this.terrainRevisions.mapGrid !== mapGrid
    if (
      mapChanged ||
      mapWidth !== this.cachedMapWidth ||
      mapHeight !== this.cachedMapHeight ||
      this.cachedUseTexture !== useTexture
    ) {
      this.invalidateAllChunks()
    }
    this.cachedMapWidth = mapWidth
    this.cachedMapHeight = mapHeight
    this.cachedUseTexture = useTexture
    this.attachMutationStore(mapGrid)
  }

  getChunkRenderCacheKey(mapGrid, useTexture, options = {}) {
    const mapHeight = mapGrid.length
    const mapWidth = mapGrid[0]?.length || 0
    const { skipWaterBase = false, skipWaterSot = false } = options
    return `${mapWidth}x${mapHeight}|${useTexture ? 'tex' : 'flat'}|` +
      `${this.textureManager.integratedRenderSignature || 'none'}|` +
      `${USE_PROCEDURAL_WATER_RENDERING ? 'proc-water' : 'classic-water'}|` +
      `${WATER_EFFECT_TONE}|${WATER_EFFECT_SATURATION}|${WATER_EFFECT_ZOOM}|` +
      `${this.sotMaskVersion}|${skipWaterBase ? 'skip-water-base' : 'draw-water-base'}|` +
      `${skipWaterSot ? 'skip-water-sot' : 'draw-water-sot'}`
  }

  prewarmStaticChunks(mapGrid, useTexture, currentWaterFrame, options = {}) {
    const { skipWaterBase = false, skipWaterSot = false } = options
    if (!this.canUseOffscreen || !skipWaterBase || !skipWaterSot) return

    const mapHeight = mapGrid.length
    const mapWidth = mapGrid[0]?.length || 0
    const chunkColumns = Math.ceil(mapWidth / this.chunkSize)
    const chunkRows = Math.ceil(mapHeight / this.chunkSize)
    const totalChunks = chunkColumns * chunkRows
    const maxPrewarmChunks = Math.min(24, this.maxCachedChunks)
    if (!totalChunks || totalChunks > maxPrewarmChunks) return

    const prewarmed = this.prewarmedState
    if (
      prewarmed.mapGeneration === this.terrainRevisions.mapGeneration &&
      prewarmed.mutationGeneration === this.terrainRevisions.mutationGeneration &&
      prewarmed.useTexture === useTexture &&
      prewarmed.integratedSignature === this.textureManager.integratedRenderSignature &&
      prewarmed.sotMaskVersion === this.sotMaskVersion &&
      prewarmed.skipWaterBase === skipWaterBase &&
      prewarmed.skipWaterSot === skipWaterSot
    ) {
      return
    }

    for (let chunkY = 0; chunkY < chunkRows; chunkY++) {
      const chunkStartY = chunkY * this.chunkSize
      const chunkEndY = Math.min(mapHeight, chunkStartY + this.chunkSize)
      for (let chunkX = 0; chunkX < chunkColumns; chunkX++) {
        const chunkStartX = chunkX * this.chunkSize
        const chunkEndX = Math.min(mapWidth, chunkStartX + this.chunkSize)
        const chunk = this.getOrCreateChunk(chunkX, chunkY, chunkStartX, chunkStartY, chunkEndX, chunkEndY)
        const didRender = this.updateChunkCache(chunk, mapGrid, useTexture, currentWaterFrame, { skipWaterBase, skipWaterSot })
        if (didRender) {
          this.frameChunkStats.chunksPrewarmed++
        }
      }
    }

    prewarmed.mapGeneration = this.terrainRevisions.mapGeneration
    prewarmed.mutationGeneration = this.terrainRevisions.mutationGeneration
    prewarmed.useTexture = useTexture
    prewarmed.integratedSignature = this.textureManager.integratedRenderSignature
    prewarmed.sotMaskVersion = this.sotMaskVersion
    prewarmed.skipWaterBase = skipWaterBase
    prewarmed.skipWaterSot = skipWaterSot
  }

  recycleChunkRaster(width, height) {
    const transfer = this.recycledRaster
    transfer.canvas = transfer.ctx = transfer.token = null
    transfer.bytes = 0
    let candidate = null
    for (const chunk of this.chunkCache.values()) {
      if (this.activeChunkKeys.has(chunk.key) || chunk.preparedRaster || chunk.contextLost ||
          !chunk.canvas || chunk.canvas.width !== width || chunk.canvas.height !== height) continue
      if (!candidate || chunk.lastUsedAt < candidate.lastUsedAt) candidate = chunk
    }
    if (!candidate) return transfer
    transfer.canvas = candidate.canvas
    transfer.ctx = candidate.ctx
    transfer.token = candidate.residentToken
    transfer.bytes = candidate.residentBytes
    candidate.canvas.removeEventListener?.('contextlost', candidate.onContextLost)
    candidate.canvas.removeEventListener?.('contextrestored', candidate.onContextRestored)
    candidate.canvas = candidate.ctx = candidate.residentToken = null
    candidate.residentBytes = 0
    this.releaseChunkResources(candidate)
    this.chunkCache.delete(candidate.key)
    this.frameChunkStats.chunksEvicted++
    renderDiagnostics.addCounter(RENDER_COUNTER_IDS.EVICTIONS)
    this.prewarmedState.mapGeneration = -1
    this.chunkCanvasStats.reused++
    return transfer
  }

  createChunk(chunkX, chunkY, startX, startY, endX, endY, allowRecycle = false) {
    const key = this.getChunkKey(chunkX, chunkY)
    const recycle = allowRecycle && this.chunkCache.size >= this.maxCachedChunks
      ? this.recycleChunkRaster((endX - startX) * TILE_SIZE + this.chunkPadding * 2 + 1,
        (endY - startY) * TILE_SIZE + this.chunkPadding * 2 + 1)
      : null
    const canvas = recycle?.canvas || (this.canUseOffscreen && typeof document !== 'undefined'
      ? document.createElement('canvas')
      : null)
    const ctx = recycle?.ctx || (canvas ? canvas.getContext('2d') : null)
    if (canvas && !recycle?.canvas) this.chunkCanvasStats.created++
    const chunk = {
      key,
      chunkX,
      chunkY,
      canvas,
      ctx,
      decorativeCanvas: null,
      decorativeCtx: null,
      decorativeKey: null,
      decorativeLayoutRevision: 0,
      decorativeReadyAt: 0,
      decorativeResidentBytes: 0,
      decorativeResidentToken: null,
      startX,
      startY,
      endX,
      endY,
      lastUseTexture: null,
      lastIntegratedSignature: null,
      lastWaterFrameIndex: null,
      lastProceduralWaterEnabled: null,
      lastWaterEffectTone: null,
      lastWaterEffectSaturation: null,
      lastWaterEffectZoom: null,
      lastSotMaskVersion: null,
      lastSkipWaterBase: null,
      lastSkipWaterSot: null,
      lastMapGeneration: -1,
      lastTopologyRevision: -1,
      lastSurfaceRevision: -1,
      lastWaterRevision: -1,
      lastResourceRevision: -1,
      lastDecalRevision: -1,
      lastAssetRevision: -1,
      lastLayoutRevision: -1,
      revisionSnapshot: {
        topology: 0,
        surface: 0,
        water: 0,
        resource: 0,
        decal: 0,
        asset: 0,
        layout: 0
      },
      renderState: {
        containsWater: false,
        containsAnimatedWaterSot: false,
        hasWaterAnimation: false,
        waterFrameIndex: null,
        needsRedraw: true,
        revisionsChanged: true
      },
      invariantsValid: false,
      containsWater: false,
      containsAnimatedWaterSot: false,
      containsWaterAnimation: false,
      everRendered: false,
      contextLost: false,
      lastUsedAt: 0,
      residentBytes: recycle?.bytes || 0,
      residentToken: recycle?.token || null,
      padding: this.chunkPadding,
      offsetX: startX * TILE_SIZE - this.chunkPadding,
      offsetY: startY * TILE_SIZE - this.chunkPadding
    }
    // Restored 2D contexts have empty backing stores, even when revisions
    // and canvas dimensions still match the previously prepared terrain.
    chunk.onContextLost = () => {
      chunk.contextLost = true
      chunk.everRendered = false
    }
    chunk.onContextRestored = () => {
      chunk.contextLost = false
      chunk.everRendered = false
      chunk.ctx = chunk.canvas.getContext('2d')
    }
    canvas?.addEventListener?.('contextlost', chunk.onContextLost)
    canvas?.addEventListener?.('contextrestored', chunk.onContextRestored)
    if (recycle) {
      recycle.canvas = recycle.ctx = recycle.token = null
      recycle.bytes = 0
    }
    return chunk
  }

  getOrCreateChunk(chunkX, chunkY, startX, startY, endX, endY) {
    const key = this.getChunkKey(chunkX, chunkY)
    let chunk = this.chunkCache.get(key)
    if (!chunk) {
      chunk = this.preparedPages?.pages.get(key) || this.createChunk(chunkX, chunkY, startX, startY, endX, endY, true)
      this.chunkCache.set(key, chunk)
    }
    chunk.lastUsedAt = ++this.chunkUseCounter
    return chunk
  }

  async prepareStaticTerrain(mapGrid, { budget, density = 1, signal, bitmapOptions, yieldTask = () => new Promise(resolve => setTimeout(resolve, 0)) } = {}) {
    const useTexture = USE_TEXTURES && this.textureManager.allTexturesLoaded
    if (!budget || !this.canUseOffscreen || !this.useOrganicTerrain(useTexture)) return null
    this.ensureCacheValidity(mapGrid, useTexture)
    const bytes = staticTerrainPageBytes(mapGrid[0].length, mapGrid.length, { tileSize: TILE_SIZE, chunkSize: this.chunkSize, padding: this.chunkPadding, density })
    if (bytes > this.staticTerrainPageLimit || bytes > budget.limits.terrainResident - budget.usage.terrainResident) return null
    if (!this.sotMask) this.computeSOTMask(mapGrid)
    for (const type of ['ore', 'seedCrystal', 'sulfur']) {
      for (let level = 1; level <= 5; level++) this.crystalGlowRenderer.getSprite(type, level, this.createGlowCanvas)
      this.crystalGlowRenderer.getSparkle(type, this.createGlowCanvas)
    }
    const sequence = ++this.preparationSequence
    const stagingBytes = Math.ceil((Math.min(this.chunkSize, mapGrid[0].length) * TILE_SIZE + this.chunkPadding * 2 + 1) * density) * Math.ceil((Math.min(this.chunkSize, mapGrid.length) * TILE_SIZE + this.chunkPadding * 2 + 1) * density) * 4
    const probe = this.verifyTerrainSnapshots ? document.createElement('canvas') : null
    if (probe) probe.width = probe.height = 1
    const pages = new StaticTerrainPages({ grid: mapGrid, density, bytes, budget, stagingBytes, limit: this.staticTerrainPageLimit })
    try {
      for (let y = 0; y < mapGrid.length; y += this.chunkSize) for (let x = 0; x < mapGrid[0].length; x += this.chunkSize) {
        signal?.throwIfAborted()
        if (sequence !== this.preparationSequence) throw new DOMException('Terrain preparation superseded', 'AbortError')
        const chunk = this.createChunk(x / this.chunkSize, y / this.chunkSize, x, y, Math.min(x + this.chunkSize, mapGrid[0].length), Math.min(y + this.chunkSize, mapGrid.length))
        chunk.preparedRaster = { owner: pages, image: null, density }
        pages.pages.set(chunk.key, chunk)
        const rendered = this.updateChunkCache(chunk, mapGrid, useTexture, null, { skipWaterBase: true, skipWaterSot: true, countHit: false, countMiss: false })
        if (!rendered) {
          // The browser may refuse a backing store under memory pressure.
          // Publish only complete generations and let the live cache draw land.
          pages.close()
          return null
        }
        for (let ry = chunk.startY; ry < chunk.endY; ry++) for (let rx = chunk.startX; rx < chunk.endX; rx++) {
          const tile = mapGrid[ry][rx]
          if (!tile.seedCrystal && !tile.ore && !tile.sulfur) continue
          const type = tile.seedCrystal ? 'seedCrystal' : tile.ore ? 'ore' : 'sulfur'
          const density = tile.seedCrystal
            ? tile.seedCrystalDensity || tile.oreDensity || 1
            : tile.ore ? tile.oreDensity || 1 : tile.sulfurDensity || 1
          this.getResourceSprite(type, rx, ry, density)
        }
        // Convert while loading, not on first camera entry. ImageBitmap owns the
        // completed raster without keeping hundreds of live 2D contexts around.
        const image = typeof globalThis.createImageBitmap === 'function' ? await globalThis.createImageBitmap(chunk.canvas, bitmapOptions) : chunk.canvas
        chunk.preparedRaster.image = image
        if (probe && !this.hasLandPixels(probe, image, chunk, mapGrid, density)) {
          pages.close()
          return null
        }
        if (image !== chunk.canvas) {
          chunk.canvas.removeEventListener('contextlost', chunk.onContextLost)
          chunk.canvas.removeEventListener('contextrestored', chunk.onContextRestored)
          chunk.canvas.width = chunk.canvas.height = 1
          chunk.canvas = null
          chunk.ctx = null
        }
        await yieldTask()
      }
      signal?.throwIfAborted()
      if (sequence !== this.preparationSequence) throw new DOMException('Terrain preparation superseded', 'AbortError')
      pages.finish()
      return pages
    } catch (error) {
      pages.close()
      throw error
    } finally {
      if (probe) probe.width = probe.height = 0
    }
  }

  // BUG-fd1b1fff6e614f6686711ab875adace1: WebKit can return a blank
  // snapshot without reporting context loss. Probe once per page during loading.
  hasLandPixels(probe, image, chunk, grid, density) {
    for (let y = chunk.startY; y < chunk.endY; y++) {
      for (let x = chunk.startX; x < chunk.endX; x++) {
        if (grid[y][x].type !== 'land') continue
        const ctx = probe.getContext('2d', { willReadFrequently: true })
        if (!ctx || ctx.isContextLost?.()) return false
        const sx = Math.floor(((x + 0.5) * TILE_SIZE - chunk.offsetX) * density)
        const sy = Math.floor(((y + 0.5) * TILE_SIZE - chunk.offsetY) * density)
        ctx.clearRect(0, 0, 1, 1)
        ctx.drawImage(image, sx, sy, 1, 1, 0, 0, 1, 1)
        const pixel = ctx.getImageData(0, 0, 1, 1).data
        return pixel[3] > 0 && (pixel[0] | pixel[1] | pixel[2]) !== 0
      }
    }
    return true
  }

  publishStaticTerrain(pages) {
    if (this.preparedPages !== pages) this.preparedPages?.close()
    this.preparedPages = pages
    for (const chunk of this.chunkCache.values()) this.releaseChunkResources(chunk)
    this.chunkCache.clear()
    this.cancelChunkWarmQueue()
  }

  // FEAT-4876a677595045ad8d7b27d0f6b36866 — decorative raised/recessed terrain
  // fixture. No-op unless the terrainElevationTest query parameter is present.
  // Drawn over the terrain ground pages and under the decoration layer so roads,
  // buildings and decorative sprites stay in front. Never touches game state.
  drawElevationFixtureLayer(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, gameState) {
    drawElevationFixture(ctx, mapGrid, scrollOffset, {
      // The fixture culls screen-space rectangles, not absolute map tiles.
      x: startTileX * TILE_SIZE - (scrollOffset?.x ?? 0),
      y: startTileY * TILE_SIZE - (scrollOffset?.y ?? 0),
      width: (endTileX - startTileX) * TILE_SIZE,
      height: (endTileY - startTileY) * TILE_SIZE
    }, { gameState })
  }

  drawChunkRaster(ctx, chunk, x, y) {
    const raster = chunk.preparedRaster
    const image = raster?.image || chunk.canvas
    if (!image) return
    if (!raster || raster.density === 1) ctx.drawImage(image, x, y)
    else ctx.drawImage(image, x, y, (chunk.endX - chunk.startX) * TILE_SIZE + chunk.padding * 2 + 1, (chunk.endY - chunk.startY) * TILE_SIZE + chunk.padding * 2 + 1)
  }

  // BUG-49a6d11da6814285a1da05031574f83e — generic terrain page seam hardening.
  // Ground pages carry a transparent padding ring so neighbouring pages can
  // overlap without painting over each other. The flat fallback tile art
  // keeps its own 1px overlap (TILE_SIZE + 1 draws), but prepared organic /
  // textured ground fills tiles at exactly TILE_SIZE, so two pages meet only
  // at their exact content boundary. Any subpixel rounding of a page draw in
  // a real browser (fractional camera, DPR, GPU page rects) can then leave a
  // one-pixel band of uncovered background — the reported black lines on
  // cached terrain page boundaries. Duplicating the outermost opaque ground
  // column/row into the first right/bottom padding column/row guarantees that
  // band shows adjacent ground colour instead of black.
  //
  // This never changes ordinary pixels: in the covered case the neighbour's
  // opaque content is drawn over the bleed afterwards. Left/top padding stays
  // transparent, so a page never paints over its neighbour's content, and the
  // decoration pass still composites above every ground page. The bleed runs
  // once per page bake (never per frame): copy adjacent 1px strips with
  // native-resolution drawImage, avoiding synchronous GPU readback and
  // changes to Chromium's canvas backing mode after repeated bakes.
  bleedTerrainPageEdges(chunk, width, height, density) {
    const ctx = chunk.ctx
    if (!ctx || !chunk.canvas || typeof ctx.drawImage !== 'function' || typeof ctx.setTransform !== 'function') return
    const tileWidth = (chunk.endX - chunk.startX) * TILE_SIZE
    const tileHeight = (chunk.endY - chunk.startY) * TILE_SIZE
    // First padding column/row in raster pixels (content spans [padding, padding + tiles]).
    const bleedX = Math.ceil((chunk.padding + tileWidth) * density)
    const bleedY = Math.ceil((chunk.padding + tileHeight) * density)
    if (bleedX <= 0 || bleedY <= 0 || bleedX >= width || bleedY >= height) return
    ctx.save()
    try {
      // Native-resolution, source-over self-copy: transparent edge texels do
      // not erase existing valid padding (e.g. shoreline blends). No readback.
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.imageSmoothingEnabled = false
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      ctx.drawImage(chunk.canvas, bleedX - 1, 0, 1, height, bleedX, 0, 1, height)
      ctx.drawImage(chunk.canvas, 0, bleedY - 1, width, 1, 0, bleedY, width, 1)
    } finally {
      ctx.restore()
    }
  }

  evictOldChunks(activeChunkKeys = this.activeChunkKeys) {
    while (this.chunkCache.size > this.maxCachedChunks) {
      if (!this.evictOneOldestChunk(activeChunkKeys)) break
    }
    this.updateTerrainByteTelemetry()
  }

  evictOneOldestChunk(activeChunkKeys = this.emptyActiveChunkKeys, excludedKey = null) {
    let candidate = null
    for (const chunk of this.chunkCache.values()) {
      if (chunk.key === excludedKey || activeChunkKeys.has(chunk.key)) continue
      if (!candidate || chunk.lastUsedAt < candidate.lastUsedAt) candidate = chunk
    }
    if (!candidate) return false
    this.releaseChunkResources(candidate)
    this.chunkCache.delete(candidate.key)
    this.frameChunkStats.chunksEvicted++
    renderDiagnostics.addCounter(RENDER_COUNTER_IDS.EVICTIONS)
    this.prewarmedState.mapGeneration = -1
    return true
  }

  releaseChunkResources(chunk) {
    if (!chunk.preparedRaster) chunk.everRendered = false
    if (!chunk.preparedRaster) this.pageDependencies.removePage(chunk.key)
    this.decorativePageDependencies.removePage(chunk.key)
    chunk.residentToken?.release()
    chunk.residentToken = null
    chunk.residentBytes = 0
    if (chunk.canvas && !chunk.preparedRaster) {
      chunk.canvas.removeEventListener?.('contextlost', chunk.onContextLost)
      chunk.canvas.removeEventListener?.('contextrestored', chunk.onContextRestored)
      chunk.canvas.width = 1
      chunk.canvas.height = 1
    }
    if (chunk.decorativeCanvas) {
      chunk.decorativeCanvas.width = 1
      chunk.decorativeCanvas.height = 1
    }
    // Prepared ground retains this chunk after overlay-cache eviction. Clear
    // publication state with the raster so a return visit queues a fresh page
    // instead of treating the released 1x1 canvas as a complete decoration.
    chunk.decorativeCanvas = null
    chunk.decorativeCtx = null
    chunk.decorativeKey = null
    chunk.decorativeReadyAt = 0
    chunk.decorativeResidentToken?.release()
    chunk.decorativeResidentToken = null
    chunk.decorativeResidentBytes = 0
    this.discardDecorativePreparation(this.decorativeWarmQueue.get(chunk.key))
  }

  discardDecorativePreparation(entry) {
    if (!entry) return
    entry.stagingToken?.release()
    if (entry.canvas) {
      entry.canvas.width = 1
      entry.canvas.height = 1
    }
    this.decorativeWarmQueue.delete(entry.chunk.key)
  }

  reserveResidentRaster(chunk, bytes, decorative = false) {
    const budget = this.terrainByteBudget
    const previousBytes = decorative ? chunk.decorativeResidentBytes || 0 : chunk.residentBytes
    if (previousBytes === bytes && (decorative ? chunk.decorativeResidentToken : chunk.residentToken)) return true
    if (bytes > budget.limits.terrainResident) return false
    while (budget.usage.terrainResident - previousBytes + bytes > budget.limits.terrainResident) {
      if (!this.evictOneOldestChunk(this.activeChunkKeys, chunk.key)) return false
    }
    if (decorative) {
      chunk.decorativeResidentToken?.release()
      chunk.decorativeResidentToken = budget.reserve('terrainResident', bytes)
      chunk.decorativeResidentBytes = bytes
    } else {
      chunk.residentToken?.release()
      chunk.residentToken = budget.reserve('terrainResident', bytes)
      chunk.residentBytes = bytes
    }
    return true
  }

  reserveChunkRaster(chunk, bytes) {
    const budget = this.terrainByteBudget
    if (bytes > budget.limits.terrainStaging && !chunk.preparedRaster) return null
    if (chunk.preparedRaster) {
      const owner = chunk.preparedRaster.owner
      return owner.preparing ? { release() {} } : owner.budget.reserve('terrainStaging', bytes)
    }
    // A cooperative decoration bake can retain staging across frames. Terrain
    // must reclaim that slot before the next visible page is rasterized.
    if (bytes + budget.usage.terrainStaging > budget.limits.terrainStaging) {
      for (const entry of this.decorativeWarmQueue.values()) {
        if (entry.stagingToken) this.discardDecorativePreparation(entry)
      }
    }
    if (bytes + budget.usage.terrainStaging > budget.limits.terrainStaging ||
        !this.reserveResidentRaster(chunk, bytes)) return null
    return budget.reserve('terrainStaging', bytes)
  }

  reserveDecorativeRaster(_chunk, bytes) {
    const budget = this.terrainByteBudget
    if (bytes + budget.usage.terrainStaging > budget.limits.terrainStaging) return null
    // Unpublished work belongs exclusively to staging. Keep the old published
    // canvas and its resident reservation until the replacement is complete.
    return budget.reserve('terrainStaging', bytes)
  }

  countLiveTerrainCanvases() {
    let count = 0
    let pixels = 0
    const noteCanvas = canvas => {
      if (!canvas || canvas.width <= 1 || canvas.height <= 1) return
      count++
      pixels += canvas.width * canvas.height
    }
    for (const chunk of this.chunkCache.values()) {
      noteCanvas(chunk.canvas)
      noteCanvas(chunk.decorativeCanvas)
    }
    for (const entry of this.decorativeWarmQueue.values()) noteCanvas(entry.canvas)
    for (const cache of [
      this.organicTerrain.biomeBlendMasks,
      this.organicTerrain.biomeTransitionTileCache,
      this.organicTerrain.biomeSotTileCache
    ]) {
      for (const canvas of cache.values()) noteCanvas(canvas)
      for (const canvas of cache.spares || []) noteCanvas(canvas)
    }
    noteCanvas(this.organicTerrain.scratchMaskCanvas)
    noteCanvas(this.organicTerrain.scratchCompositeCanvas)
    return { count, pixels }
  }

  chunkTerrainCanvasUsable(chunk) {
    if (!chunk?.canvas || !chunk.ctx) return false
    if (chunk.contextLost || chunk.ctx.isContextLost?.()) return false
    const tileWidth = chunk.endX - chunk.startX
    const tileHeight = chunk.endY - chunk.startY
    const density = chunk.preparedRaster?.density || 1
    const width = Math.ceil((tileWidth * TILE_SIZE + chunk.padding * 2 + 1) * density)
    const height = Math.ceil((tileHeight * TILE_SIZE + chunk.padding * 2 + 1) * density)
    return chunk.canvas.width === width && chunk.canvas.height === height
  }

  updateTerrainByteTelemetry() {
    const usage = this.terrainByteBudget.usage
    const organicBytes = (this.organicTerrain.biomeBlendMasks.stats?.bytes || 0) +
      (this.organicTerrain.biomeTransitionTileCache.stats?.bytes || 0) + (this.organicTerrain.biomeSotTileCache.stats?.bytes || 0) +
      (this.organicTerrain.maskPixels?.data?.byteLength || 0)
    const liveCanvases = this.countLiveTerrainCanvases()
    this.frameChunkStats.liveCacheCanvasCount = liveCanvases.count
    this.frameChunkStats.liveCacheCanvasPixels = liveCanvases.pixels
    this.frameChunkStats.organicRasterBytes = organicBytes
    this.frameChunkStats.totalRasterBakes = this.rasterBakeCount
    this.frameChunkStats.terrainResidentBytes = usage.terrainResident + organicBytes + (this.preparedPages?.closed ? 0 : this.preparedPages?.bytes || 0)
    this.frameChunkStats.preparedTerrainBytes = this.preparedPages?.closed ? 0 : this.preparedPages?.bytes || 0
    this.frameChunkStats.preparedTerrainPages = this.preparedPages?.pages.size || 0
    this.frameChunkStats.terrainStagingBytes = usage.terrainStaging
    renderDiagnostics.setByteUsage(RENDER_BYTE_BUDGET_OWNERS.TERRAIN, this.frameChunkStats.terrainResidentBytes)
  }

  ensureChunkRevisionMetadata(chunk) {
    if (!Number.isInteger(chunk.chunkX)) chunk.chunkX = Math.floor(chunk.startX / this.chunkSize)
    if (!Number.isInteger(chunk.chunkY)) chunk.chunkY = Math.floor(chunk.startY / this.chunkSize)
    if (!chunk.revisionSnapshot) {
      chunk.revisionSnapshot = {
        topology: 0,
        surface: 0,
        water: 0,
        resource: 0,
        decal: 0,
        asset: 0,
        layout: 0
      }
    }
    if (!chunk.renderState) {
      chunk.renderState = {
        containsWater: false,
        containsAnimatedWaterSot: false,
        hasWaterAnimation: false,
        waterFrameIndex: null,
        needsRedraw: true,
        revisionsChanged: true
      }
    }
  }

  getChunkRenderState(chunk, mapGrid, useTexture, currentWaterFrame, options = {}) {
    const profilerToken = renderProfiler.startSpan(PROFILER_SPAN_IDS.CHUNK_STATE)
    const { skipWaterBase = false, skipWaterSot = false } = options
    this.ensureChunkRevisionMetadata(chunk)
    const revisions = this.terrainRevisions.getChunkRevisions(
      chunk.chunkX,
      chunk.chunkY,
      chunk.revisionSnapshot
    )
    const revisionsChanged =
      chunk.lastMapGeneration !== this.terrainRevisions.mapGeneration ||
      chunk.lastTopologyRevision !== revisions.topology ||
      chunk.lastSurfaceRevision !== revisions.surface ||
      chunk.lastWaterRevision !== revisions.water ||
      (!chunk.preparedRaster && chunk.lastResourceRevision !== revisions.resource) ||
      (!chunk.preparedRaster && chunk.lastDecalRevision !== revisions.decal) ||
      chunk.lastAssetRevision !== revisions.asset ||
      chunk.lastLayoutRevision !== revisions.layout
    const waterAnimationEnabled = USE_PROCEDURAL_WATER_RENDERING || this.textureManager.waterFrames.length > 0
    const hasWaterAnimation = waterAnimationEnabled && (
      (chunk.containsWater && !skipWaterBase) ||
      (chunk.containsAnimatedWaterSot && !skipWaterSot)
    )
    const waterFrameIndex = hasWaterAnimation ? this.textureManager.waterFrameIndex : null

    const needsRedraw =
      !chunk.everRendered ||
      revisionsChanged ||
      chunk.lastUseTexture !== useTexture ||
      chunk.lastIntegratedSignature !== this.textureManager.integratedRenderSignature ||
      chunk.lastProceduralWaterEnabled !== USE_PROCEDURAL_WATER_RENDERING ||
      chunk.lastWaterEffectTone !== WATER_EFFECT_TONE ||
      chunk.lastWaterEffectSaturation !== WATER_EFFECT_SATURATION ||
      chunk.lastWaterEffectZoom !== WATER_EFFECT_ZOOM ||
      chunk.lastSotMaskVersion !== this.sotMaskVersion ||
      chunk.lastSkipWaterBase !== skipWaterBase ||
      chunk.lastSkipWaterSot !== skipWaterSot ||
      chunk.containsWaterAnimation !== hasWaterAnimation ||
      (hasWaterAnimation && chunk.lastWaterFrameIndex !== waterFrameIndex)

    const state = chunk.renderState
    state.containsWater = chunk.containsWater
    state.containsAnimatedWaterSot = chunk.containsAnimatedWaterSot
    state.hasWaterAnimation = hasWaterAnimation
    state.waterFrameIndex = waterFrameIndex
    state.needsRedraw = needsRedraw
    state.revisionsChanged = revisionsChanged
    renderProfiler.endSpan(profilerToken)
    return state
  }

  canDeferAssetOnlyRefresh(chunk, state, useTexture, options) {
    return chunk.everRendered && state.revisionsChanged &&
      chunk.lastAssetRevision !== chunk.revisionSnapshot.asset &&
      chunk.lastMapGeneration === this.terrainRevisions.mapGeneration &&
      chunk.lastTopologyRevision === chunk.revisionSnapshot.topology &&
      chunk.lastSurfaceRevision === chunk.revisionSnapshot.surface &&
      chunk.lastWaterRevision === chunk.revisionSnapshot.water &&
      chunk.lastResourceRevision === chunk.revisionSnapshot.resource &&
      chunk.lastDecalRevision === chunk.revisionSnapshot.decal &&
      chunk.lastLayoutRevision === chunk.revisionSnapshot.layout &&
      chunk.lastUseTexture === useTexture &&
      chunk.lastIntegratedSignature === this.textureManager.integratedRenderSignature &&
      chunk.lastSotMaskVersion === this.sotMaskVersion &&
      chunk.lastSkipWaterBase === Boolean(options.skipWaterBase) &&
      chunk.lastSkipWaterSot === Boolean(options.skipWaterSot)
  }

  queueChunkForWarm(mapGrid, chunkX, chunkY, chunkStartX, chunkStartY, chunkEndX, chunkEndY, useTexture, currentWaterFrame, options = {}, priority = 1) {
    if (!this.canUseOffscreen) return
    const key = this.getChunkKey(chunkX, chunkY)
    const existing = this.chunkWarmQueue.get(key)
    if (existing) {
      existing.mapGrid = mapGrid
      existing.useTexture = useTexture
      existing.currentWaterFrame = currentWaterFrame
      existing.skipWaterBase = Boolean(options.skipWaterBase)
      existing.skipWaterSot = Boolean(options.skipWaterSot)
      existing.generation = this.chunkWarmGeneration
      if (existing.priority < priority) this.chunkWarmQueue.reprioritize(existing, priority)
      return
    }
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
    this.chunkWarmQueue.enqueue({
      key,
      chunkX,
      chunkY,
      chunkStartX,
      chunkStartY,
      chunkEndX,
      chunkEndY,
      mapGrid,
      useTexture,
      currentWaterFrame,
      skipWaterBase: Boolean(options.skipWaterBase),
      skipWaterSot: Boolean(options.skipWaterSot),
      priority,
      generation: this.chunkWarmGeneration,
      order: ++this.chunkWarmQueueCounter,
      queuedAt: now,
      previousWarmTask: null,
      nextWarmTask: null
    })
    this.trimChunkWarmQueue()
    this.frameChunkStats.chunksQueued++
    this.scheduleChunkWarmProcessing()
  }

  trimChunkWarmQueue() {
    this.chunkWarmQueue.maxEntries = this.maxChunkWarmQueue
    while (this.chunkWarmQueue.size > this.maxChunkWarmQueue) this.chunkWarmQueue.dropLowestPriority()
  }

  cancelChunkWarmQueue() {
    this.chunkWarmQueue.clear()
    this.chunkWarmGeneration++
    this.warmDiscoveryState.mutationGeneration = -1
  }

  scheduleChunkWarmProcessing() {
    if (typeof document === 'undefined') {
      this.chunkWarmQueue.clear()
      this.chunkWarmScheduled = false
      return
    }
    if (this.chunkWarmScheduled || !this.chunkWarmQueue.size) return
    this.chunkWarmScheduled = true
    const generation = this.chunkWarmGeneration
    const callback = deadline => {
      this.chunkWarmScheduled = false
      if (typeof document === 'undefined') {
        this.chunkWarmQueue.clear()
        return
      }
      this.processChunkWarmQueue(deadline, generation)
      if (this.chunkWarmQueue.size) {
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
        const delay = Math.max(0, this.deferChunkWarmUntil - now)
        if (delay > 0 && typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
          this.chunkWarmScheduled = true
          window.setTimeout(() => {
            this.chunkWarmScheduled = false
            this.scheduleChunkWarmProcessing()
          }, delay)
        } else {
          this.scheduleChunkWarmProcessing()
        }
      }
    }

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(callback)
    } else if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      window.setTimeout(() => callback(null), 0)
    }
  }

  getDecorativeKey(chunk) {
    return `${this.terrainRevisions.mapGeneration}|${chunk.revisionSnapshot.layout}|` +
      `${chunk.revisionSnapshot.surface}|${chunk.revisionSnapshot.asset}|` +
      `${this.textureManager.integratedRenderSignature}|${chunk.decorativeAssetRevision || 0}`
  }

  queueDecorativeChunk(chunk, mapGrid, useTexture) {
    if (!this.canUseOffscreen || !this.useOrganicTerrain(useTexture)) return
    const key = this.getDecorativeKey(chunk)
    if (chunk.decorativeKey === key || this.decorativeWarmQueue.has(chunk.key)) return
    this.decorativeWarmQueue.set(chunk.key, { chunk, mapGrid, useTexture, key })
    while (this.decorativeWarmQueue.size > this.maxDecorativeWarmQueue) {
      const oldestKey = this.decorativeWarmQueue.keys().next().value
      this.discardDecorativePreparation(this.decorativeWarmQueue.get(oldestKey))
    }
    this.scheduleDecorativeWarmProcessing()
  }

  scheduleDecorativeWarmProcessing() {
    if (this.decorativeWarmScheduled || !this.decorativeWarmQueue.size || typeof window === 'undefined') return
    this.decorativeWarmScheduled = true
    const callback = deadline => {
      this.decorativeWarmScheduled = false
      const hasIdleCapacity = deadline?.timeRemaining && deadline.timeRemaining() > this.decorativeIdleHeadroomMs
      // Idle deadlines may legitimately be short forever (a busy render loop),
      // and Safari does not provide requestIdleCallback. Once the camera is
      // still, advance within a small fixed budget (at least one tile) so
      // decoration publication always makes bounded progress. A timer never
      // prepares decoration work while camera frames are moving.
      if (hasIdleCapacity || !this.decorativeCameraMoving) {
        this.processDecorativeWarmQueue(deadline, hasIdleCapacity ? 0 : this.decorativeStillBudgetMs)
      }
      if (this.decorativeWarmQueue.size) {
        window.setTimeout(() => this.scheduleDecorativeWarmProcessing(), 16)
      }
    }
    // The timeout keeps a saturated main thread from starving idle callbacks
    // forever; a timed-out deadline reports no headroom and only takes the
    // still-camera budget path.
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(callback, { timeout: this.decorativeIdleTimeoutMs })
    } else {
      window.setTimeout(() => callback(null), 16)
    }
  }

  processDecorativeWarmQueue(deadline, fallbackBudgetMs = 0) {
    const entry = this.decorativeWarmQueue.values().next().value
    if (!entry) return false
    const { chunk, mapGrid, useTexture, key } = entry
    if (!this.chunkCache.has(chunk.key) || key !== this.getDecorativeKey(chunk)) {
      this.discardDecorativePreparation(entry)
      return false
    }
    const width = (chunk.endX - chunk.startX) * TILE_SIZE + chunk.padding * 2 + 1
    const height = (chunk.endY - chunk.startY) * TILE_SIZE + chunk.padding * 2 + 1
    if (!entry.canvas) {
      entry.stagingToken = this.reserveDecorativeRaster(chunk, getTerrainRasterBytes(width, height))
      if (!entry.stagingToken) return false
      entry.canvas = document.createElement('canvas')
      entry.canvas.width = width
      entry.canvas.height = height
      entry.ctx = entry.canvas.getContext('2d')
      entry.ctx.imageSmoothingEnabled = false
      entry.nextTile = 0
    }
    const columns = chunk.endX - chunk.startX
    const tileCount = columns * (chunk.endY - chunk.startY)
    const startTile = entry.nextTile
    const clock = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now()
    const fallbackEnd = fallbackBudgetMs > 0 ? clock() + fallbackBudgetMs : 0
    while (entry.nextTile < tileCount && (
      deadline?.timeRemaining?.() > this.decorativeIdleHeadroomMs ||
      (fallbackBudgetMs > 0 && (entry.nextTile === startTile || clock() < fallbackEnd))
    )) {
      const x = chunk.startX + entry.nextTile % columns
      const y = chunk.startY + Math.floor(entry.nextTile / columns)
      const previousCollector = this.collectingPageAssets
      entry.pageAssets ||= new Set()
      this.collectingPageAssets = entry.pageAssets
      try {
        this.drawDecorativeLayer(
          entry.ctx, mapGrid, x, y, x + 1, y + 1,
          chunk.offsetX, chunk.offsetY, useTexture
        )
      } finally {
        this.collectingPageAssets = previousCollector
      }
      entry.nextTile++
    }
    if (entry.nextTile < tileCount) return false
    if (!this.reserveResidentRaster(chunk, getTerrainRasterBytes(width, height), true)) return false
    entry.stagingToken.release()
    this.decorativeWarmQueue.delete(chunk.key)
    if (chunk.decorativeCanvas) {
      chunk.decorativeCanvas.width = 1
      chunk.decorativeCanvas.height = 1
    }
    const firstPublication = !chunk.decorativeCanvas
    chunk.decorativeCanvas = entry.canvas
    chunk.decorativeCtx = entry.ctx
    chunk.decorativeKey = key
    chunk.decorativeLayoutRevision = chunk.revisionSnapshot.layout
    this.decorativePageDependencies.replacePage(chunk.key, entry.pageAssets || [])
    if (firstPublication) {
      chunk.decorativeReadyAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
    }
    return true
  }

  drawPreparedDecorations(ctx, chunk, mapGrid, useTexture, drawX, drawY, now, fadeEnabled) {
    this.queueDecorativeChunk(chunk, mapGrid, useTexture)
    // Keep the last atomically published page visible while a replacement is
    // prepared. Capacity pressure may delay freshness, but never removes art
    // that the player can still see.
    // A changed layout revision invalidates prop geometry, not just asset
    // quality. Never composite the old page across a newly edited slope.
    if (!chunk.decorativeCanvas || chunk.decorativeLayoutRevision !== chunk.revisionSnapshot.layout) return false
    const alpha = fadeEnabled
      ? Math.min(1, Math.max(0, (now - chunk.decorativeReadyAt) / this.decorativeFadeMs))
      : 1
    if (alpha <= 0) return false
    ctx.save()
    ctx.globalAlpha *= alpha
    ctx.drawImage(chunk.decorativeCanvas, drawX, drawY)
    if (this.captureOilForeground) this.oilForegroundPages.push({ chunk, drawX, drawY, alpha })
    ctx.restore()
    return true
  }

  processChunkWarmQueue(deadline = null, generation = this.chunkWarmGeneration) {
    const profilerToken = renderProfiler.startSpan(PROFILER_SPAN_IDS.WARM_QUEUE)
    if (typeof document === 'undefined') {
      this.chunkWarmQueue.clear()
      renderProfiler.endSpan(profilerToken)
      return
    }
    if (!this.chunkWarmQueue.size || generation !== this.chunkWarmGeneration) {
      renderProfiler.endSpan(profilerToken)
      return
    }
    const startTime = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
    if (startTime < this.deferChunkWarmUntil) {
      renderProfiler.endSpan(profilerToken)
      return
    }
    let warmed = 0
    let processed = 0

    while (this.chunkWarmQueue.size) {
      const idleRemaining = typeof deadline?.timeRemaining === 'function' ? deadline.timeRemaining() : null
      if (idleRemaining !== null && idleRemaining < 6) {
        break
      }

      const task = this.chunkWarmQueue.take(startTime, this.chunkWarmGeneration)
      if (!task) break
      processed++

      const chunk = this.getOrCreateChunk(
        task.chunkX,
        task.chunkY,
        task.chunkStartX,
        task.chunkStartY,
        task.chunkEndX,
        task.chunkEndY
      )
      const options = this.warmUpdateOptions
      options.skipWaterBase = task.skipWaterBase
      options.skipWaterSot = task.skipWaterSot
      options.precomputedState = null
      const state = this.getChunkRenderState(chunk, task.mapGrid, task.useTexture, task.currentWaterFrame, options)
      if (state.needsRedraw) {
        options.precomputedState = state
        const rendered = this.updateChunkCache(chunk, task.mapGrid, task.useTexture, task.currentWaterFrame, options)
        if (rendered === null && !chunk.everRendered) {
          this.releaseChunkResources(chunk)
          this.chunkCache.delete(chunk.key)
        }
        if (rendered === true) warmed++
      }

      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
      // Bound attempts even when a pinned viewport leaves no space to warm.
      if (processed >= 1 || (idleRemaining === null && now - startTime > 3)) {
        break
      }
    }

    if (warmed > 0) {
      this.idleChunksWarmedSinceLastFrame += warmed
      this.evictOldChunks()
    }
    renderProfiler.endSpan(profilerToken)
  }

  computeChunkSignature(mapGrid, startX, startY, endX, endY) {
    const profilerToken = renderProfiler.startSpan(PROFILER_SPAN_IDS.CHUNK_SIGNATURE)
    this.frameChunkStats.chunkSignatureCalls++
    const mapHeight = mapGrid.length
    const mapWidth = mapGrid[0]?.length || 0
    const extraStartX = Math.max(0, startX - TERRAIN_REVISION_HALOS[RENDER_REVISION_DOMAINS.TOPOLOGY])
    const extraStartY = Math.max(0, startY - TERRAIN_REVISION_HALOS[RENDER_REVISION_DOMAINS.TOPOLOGY])
    const extraEndX = Math.min(mapWidth, endX + TERRAIN_REVISION_HALOS[RENDER_REVISION_DOMAINS.TOPOLOGY])
    const extraEndY = Math.min(mapHeight, endY + TERRAIN_REVISION_HALOS[RENDER_REVISION_DOMAINS.TOPOLOGY])

    let signature = 2166136261
    let containsWater = false
    const mixSignature = value => {
      const text = String(value ?? '')
      for (let i = 0; i < text.length; i++) {
        signature ^= text.charCodeAt(i)
        signature = Math.imul(signature, 16777619) >>> 0
      }
      signature ^= 124
      signature = Math.imul(signature, 16777619) >>> 0
    }

    for (let y = extraStartY; y < extraEndY; y++) {
      const row = mapGrid[y]
      for (let x = extraStartX; x < extraEndX; x++) {
        const tile = row[x]
        mixSignature(tile.type)
        mixSignature(tile.airstripStreet ? 1 : 0)
        // Only topology reaches the outer halo; decals/resources do not.
        if (x < startX - 1 || y < startY - 1 || x >= endX + 1 || y >= endY + 1) continue
        mixSignature(tile.ore ? 1 : 0)
        mixSignature(tile.oreDensity || 0)
        mixSignature(tile.seedCrystal ? 1 : 0)
        mixSignature(tile.seedCrystalDensity || 0)
        mixSignature(tile.biome || '')
        mixSignature(tile.shorelineBiome || '')
        mixSignature(tile.biomeBlend?.layersKey || tile.biomeBlend?.biome || '')
        mixSignature(tile.biomeBlend?.alpha || 0)
        mixSignature(tile.biomeBlend?.angle || 0)
        mixSignature(tile.biomeBlend?.featherPixels || 0)
        if (Array.isArray(tile.biomeBlend?.cornerWeights)) {
          for (const weight of tile.biomeBlend.cornerWeights) mixSignature(weight)
        }
        mixSignature(getTileDecalSignature(tile))
        if (tile.type === 'water') containsWater = true
      }
    }

    renderProfiler.endSpan(profilerToken)
    return { signature, containsWater }
  }

  chunkContainsAnimatedWaterSot(startX, startY, endX, endY) {
    if (!this.sotMask) return false
    for (let y = startY; y < endY; y++) {
      for (let x = startX; x < endX; x++) {
        if (this.sotMask[y]?.[x]?.type === 'water') {
          return true
        }
      }
    }
    return false
  }

  refreshChunkInvariants(chunk, mapGrid) {
    let containsWater = false
    for (let y = chunk.startY; y < chunk.endY && !containsWater; y++) {
      for (let x = chunk.startX; x < chunk.endX; x++) {
        if (mapGrid[y]?.[x]?.type === 'water') {
          containsWater = true
          break
        }
      }
    }
    chunk.containsWater = containsWater
    chunk.containsAnimatedWaterSot = this.chunkContainsAnimatedWaterSot(
      chunk.startX,
      chunk.startY,
      chunk.endX,
      chunk.endY
    )
    chunk.invariantsValid = true
  }

  updateChunkCache(chunk, mapGrid, useTexture, currentWaterFrame, options = {}) {
    const {
      skipWaterBase = false,
      skipWaterSot = false,
      precomputedState = null,
      countHit = true,
      countMiss = true
    } = options
    const state = precomputedState || this.getChunkRenderState(
      chunk,
      mapGrid,
      useTexture,
      currentWaterFrame,
      options
    )

    if (!state.needsRedraw) {
      if (countHit) {
        this.frameChunkStats.chunkHits++
      }
      return false
    }

    if (!chunk.canvas && chunk.preparedRaster) {
      chunk.canvas = document.createElement('canvas')
      chunk.canvas.addEventListener('contextlost', chunk.onContextLost)
      chunk.canvas.addEventListener('contextrestored', chunk.onContextRestored)
    }
    if (chunk.canvas && !chunk.ctx) chunk.ctx = chunk.canvas.getContext('2d')
    if (!chunk.ctx || chunk.contextLost || chunk.ctx.isContextLost?.()) {
      chunk.everRendered = false
      return null
    }

    if (countMiss) {
      if (!chunk.everRendered) {
        this.frameChunkStats.chunkMisses++
      } else {
        this.frameChunkStats.chunkRedraws++
      }
    }

    const tileWidth = chunk.endX - chunk.startX
    const tileHeight = chunk.endY - chunk.startY
    const density = chunk.preparedRaster?.density || 1
    const width = Math.ceil((tileWidth * TILE_SIZE + chunk.padding * 2 + 1) * density)
    const height = Math.ceil((tileHeight * TILE_SIZE + chunk.padding * 2 + 1) * density)
    const stagingToken = this.reserveChunkRaster(chunk, getTerrainRasterBytes(width, height))
    if (!stagingToken) return null
    const profilerToken = renderProfiler.startSpan(PROFILER_SPAN_IDS.CHUNK_REBUILD)
    try {
      const topologyChanged =
        !chunk.invariantsValid ||
        chunk.lastTopologyRevision !== chunk.revisionSnapshot.topology ||
        chunk.lastSotMaskVersion !== this.sotMaskVersion
      if (topologyChanged) this.refreshChunkInvariants(chunk, mapGrid)

      if (chunk.canvas.width !== width || chunk.canvas.height !== height) {
        chunk.canvas.width = width
        chunk.canvas.height = height
        chunk.ctx = chunk.canvas.getContext('2d')
      } else {
        chunk.ctx.clearRect(0, 0, width, height)
      }
      if (!chunk.ctx || chunk.contextLost || chunk.ctx.isContextLost?.()) {
        chunk.everRendered = false
        return null
      }

      chunk.ctx.setTransform?.(density, 0, 0, density, 0, 0)
      chunk.ctx.imageSmoothingEnabled = false
      const pageAssets = new Set()
      this.collectingPageAssets = pageAssets
      this.rasterBakeCount++
      const drewGround = this.drawBaseLayer(
        chunk.ctx,
        mapGrid,
        chunk.startX,
        chunk.startY,
        chunk.endX,
        chunk.endY,
        chunk.offsetX,
        chunk.offsetY,
        useTexture,
        currentWaterFrame,
        { skipWaterBase, skipWaterSot, skipResourceOverlays: Boolean(chunk.preparedRaster) }
      )
      if (drewGround === false || chunk.contextLost || chunk.ctx.isContextLost?.()) {
        chunk.everRendered = false
        return null
      }
      // BUG-49a6d11da6814285a1da05031574f83e: keep a 1px opaque ground bleed inside the
      // page padding so a subpixel rounding gap at a page boundary can never
      // expose the black canvas background. Invisible in the normal case:
      // the neighbouring page's opaque content overdraws the bleed.
      this.bleedTerrainPageEdges(chunk, width, height, density)
      if (chunk.preparedRaster) {
        const previous = chunk.preparedRaster.image
        if (previous && previous !== chunk.canvas) previous.close?.()
        chunk.preparedRaster.image = chunk.canvas
        chunk.preparedRaster.revision = (chunk.preparedRaster.revision || 0) + 1
      }
      this.pageDependencies.replacePage(chunk.key, pageAssets)
      chunk.lastPreparationJob = createStaticPagePreparationJob({
        pageKey: chunk.key,
        mapGeneration: this.terrainRevisions.mapGeneration,
        densityGeneration: this.densityGeneration,
        tier: this.terrainSpriteTier,
        pageRevision: chunk.revisionSnapshot.asset,
        bounds: { startX: chunk.startX, startY: chunk.startY, endX: chunk.endX, endY: chunk.endY },
        assetRevisions: this.pageDependencies.snapshotForPage(chunk.key, this.terrainSpriteTier)
      })
    } catch (error) {
      // The failed redraw cleared or partly overwrote this page. Reset its
      // backing store/state and never publish it as a complete cached image.
      chunk.everRendered = false
      chunk.canvas.width = 1
      chunk.canvas.height = 1
      chunk.residentToken?.release()
      chunk.residentToken = null
      chunk.residentBytes = 0
      throw error
    } finally {
      this.collectingPageAssets = null
      stagingToken.release()
      renderProfiler.endSpan(profilerToken)
    }

    const waterAnimationEnabled = USE_PROCEDURAL_WATER_RENDERING || this.textureManager.waterFrames.length > 0
    const hasWaterAnimation = waterAnimationEnabled && (
      (chunk.containsWater && !skipWaterBase) ||
      (chunk.containsAnimatedWaterSot && !skipWaterSot)
    )
    const waterFrameIndex = hasWaterAnimation ? this.textureManager.waterFrameIndex : null
    chunk.lastUseTexture = useTexture
    chunk.lastIntegratedSignature = this.textureManager.integratedRenderSignature
    chunk.lastProceduralWaterEnabled = USE_PROCEDURAL_WATER_RENDERING
    chunk.lastWaterEffectTone = WATER_EFFECT_TONE
    chunk.lastWaterEffectSaturation = WATER_EFFECT_SATURATION
    chunk.lastWaterEffectZoom = WATER_EFFECT_ZOOM
    chunk.lastSotMaskVersion = this.sotMaskVersion
    chunk.lastSkipWaterBase = skipWaterBase
    chunk.lastSkipWaterSot = skipWaterSot
    chunk.containsWaterAnimation = hasWaterAnimation
    chunk.lastWaterFrameIndex = hasWaterAnimation ? waterFrameIndex : null
    chunk.lastMapGeneration = this.terrainRevisions.mapGeneration
    chunk.lastTopologyRevision = chunk.revisionSnapshot.topology
    chunk.lastSurfaceRevision = chunk.revisionSnapshot.surface
    chunk.lastWaterRevision = chunk.revisionSnapshot.water
    chunk.lastResourceRevision = chunk.revisionSnapshot.resource
    chunk.lastDecalRevision = chunk.revisionSnapshot.decal
    chunk.lastAssetRevision = chunk.revisionSnapshot.asset
    chunk.lastLayoutRevision = chunk.revisionSnapshot.layout
    chunk.everRendered = true
    this.updateTerrainByteTelemetry()
    return true
  }

  drawChunkFallback(ctx, mapGrid, scrollOffset, startX, startY, endX, endY, options = {}) {
    const useTexture = USE_TEXTURES && this.textureManager.allTexturesLoaded
    const currentWaterFrame = this.textureManager.waterFrames.length
      ? this.textureManager.getCurrentWaterFrame()
      : null

    this.drawBaseLayer(
      ctx,
      mapGrid,
      startX,
      startY,
      endX,
      endY,
      scrollOffset.x,
      scrollOffset.y,
      useTexture,
      currentWaterFrame,
      options
    )
    this.frameChunkStats.chunkFallbacks++
  }

  queueWarmChunksAroundViewport(mapGrid, startChunkX, startChunkY, endChunkX, endChunkY, mapWidth, mapHeight, useTexture, currentWaterFrame, options, scrollDelta) {
    if (!this.canUseOffscreen) return
    const directionX = Math.sign(scrollDelta.x || 0)
    const directionY = Math.sign(scrollDelta.y || 0)
    const discovery = this.warmDiscoveryState
    if (
      discovery.startChunkX === startChunkX &&
      discovery.startChunkY === startChunkY &&
      discovery.endChunkX === endChunkX &&
      discovery.endChunkY === endChunkY &&
      discovery.directionX === directionX &&
      discovery.directionY === directionY &&
      discovery.mutationGeneration === this.terrainRevisions.mutationGeneration &&
      discovery.mapGeneration === this.terrainRevisions.mapGeneration
    ) {
      return
    }
    // Jobs from an obsolete viewport must not consume a page reservation or
    // displace terrain needed by the current camera. Discovery is boundary-
    // gated, so this does not allocate or clear queues on ordinary hit frames.
    this.chunkWarmQueue.clear()
    discovery.startChunkX = startChunkX
    discovery.startChunkY = startChunkY
    discovery.endChunkX = endChunkX
    discovery.endChunkY = endChunkY
    discovery.directionX = directionX
    discovery.directionY = directionY
    discovery.mutationGeneration = this.terrainRevisions.mutationGeneration
    discovery.mapGeneration = this.terrainRevisions.mapGeneration

    const chunkColumns = Math.ceil(mapWidth / this.chunkSize)
    const chunkRows = Math.ceil(mapHeight / this.chunkSize)
    const warmRadius = this.mobileMemoryProfile ? 1 : 2

    for (let chunkY = Math.max(0, startChunkY - warmRadius); chunkY < Math.min(chunkRows, endChunkY + warmRadius); chunkY++) {
      const chunkStartY = chunkY * this.chunkSize
      const chunkEndY = Math.min(mapHeight, chunkStartY + this.chunkSize)
      for (let chunkX = Math.max(0, startChunkX - warmRadius); chunkX < Math.min(chunkColumns, endChunkX + warmRadius); chunkX++) {
        if (chunkX >= startChunkX && chunkX < endChunkX && chunkY >= startChunkY && chunkY < endChunkY) {
          continue
        }
        const chunkStartX = chunkX * this.chunkSize
        const chunkEndX = Math.min(mapWidth, chunkStartX + this.chunkSize)
        const key = this.getChunkKey(chunkX, chunkY)
        const existingChunk = this.chunkCache.get(key)
        if (existingChunk) {
          const state = this.getChunkRenderState(existingChunk, mapGrid, useTexture, currentWaterFrame, options)
          if (!state.needsRedraw) continue
        }

        const aheadX = directionX !== 0 && ((directionX > 0 && chunkX >= endChunkX) || (directionX < 0 && chunkX < startChunkX))
        const aheadY = directionY !== 0 && ((directionY > 0 && chunkY >= endChunkY) || (directionY < 0 && chunkY < startChunkY))
        const priority = aheadX || aheadY ? 3 : 1
        this.queueChunkForWarm(
          mapGrid,
          chunkX,
          chunkY,
          chunkStartX,
          chunkStartY,
          chunkEndX,
          chunkEndY,
          useTexture,
          currentWaterFrame,
          options,
          priority
        )
      }
    }
  }

  renderTiles(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, gameState, options = {}) {
    const { skipWaterBase = false, skipWaterSot = false, prewarmStaticTerrain = false } = options
    // Disable image smoothing to prevent antialiasing gaps between tiles
    ctx.imageSmoothingEnabled = false

    const useTexture = USE_TEXTURES && this.textureManager.allTexturesLoaded
    const currentWaterFrame = this.textureManager.waterFrames.length
      ? this.textureManager.getCurrentWaterFrame()
      : null

    if (this.canUseOffscreen) {
      this.ensureCacheValidity(mapGrid, useTexture)
    }

    // Ensure SOT mask is computed after cache invalidation, otherwise the first
    // render after a map/texture change would throw away a freshly computed mask.
    if (!this.sotMask) {
      this.computeSOTMask(mapGrid)
    }

    if (!this.canUseOffscreen) {
      this.frameChunkStats.directTilePasses++
      this.drawBaseLayer(
        ctx,
        mapGrid,
        startTileX,
        startTileY,
        endTileX,
        endTileY,
        scrollOffset.x,
        scrollOffset.y,
        useTexture,
        currentWaterFrame,
        { skipWaterBase, skipWaterSot }
      )
      // FEAT-4876a677595045ad8d7b27d0f6b36866 — fixture layer over direct tiles.
      drawRelief(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY)
      this.drawElevationFixtureLayer(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, gameState)
      ctx.imageSmoothingEnabled = true
      return
    }

    const mapWidth = mapGrid[0]?.length || 0
    const mapHeight = mapGrid.length
    const scrollDelta = this.scrollDelta
    scrollDelta.x = this.hasLastScrollOffset ? scrollOffset.x - this.lastScrollOffset.x : 0
    scrollDelta.y = this.hasLastScrollOffset ? scrollOffset.y - this.lastScrollOffset.y : 0
    const isScrolling = Math.abs(scrollDelta.x) > 0.5 || Math.abs(scrollDelta.y) > 0.5
    this.decorativeCameraMoving = isScrolling
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
    const fadeDecorations = gameState?.decorativeFadeEnabled !== false
    if (isScrolling && this.mobileMemoryProfile) {
      this.deferChunkWarmUntil = now + 90
    }

    const startChunkX = Math.max(0, Math.floor(startTileX / this.chunkSize))
    const startChunkY = Math.max(0, Math.floor(startTileY / this.chunkSize))
    const endChunkX = Math.ceil(endTileX / this.chunkSize)
    const endChunkY = Math.ceil(endTileY / this.chunkSize)
    const activeChunkKeys = this.activeChunkKeys
    activeChunkKeys.clear()
    // Pin the entire viewport before any allocation can evict a cached page.
    for (let y = startChunkY; y < endChunkY && y * this.chunkSize < mapHeight; y++) {
      for (let x = startChunkX; x < endChunkX && x * this.chunkSize < mapWidth; x++) {
        activeChunkKeys.add(this.getChunkKey(x, y))
      }
    }
    const chunkOptions = this.chunkOptions
    chunkOptions.skipWaterBase = skipWaterBase
    chunkOptions.skipWaterSot = skipWaterSot

    if (prewarmStaticTerrain) {
      this.prewarmStaticChunks(mapGrid, useTexture, currentWaterFrame, chunkOptions)
    }

    this.queueWarmChunksAroundViewport(
      mapGrid,
      startChunkX,
      startChunkY,
      endChunkX,
      endChunkY,
      mapWidth,
      mapHeight,
      useTexture,
      currentWaterFrame,
      chunkOptions,
      scrollDelta
    )

    for (let chunkY = startChunkY; chunkY < endChunkY; chunkY++) {
      const chunkStartY = chunkY * this.chunkSize
      if (chunkStartY >= mapHeight) break
      const chunkEndY = Math.min(mapHeight, chunkStartY + this.chunkSize)

      for (let chunkX = startChunkX; chunkX < endChunkX; chunkX++) {
        const chunkStartX = chunkX * this.chunkSize
        if (chunkStartX >= mapWidth) break
        const chunkEndX = Math.min(mapWidth, chunkStartX + this.chunkSize)

        const chunk = this.getOrCreateChunk(chunkX, chunkY, chunkStartX, chunkStartY, chunkEndX, chunkEndY)
        this.chunkWarmQueue.delete(chunk.key)

        if ((!chunk.preparedRaster && (!chunk.canvas || !chunk.ctx)) || chunk.contextLost || chunk.ctx?.isContextLost?.()) {
          chunk.everRendered = false
          this.frameChunkStats.directTilePasses++
          this.drawBaseLayer(
            ctx,
            mapGrid,
            chunkStartX,
            chunkStartY,
            chunkEndX,
            chunkEndY,
            scrollOffset.x,
            scrollOffset.y,
            useTexture,
            currentWaterFrame,
            chunkOptions
          )
          continue
        }

        const state = this.getChunkRenderState(chunk, mapGrid, useTexture, currentWaterFrame, chunkOptions)
        if (this.canDeferAssetOnlyRefresh(chunk, state, useTexture, chunkOptions)) {
          // Keep the last complete page visible. The high-priority bounded warm
          // job replaces it atomically after a complete cooperative bake.
          this.queueChunkForWarm(
            mapGrid, chunkX, chunkY, chunkStartX, chunkStartY, chunkEndX, chunkEndY,
            useTexture, currentWaterFrame, chunkOptions, 3
          )
          const drawX = chunkStartX * TILE_SIZE - scrollOffset.x - chunk.padding
          const drawY = chunkStartY * TILE_SIZE - scrollOffset.y - chunk.padding
          this.frameChunkStats.chunksDrawn++
          if (!options.gpuStaticGround) this.drawChunkRaster(ctx, chunk, drawX, drawY)
          if (chunk.preparedRaster) this.drawResourceOverlays(ctx, mapGrid, chunkStartX, chunkStartY, chunkEndX, chunkEndY, scrollOffset.x, scrollOffset.y, useTexture, true)
          continue
        }
        const updateOptions = this.chunkUpdateOptions
        updateOptions.skipWaterBase = skipWaterBase
        updateOptions.skipWaterSot = skipWaterSot
        updateOptions.precomputedState = state
        if (!chunk.preparedRaster && chunk.everRendered && !this.chunkTerrainCanvasUsable(chunk)) {
          chunk.everRendered = false
        }
        const rendered = this.updateChunkCache(chunk, mapGrid, useTexture, currentWaterFrame, updateOptions)
        if (rendered === null) {
          // Draw the complete current terrain at the selected quality instead
          // of a stale/empty canvas, without exceeding the resident byte cap.
          this.drawChunkFallback(ctx, mapGrid, scrollOffset, chunkStartX, chunkStartY, chunkEndX, chunkEndY, chunkOptions)
          if (!chunk.everRendered) {
            this.releaseChunkResources(chunk)
            this.chunkCache.delete(chunk.key)
          }
          continue
        }

        // Share the exact camera translation with entities and GPU water.
        // Rounding terrain alone introduces a relative one-pixel scroll jiggle.
        const drawX = chunkStartX * TILE_SIZE - scrollOffset.x - chunk.padding
        const drawY = chunkStartY * TILE_SIZE - scrollOffset.y - chunk.padding
        this.frameChunkStats.chunksDrawn++
        if (!options.gpuStaticGround) this.drawChunkRaster(ctx, chunk, drawX, drawY)
        if (chunk.preparedRaster) this.drawResourceOverlays(ctx, mapGrid, chunkStartX, chunkStartY, chunkEndX, chunkEndY, scrollOffset.x, scrollOffset.y, useTexture, true)
      }
    }

    // FEAT-4876a677595045ad8d7b27d0f6b36866 — decorative elevation fixture.
    // Drawn after every ground page and before the decoration pass so the
    // existing road, water, rock and decoration art stays in front.
    drawRelief(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY)
    this.drawElevationFixtureLayer(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, gameState)

    // Ground pages include padding beyond their tile bounds. Composite every
    // decoration after all ground pages, otherwise the next page's padding
    // paints over decorations at seams and crops multi-page sprites.
    for (const key of activeChunkKeys) {
      const chunk = this.chunkCache.get(key)
      if (!chunk?.everRendered || chunk.contextLost) continue
      this.drawPreparedDecorations(ctx, chunk, mapGrid, useTexture,
        chunk.startX * TILE_SIZE - scrollOffset.x - chunk.padding,
        chunk.startY * TILE_SIZE - scrollOffset.y - chunk.padding, now, fadeDecorations)
    }

    this.evictOldChunks(activeChunkKeys)

    // Work that left the viewport is no longer eligible for scarce idle time.
    // Completed canvases stay resident in the normal chunk cache, so returning
    // before eviction can display them without another bake.
    for (const [key, entry] of this.decorativeWarmQueue) {
      if (activeChunkKeys.has(key)) continue
      this.discardDecorativePreparation(entry)
    }

    // Re-enable image smoothing for other rendering
    ctx.imageSmoothingEnabled = true
  }

  renderDynamicWaterLayer(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, options = {}) {
    const { drawBase = true, drawSot = true } = options
    if (!drawBase && !drawSot) return

    if (!this.sotMask) {
      this.computeSOTMask(mapGrid)
    }

    if (USE_PROCEDURAL_WATER_RENDERING) {
      this.cpuWaterPass.render(ctx, {
        mapGrid,
        sotMask: this.sotMask,
        topologyRevision: this.terrainRevisions.store?.getGeneration(RENDER_REVISION_DOMAINS.WATER)
          || this.sotMaskVersion,
        scrollOffset,
        startX: startTileX,
        startY: startTileY,
        endX: endTileX,
        endY: endTileY,
        drawBase,
        drawSot,
        tone: WATER_EFFECT_TONE,
        saturation: WATER_EFFECT_SATURATION,
        zoom: WATER_EFFECT_ZOOM
      })
      return
    }

    const useTexture = USE_TEXTURES && this.textureManager.allTexturesLoaded
    const currentWaterFrame = this.textureManager.waterFrames.length
      ? this.textureManager.getCurrentWaterFrame()
      : null

    const sotApplied = new Set()
    ctx.imageSmoothingEnabled = false

    for (let y = startTileY; y < endTileY; y++) {
      for (let x = startTileX; x < endTileX; x++) {
        const tile = mapGrid[y]?.[x]
        if (!tile) continue
        const screenX = x * TILE_SIZE - scrollOffset.x
        const screenY = y * TILE_SIZE - scrollOffset.y

        if (drawBase && ((tile.type === 'water' && !tile.airstripStreet) ||
          (tile.type === 'street' && this.isStreetWaterTransitionTile(mapGrid, x, y)))) {
          this.drawTileBase(ctx, x, y, 'water', screenX, screenY, useTexture, currentWaterFrame)
        }

        const sotInfo = this.sotMask[y]?.[x]
        if (drawSot && sotInfo?.type === 'water' && tile.type !== 'street') {
          this.drawSOT(ctx, x, y, sotInfo.orientation, scrollOffset, useTexture, sotApplied, 'water', currentWaterFrame)
        }
      }
    }

    ctx.imageSmoothingEnabled = true
  }

  useOrganicTerrain(useTexture) {
    // The organic terrain is always the ground. Custom sprite sheets only add
    // decorations (and optional custom ground tiles) on top of it.
    return Boolean(useTexture && this.organicTerrain?.ready)
  }

  // Called while baking static terrain chunks, below decorative overlays.
  drawGroundDetail(ctx, mapGrid, x, y, screenX, screenY) {
    if (!this.textureManager.hasGroundDetails) return false
    const detail = this.textureManager.getGroundDetailForMapTile(mapGrid, x, y)
    if (!detail) return false
    const alpha = ctx.globalAlpha
    ctx.globalAlpha = alpha * 0.55
    const drawn = this.drawIntegratedTileImage(ctx, detail, screenX, screenY)
    ctx.globalAlpha = alpha
    return drawn
  }

  drawIntegratedLandOverlay(ctx, mapGrid, tile, x, y, screenX, screenY) {
    if (!this.textureManager.integratedSpriteSheetMode || (tile?.type !== 'land' && tile?.type !== 'water') || tile.airstripStreet) return false
    if (tile.type === 'water' && !this.textureManager.hasShoreDecorations) return false
    const overlay = this.textureManager.getIntegratedTileForMapTile(tile.type, x, y, { mapGrid })
    if (overlay?.tags?.includes('passable') && !overlay.tags.includes('decorative')) {
      const drawn = this.drawIntegratedTileImage(ctx, overlay, screenX, screenY)
      this.drawGroundDetail(ctx, mapGrid, x, y, screenX, screenY)
      return drawn
    }
    this.drawGroundDetail(ctx, mapGrid, x, y, screenX, screenY)
    return this.drawIntegratedTileImage(ctx, overlay, screenX, screenY)
  }

  createSatellitePatchRenderer(mapGrid) {
    const height = mapGrid.length
    const width = mapGrid[0].length
    const useTexture = USE_TEXTURES && this.textureManager.allTexturesLoaded
    const waterFrame = this.textureManager.waterFrames.length ? this.textureManager.getCurrentWaterFrame() : null
    return (ctx, patch, outputWidth, outputHeight) => {
      this.attachMutationStore(mapGrid)
      ctx.save()
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.beginPath()
        ctx.rect(patch.left, patch.top, patch.width, patch.height)
        ctx.clip()
        ctx.clearRect(patch.left, patch.top, patch.width, patch.height)
        ctx.setTransform(outputWidth / (width * TILE_SIZE), 0, 0, outputHeight / (height * TILE_SIZE), 0, 0)
        this.drawBaseLayer(ctx, mapGrid, patch.startX, patch.startY, patch.endX, patch.endY, 0, 0, useTexture, waterFrame)
        this.drawDecorativeLayer(ctx, mapGrid, patch.startX, patch.startY, patch.endX, patch.endY, 0, 0, useTexture)
      } finally {
        ctx.restore()
      }
    }
  }

  renderSatelliteTerrain(ctx, mapGrid) {
    const height = mapGrid.length
    const width = mapGrid[0].length
    const useTexture = USE_TEXTURES && this.textureManager.allTexturesLoaded
    const waterFrame = this.textureManager.waterFrames.length ? this.textureManager.getCurrentWaterFrame() : null
    this.attachMutationStore(mapGrid)
    ctx.setTransform(ctx.canvas.width / (width * TILE_SIZE), 0, 0, ctx.canvas.height / (height * TILE_SIZE), 0, 0)
    this.drawBaseLayer(ctx, mapGrid, 0, 0, width, height, 0, 0, useTexture, waterFrame)
    this.drawDecorativeLayer(ctx, mapGrid, 0, 0, width, height, 0, 0, useTexture)
  }

  drawBaseLayer(ctx, mapGrid, startTileX, startTileY, endTileX, endTileY, offsetX, offsetY, useTexture, currentWaterFrame, options = {}) {
    const { skipWaterBase = false, skipWaterSot = false, skipResourceOverlays = false } = options
    if (!mapGrid.length || !mapGrid[0]?.length) return

    // Ensure SOT mask is computed
    if (!this.sotMask) {
      this.computeSOTMask(mapGrid)
    }

    let completeGround = true
    const sotApplied = new Set()
    const scrollOffset = { x: offsetX, y: offsetY }
    const previousGroupingMap = this.groupingMapGrid
    const previousDrawingDecorations = this.drawingDecorations
    this.drawingDecorations = false
    this.groupingMapGrid = mapGrid

    try {
      for (let y = startTileY; y < endTileY; y++) {
        for (let x = startTileX; x < endTileX; x++) {
          const tile = mapGrid[y][x]
          const visualTileType = tile?.airstripStreet ? 'land' : tile.type
          const screenX = x * TILE_SIZE - offsetX
          const screenY = y * TILE_SIZE - offsetY

          if (!(skipWaterBase && visualTileType === 'water')) {
            if (this.drawTileBase(ctx, x, y, visualTileType, screenX, screenY, useTexture, currentWaterFrame) === false) completeGround = false
          }

          // Use precomputed SOT mask instead of computing neighbors each frame.
          // Water tiles can also host inverse SOT so enclosed islands smooth inward.
          if (this.sotMask[y]?.[x] && !this.useOrganicTerrain(useTexture)) {
            const sotInfo = this.sotMask[y][x]
            if (visualTileType === 'street') {
              continue
            }
            if (skipWaterSot && sotInfo.type === 'water') {
              if (skipWaterBase && visualTileType !== 'water') {
                this.clearTriangleArea(ctx, screenX, screenY, TILE_SIZE, sotInfo.orientation)
              }
              continue
            }
            this.drawSOT(ctx, x, y, sotInfo.orientation, scrollOffset, useTexture, sotApplied, sotInfo.type, currentWaterFrame)
          }

        }
      }
      // Coastline transitions are a ground underlay: they must cover water but
      // remain beneath organic rock/cliffs, tile decals and all entities.
      const completeShoreline = !useTexture || !this.useOrganicTerrain(useTexture) ||
        this.drawOrganicLandTransitions(ctx, mapGrid, startTileX, startTileY, endTileX, endTileY, offsetX, offsetY)
      if (useTexture && this.organicTerrain?.ready) {
        const organicGround = this.useOrganicTerrain(useTexture)
        const terracedCliffs = this.organicTerrain.cliffs?.complete && this.organicTerrain.cliffs.naturalWidth
        // IMP-18cc3a34151f4a6b8861ccb947089972 — sample downscaled road and cliff art
        // consistently. Nearest-neighbor ties at half texels can round in
        // opposite directions on a padded chunk and a full-map canvas.
        // At native density sample a prepared fringe, not a rescaled atlas
        // rectangle whose subpixel filtering can differ across chunk offsets.
        const matrix = ctx.getTransform?.()
        const nativeFringeRaster = matrix?.a === 1 && matrix.d === 1 && matrix.b === 0 && matrix.c === 0 &&
          Number.isInteger(matrix.e - offsetX) && Number.isInteger(matrix.f - offsetY)
        const smoothing = ctx.imageSmoothingEnabled
        ctx.imageSmoothingEnabled = true
        try {
          // Two-cell halo rebuilds the same overlapping sprites on either side of
          // chunk boundaries. Surface revisions invalidate both chunks.
          for (const type of ['street', 'rock']) {
            if (type === 'street' && !organicGround) continue
            if (type === 'rock' && terracedCliffs) {
              this.organicTerrain.drawCliffs(ctx, mapGrid, startTileX, startTileY, endTileX, endTileY, offsetX, offsetY, TILE_SIZE)
              continue
            }
            for (let y = Math.max(0, startTileY - 2); y < Math.min(mapGrid.length, endTileY + 2); y++) {
              for (let x = Math.max(0, startTileX - 2); x < Math.min(mapGrid[0].length, endTileX + 2); x++) {
                const tile = mapGrid[y][x]
                if (type === 'street' && (tile.type === 'land' || tile.type === 'water') && !tile.airstripStreet) {
                  this.organicTerrain.drawRoadFringe(ctx, mapGrid, x, y, x * TILE_SIZE - offsetX, y * TILE_SIZE - offsetY, TILE_SIZE, nativeFringeRaster)
                }
                if (tile.type !== type || tile.airstripStreet) continue
                const sx = x * TILE_SIZE - offsetX
                const sy = y * TILE_SIZE - offsetY
                if (type === 'street') this.organicTerrain.drawRoad(ctx, mapGrid, x, y, sx, sy, TILE_SIZE)
                else this.organicTerrain.drawRock(ctx, mapGrid, x, y, sx, sy, TILE_SIZE)
              }
            }
          }
        } finally {
          ctx.imageSmoothingEnabled = smoothing
        }
      }
      if (!skipResourceOverlays) this.drawResourceOverlays(ctx, mapGrid, startTileX, startTileY, endTileX, endTileY, offsetX, offsetY, useTexture)
      return completeGround && completeShoreline
    } finally {
      this.drawingDecorations = previousDrawingDecorations
      this.groupingMapGrid = previousGroupingMap
    }
  }

  drawResourceOverlays(ctx, mapGrid, startTileX, startTileY, endTileX, endTileY, offsetX, offsetY, useTexture, clipToPage = false) {
    let clipped = false
    try {
      for (let y = startTileY; y < endTileY; y++) for (let x = startTileX; x < endTileX; x++) {
        const tile = mapGrid[y][x]
        if (!tile.ore && !tile.seedCrystal && !tile.sulfur && !tile.decal) continue
        if (clipToPage && !clipped) {
          // Match the original page's fixed padded raster boundary. Empty
          // resource pages do no clipping or drawing at all.
          ctx.save()
          ctx.beginPath()
          ctx.rect(startTileX * TILE_SIZE - offsetX - this.chunkPadding, startTileY * TILE_SIZE - offsetY - this.chunkPadding,
            (endTileX - startTileX) * TILE_SIZE + this.chunkPadding * 2 + 1, (endTileY - startTileY) * TILE_SIZE + this.chunkPadding * 2 + 1)
          ctx.clip()
          clipped = true
        }
        const screenX = x * TILE_SIZE - offsetX, screenY = y * TILE_SIZE - offsetY
        this.drawTileDecalOverlay(ctx, tile, x, y, screenX, screenY, mapGrid)
        if (tile.seedCrystal) {
          this.drawCrystalGlow(ctx, 'seedCrystal', tile.seedCrystalDensity || tile.oreDensity || 1, x, y, screenX, screenY)
          this.drawSeedOverlay(ctx, x, y, screenX, screenY, useTexture, tile.seedCrystalDensity || tile.oreDensity || 1)
        } else if (tile.ore) {
          this.drawCrystalGlow(ctx, 'ore', tile.oreDensity || 1, x, y, screenX, screenY)
          this.drawOreOverlay(ctx, x, y, screenX, screenY, useTexture, tile.oreDensity || 1)
        } else if (tile.sulfur) {
          this.drawCrystalGlow(ctx, 'sulfur', tile.sulfurDensity || 1, x, y, screenX, screenY)
          this.drawSulfurOverlay(ctx, x, y, screenX, screenY, useTexture, tile.sulfurDensity || 1)
        }
      }
    } finally {
      if (clipped) ctx.restore()
    }
  }

  drawDecorativeLayer(ctx, mapGrid, startTileX, startTileY, endTileX, endTileY, offsetX, offsetY, useTexture) {
    if (!this.useOrganicTerrain(useTexture)) return
    const previousDrawingDecorations = this.drawingDecorations
    this.drawingDecorations = true
    try {
      for (let y = startTileY; y < endTileY; y++) {
        for (let x = startTileX; x < endTileX; x++) {
          const tile = mapGrid[y][x]
          const screenX = x * TILE_SIZE - offsetX
          const screenY = y * TILE_SIZE - offsetY
          if (!this.drawIntegratedLandOverlay(ctx, mapGrid, tile, x, y, screenX, screenY)) {
            this.organicTerrain.drawDecoration(ctx, mapGrid, x, y, screenX, screenY, TILE_SIZE, this.sotMask[y]?.[x])
          }
        }
      }
    } finally {
      this.drawingDecorations = previousDrawingDecorations
    }
  }

  drawOrganicLandTransition(ctx, mapGrid, tileX, tileY, screenX, screenY) {
    const tile = mapGrid?.[tileY]?.[tileX]
    if (!tile || tile.airstripStreet) return
    // A coastal street is backed by water. Continue the neighbouring
    // shoreline beneath its transparent corners, never beneath a deck.
    if (tile.type !== 'water' && !(tile.type === 'street' && !tile.bridge &&
      this.isStreetWaterTransitionTile(mapGrid, tileX, tileY))) return
    const mask = shorelineCornerMask(mapGrid, tileX, tileY)
    if (!mask) return
    for (const [dx, dy] of SHORE_SOURCE_OFFSETS) {
      const source = mapGrid[tileY + dy]?.[tileX + dx]
      if (!source?.airstripStreet && (source?.type === 'land' || source?.type === 'rock')) {
        return this.organicTerrain.drawBiomeShore(ctx, tileX, tileY, screenX, screenY, TILE_SIZE,
          mask, source.shorelineBiome || shoreMaterial(mapGrid, tileX, tileY, source.biome || 'grass'))
      }
    }

  }

  drawOrganicLandTransitions(ctx, mapGrid, startTileX, startTileY, endTileX, endTileY, offsetX, offsetY) {
    let complete = true
    for (let y = startTileY; y < endTileY; y++) for (let x = startTileX; x < endTileX; x++) {
      if (this.drawOrganicLandTransition(ctx, mapGrid, x, y, x * TILE_SIZE - offsetX, y * TILE_SIZE - offsetY) === false) complete = false
    }
    return complete
  }

  drawIntegratedTileImage(ctx, integratedTile, screenX, screenY) {
    if (!integratedTile?.image || !integratedTile?.rect || integratedTile.cityOverlayOnly) return false
    const { image, rect } = integratedTile
    if (integratedTile.sheetPath) this.collectingPageAssets?.add(integratedTile.sheetPath)
    const rotation = integratedTile.rotation || 0
    if (rotation) {
      // Rotated source offsets were prepared with the footprint. Each cell
      // rotates about its center, equivalent to rotating the complete group.
      ctx.save()
      ctx.translate(screenX + TILE_SIZE / 2, screenY + TILE_SIZE / 2)
      ctx.rotate(rotation * Math.PI / 180)
      ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, -TILE_SIZE / 2, -TILE_SIZE / 2, TILE_SIZE, TILE_SIZE)
      ctx.restore()
      return true
    }
    ctx.drawImage(
      image,
      rect.x,
      rect.y,
      rect.width,
      rect.height,
      screenX,
      screenY,
      TILE_SIZE + 1,
      TILE_SIZE + 1
    )
    return true
  }

  drawIntegratedBiomeTransition(ctx, integratedTile, screenX, screenY, tileX, tileY, blend) {
    if (!integratedTile?.image || !integratedTile?.rect || !this.canUseOffscreen) return false
    if (!this.integratedBiomeBlendCanvas) {
      this.integratedBiomeBlendCanvas = document.createElement('canvas')
      this.integratedBiomeBlendCanvas.width = this.integratedBiomeBlendCanvas.height = TILE_SIZE
    }
    const blendContext = this.integratedBiomeBlendContext ||= this.integratedBiomeBlendCanvas.getContext('2d')
    if (!blendContext) return false
    const mask = Array.isArray(blend.cornerWeights) && blend.cornerWeights.length === 4
      ? this.organicTerrain.getBiomeTransitionMask(TILE_SIZE, blend.cornerWeights, blend.underlayWeights)
      : this.organicTerrain.getBiomeBlendMask(TILE_SIZE, tileX, tileY, blend)
    if (!mask) return false
    blendContext.clearRect(0, 0, TILE_SIZE, TILE_SIZE)
    this.drawIntegratedTileImage(blendContext, integratedTile, 0, 0)
    blendContext.globalCompositeOperation = 'destination-in'
    blendContext.drawImage(mask, 0, 0)
    blendContext.globalCompositeOperation = 'source-over'
    ctx.drawImage(this.integratedBiomeBlendCanvas, screenX, screenY)
    return true
  }

  clearTriangleArea(ctx, screenX, screenY, size, orientation) {
    const offset = getSotDrawOffset(orientation)
    const drawX = screenX + offset.x
    const drawY = screenY + offset.y
    const drawSize = size + 1
    ctx.save()
    ctx.beginPath()
    switch (orientation) {
      case 'top-left':
        ctx.moveTo(drawX, drawY)
        ctx.lineTo(drawX + drawSize, drawY)
        ctx.lineTo(drawX, drawY + drawSize)
        break
      case 'top-right':
        ctx.moveTo(drawX + drawSize, drawY)
        ctx.lineTo(drawX, drawY)
        ctx.lineTo(drawX + drawSize, drawY + drawSize)
        break
      case 'bottom-left':
        ctx.moveTo(drawX, drawY + drawSize)
        ctx.lineTo(drawX, drawY)
        ctx.lineTo(drawX + drawSize, drawY + drawSize)
        break
      case 'bottom-right':
        ctx.moveTo(drawX + drawSize, drawY + drawSize)
        ctx.lineTo(drawX, drawY + drawSize)
        ctx.lineTo(drawX + drawSize, drawY)
        break
      default:
        ctx.restore()
        return
    }
    ctx.closePath()
    ctx.clip()
    ctx.clearRect(drawX, drawY, drawSize, drawSize)
    ctx.restore()
  }

  drawFallbackTileBase(ctx, tileX, tileY, type, screenX, screenY, _useTexture, _currentWaterFrame) {
    if (type === 'water') {
      this.drawProceduralWater(ctx, screenX, screenY, TILE_SIZE + 1, tileX, tileY)
      return
    }

    ctx.fillStyle = TILE_COLORS[type]
    ctx.fillRect(screenX, screenY, TILE_SIZE + 1, TILE_SIZE + 1)
  }

  drawTileBase(ctx, tileX, tileY, type, screenX, screenY, useTexture, currentWaterFrame) {
    const mapGrid = Array.isArray(this.groupingMapGrid) ? this.groupingMapGrid : undefined
    if (type === 'rock' && useTexture && this.organicTerrain?.ready) {
      return this.drawTileBase(ctx, tileX, tileY, 'land', screenX, screenY, useTexture, currentWaterFrame)
    }
    if (this.useOrganicTerrain(useTexture) && ['land', 'street', 'rock'].includes(type)) {
      if (type === 'street' && this.isStreetWaterTransitionTile(mapGrid, tileX, tileY)) return
      return this.organicTerrain.drawGrass(ctx, tileX, tileY, screenX, screenY, TILE_SIZE, mapGrid?.[tileY]?.[tileX])
    }
    if (type === 'street') {
      if (this.textureManager.integratedSpriteSheetMode) {
        const biomeUnderlayTile = mapGrid
          ? this.textureManager.getIntegratedTileForMapTile('land', tileX, tileY, { mapGrid, biomeTag: mapGrid[tileY]?.[tileX]?.biome, includeDecorations: false })
          : this.textureManager.getIntegratedTileForMapTile('land', tileX, tileY)
        if (!this.drawIntegratedTileImage(ctx, biomeUnderlayTile, screenX, screenY)) {
          this.drawFallbackTileBase(ctx, tileX, tileY, 'land', screenX, screenY, useTexture, currentWaterFrame)
        }
      } else {
        this.drawFallbackTileBase(ctx, tileX, tileY, 'land', screenX, screenY, useTexture, currentWaterFrame)
      }

      const integratedStreetTile = mapGrid
        ? this.textureManager.getIntegratedTileForMapTile('street', tileX, tileY, { mapGrid })
        : this.textureManager.getIntegratedTileForMapTile('street', tileX, tileY)
      if (integratedStreetTile?.image && integratedStreetTile?.rect) {
        this.drawIntegratedTileImage(ctx, integratedStreetTile, screenX, screenY)
        return
      }

      this.drawFallbackTileBase(ctx, tileX, tileY, 'street', screenX, screenY, useTexture, currentWaterFrame)
      return
    }

    if (this.textureManager.integratedSpriteSheetMode) {
      const tileBiome = mapGrid?.[tileY]?.[tileX]?.biome
      const integratedTile = mapGrid
        ? this.textureManager.getIntegratedTileForMapTile(type, tileX, tileY, { mapGrid, biomeTag: tileBiome, includeDecorations: this.drawingDecorations !== false })
        : this.textureManager.getIntegratedTileForMapTile(type, tileX, tileY)
      if (integratedTile?.image && integratedTile?.rect) {
        if (type === 'land' && mapGrid && this.textureManager.hasGroundDetails && integratedTile.tags?.includes('decorative')) {
          this.drawFallbackTileBase(ctx, tileX, tileY, type, screenX, screenY, useTexture, currentWaterFrame)
          if (this.drawingDecorations) this.drawGroundDetail(ctx, mapGrid, tileX, tileY, screenX, screenY)
        }
        if (type === 'rock' && this.textureManager.integratedSpriteSheetMode) {
          const landTile = mapGrid
            ? this.textureManager.getIntegratedTileForMapTile('land', tileX, tileY, { mapGrid, biomeTag: tileBiome, includeDecorations: false })
            : this.textureManager.getIntegratedTileForMapTile('land', tileX, tileY)
          if (!this.drawIntegratedTileImage(ctx, landTile, screenX, screenY)) {
            this.drawFallbackTileBase(ctx, tileX, tileY, 'land', screenX, screenY, useTexture, currentWaterFrame)
          }
        }
        this.drawIntegratedTileImage(ctx, integratedTile, screenX, screenY)
        if (type === 'land' && mapGrid && integratedTile.tags?.includes('passable') && !integratedTile.tags.includes('decorative')) {
          if (this.drawingDecorations) this.drawGroundDetail(ctx, mapGrid, tileX, tileY, screenX, screenY)
        }
        const blend = mapGrid?.[tileY]?.[tileX]?.biomeBlend
        if (type === 'land' && blend?.biome && blend.alpha > 0) {
          if (blend.layers) {
            for (let i = 0; i < blend.layers.length; i++) {
              const layer = blend.layers[i]
              const blendTile = this.textureManager.getIntegratedTileForMapTile('land', tileX, tileY, { mapGrid, biomeTag: layer.biome })
              if (i === 0) this.drawIntegratedTileImage(ctx, blendTile, screenX, screenY)
              else this.drawIntegratedBiomeTransition(ctx, blendTile, screenX, screenY, tileX, tileY, layer)
            }
          } else {
            const blendTile = this.textureManager.getIntegratedTileForMapTile('land', tileX, tileY, { mapGrid, biomeTag: blend.biome })
            this.drawIntegratedBiomeTransition(ctx, blendTile, screenX, screenY, tileX, tileY, blend)
          }
        }
        return
      }
    }

    this.drawFallbackTileBase(ctx, tileX, tileY, type, screenX, screenY, useTexture, currentWaterFrame)
    if (type === 'land' && mapGrid && this.drawingDecorations) this.drawGroundDetail(ctx, mapGrid, tileX, tileY, screenX, screenY)
  }

  drawProceduralWater(ctx, screenX, screenY, size, tileX, tileY) {
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
    const t = now * 0.0018 * WATER_EFFECT_SPEED
    const originX = tileX * TILE_SIZE
    const originY = tileY * TILE_SIZE
    const zoom = Math.max(WATER_EFFECT_ZOOM, 0.001)
    const toneBlend = (WATER_EFFECT_TONE + 1) / 2
    const saturation = Math.max(0, WATER_EFFECT_SATURATION)
    const deepColor = applySaturation(mixColor([10, 46, 82], [24, 70, 76], toneBlend), saturation)
    const brightColor = applySaturation(mixColor([20, 99, 148], [33, 133, 110], toneBlend), saturation)
    const shimmerColor = applySaturation(mixColor([10, 20, 26], [12, 28, 18], toneBlend), saturation)
    const bandColor = applySaturation(mixColor([95, 176, 216], [94, 213, 180], toneBlend), saturation)
    const columnColor = applySaturation(mixColor([142, 221, 242], [151, 236, 202], toneBlend), saturation)

    ctx.fillStyle = toRgba(deepColor)
    ctx.fillRect(screenX, screenY, size, size)

    const bandCount = 5
    const bandHeight = size / (bandCount + 1)
    for (let i = 0; i < bandCount; i++) {
      const phase = t + originX * (0.026 / zoom) + originY * (0.029 / zoom) + i * 1.17
      const offset = Math.sin(phase) * 2
      const y = screenY + (i + 1) * bandHeight + offset
      const alpha = 0.22 + 0.08 * Math.sin(phase * 1.4)
      ctx.fillStyle = toRgba(bandColor, (Math.max(0.12, Math.min(0.36, alpha)) * WATER_EFFECT_STRENGTH).toFixed(3))
      ctx.fillRect(screenX, Math.floor(y), size, 1)
    }

    const xBandCount = 3
    const colWidth = size / (xBandCount + 1)
    for (let i = 0; i < xBandCount; i++) {
      const phase = t * 0.72 + originX * (0.031 / zoom) - originY * (0.026 / zoom) + i * 1.9
      const offset = Math.cos(phase) * 1.5
      const x = screenX + (i + 1) * colWidth + offset
      const alpha = 0.1 + 0.08 * Math.cos(phase * 1.7)
      ctx.fillStyle = toRgba(columnColor, (Math.max(0.05, Math.min(0.24, alpha)) * WATER_EFFECT_STRENGTH).toFixed(3))
      ctx.fillRect(Math.floor(x), screenY, 1, size)
    }

    const shimmer = 0.5 + 0.5 * Math.sin((originX - originY) * (0.03 / zoom) + t * 1.65)
    ctx.fillStyle = toRgba(brightColor, 0.16 + shimmer * 0.08 * WATER_EFFECT_STRENGTH)
    ctx.fillRect(screenX, screenY, size, size)
    ctx.fillStyle = toRgba(shimmerColor, 0.08 + shimmer * 0.05 * WATER_EFFECT_STRENGTH)
    ctx.fillRect(screenX, screenY, size, size)
  }

  getResourceSprite(type, tileX, tileY, density) {
    const level = Math.max(1, Math.min(5, Number.isFinite(density) ? Math.floor(density) : 1))
    const tile = (this.groupingMapGrid || this.terrainRevisions.mapGrid)?.[tileY]?.[tileX]
    const version = this.textureManager.integratedConfigVersion
    const defaults = this.textureManager.defaultCrystalTagBuckets
    const cached = tile && this.resourceSpriteCache.get(tile)
    if (cached && cached.type === type && cached.level === level && cached.version === version && cached.defaults === defaults) return cached.sprite
    const tags = 'density_' + level
    const sprite = type === 'seedCrystal'
      ? this.textureManager.selectCrystalTileByTags(['red', tags], tileX, tileY) ||
        this.textureManager.selectCrystalTileByTags(['ore', 'red', tags], tileX, tileY) ||
        this.textureManager.selectCrystalTileByTags(['ore', tags], tileX, tileY)
      : type === 'sulfur'
        ? this.textureManager.selectCrystalTileByTags(['yellow', tags], tileX, tileY)
        : this.textureManager.selectCrystalTileByTags(['ore', tags], tileX, tileY)
    if (tile && sprite?.image && sprite.rect) this.resourceSpriteCache.set(tile, { type, level, version, defaults, sprite })
    return sprite
  }

  drawOreOverlay(ctx, tileX, tileY, screenX, screenY, useTexture, density = 1) {
    const integratedTile = this.getResourceSprite('ore', tileX, tileY, density)
    if (integratedTile?.rect && integratedTile?.image) {
      this.drawIntegratedTileImage(ctx, integratedTile, screenX, screenY)
      return
    }

    ctx.fillStyle = TILE_COLORS.ore
    ctx.fillRect(screenX, screenY, TILE_SIZE + 1, TILE_SIZE + 1)
  }

  drawSulfurOverlay(ctx, tileX, tileY, screenX, screenY, useTexture, density = 1) {
    const integratedTile = this.getResourceSprite('sulfur', tileX, tileY, density)
    if (integratedTile?.rect && integratedTile?.image) {
      this.drawIntegratedTileImage(ctx, integratedTile, screenX, screenY)
      return
    }

    // Fallback while the crystal sheet is unavailable: keep the flat sulfur fill.
    ctx.fillStyle = TILE_COLORS.sulfur
    ctx.fillRect(screenX, screenY, TILE_SIZE + 1, TILE_SIZE + 1)
    ctx.fillStyle = '#C9A227'
    const inset = Math.max(2, Math.round(TILE_SIZE * (0.28 - Math.min(5, density) * 0.03)))
    ctx.fillRect(screenX + inset, screenY + inset, TILE_SIZE + 1 - inset * 2, TILE_SIZE + 1 - inset * 2)
  }

  drawSeedOverlay(ctx, tileX, tileY, screenX, screenY, useTexture, density = 1) {
    const integratedTile = this.getResourceSprite('seedCrystal', tileX, tileY, density)
    if (integratedTile?.rect && integratedTile?.image) {
      this.drawIntegratedTileImage(ctx, integratedTile, screenX, screenY)
      return
    }

    ctx.fillStyle = TILE_COLORS.seedCrystal
    ctx.fillRect(screenX, screenY, TILE_SIZE + 1, TILE_SIZE + 1)
  }

  drawTileDecalOverlay(ctx, tile, tileX, tileY, screenX, screenY, mapGrid = null) {
    if (!tile?.decal || typeof tile.decal !== 'object') return
    const tag = tile.decal.tag
    if (!tag) return
    // Older decals stay hidden while a structure or impassable decoration covers the tile.
    if (mapGrid && isDecalBlockedTile(mapGrid, tileX, tileY, tag)) return

    const variantSeed = Number.isFinite(tile.decal.variantSeed)
      ? tile.decal.variantSeed
      : ((tileX * 73856093) ^ (tileY * 19349663)) >>> 0

    const groupWidth = Math.max(1, Math.floor(tile.decal.groupWidth || 1))
    const groupHeight = Math.max(1, Math.floor(tile.decal.groupHeight || 1))
    const groupOriginX = Number.isFinite(tile.decal.groupOriginX) ? Math.floor(tile.decal.groupOriginX) : tileX
    const groupOriginY = Number.isFinite(tile.decal.groupOriginY) ? Math.floor(tile.decal.groupOriginY) : tileY
    const groupOffsetX = tileX - groupOriginX
    const groupOffsetY = tileY - groupOriginY

    // One record per live tile; unchanged frames do no catalog filtering or
    // selection allocations. Catalog identity changes also invalidate misses.
    const manager = this.textureManager
    let cached = this.decalSpriteCache.get(tile)
    if (!cached || cached.decal !== tile.decal || cached.tag !== tag ||
      cached.seed !== variantSeed || cached.width !== groupWidth || cached.height !== groupHeight ||
      cached.offsetX !== groupOffsetX || cached.offsetY !== groupOffsetY ||
      cached.signature !== manager.integratedRenderSignature ||
      cached.buckets !== manager.integratedTagBuckets ||
      cached.defaults !== manager.defaultCombatDecalTagBuckets ||
      cached.groups !== manager.integratedGroupedTagCatalog ||
      cached.defaultGroups !== manager.defaultCombatDecalGroupedTagCatalog) {
      let selected = null
      if (groupWidth > 1 || groupHeight > 1) {
        const groupOptions = {
          width: groupWidth,
          height: groupHeight,
          offsetX: groupOffsetX,
          offsetY: groupOffsetY,
          seed: variantSeed,
          includeDefaultDecals: true
        }
        if (tag === 'debris' && groupWidth === 3 && groupHeight === 3) {
          groupOptions.requiredAllTags = ['building_rubble']
        }
        selected = manager.selectGroupedTileVariant(tag, groupOptions)
        if (!selected?.rect && tag === 'debris' && groupWidth === 3 && groupHeight === 3) {
          selected = manager.selectGroupedTileVariant(tag, {
            ...groupOptions,
            requiredAllTags: undefined
          })
        }
      }
      if (!selected?.rect || !selected?.image) {
        const candidates = manager.getDecalTileCandidatesByTags([tag])
        selected = candidates?.length ? candidates[variantSeed % candidates.length] : null
      }
      cached = {
        decal: tile.decal, tag, seed: variantSeed,
        width: groupWidth, height: groupHeight, offsetX: groupOffsetX, offsetY: groupOffsetY,
        signature: manager.integratedRenderSignature,
        buckets: manager.integratedTagBuckets, defaults: manager.defaultCombatDecalTagBuckets,
        groups: manager.integratedGroupedTagCatalog, defaultGroups: manager.defaultCombatDecalGroupedTagCatalog,
        selected
      }
      this.decalSpriteCache.set(tile, cached)
    }
    const selected = cached.selected
    if (selected?.rect && selected?.image) {
      const { rect, image } = selected
      ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, screenX, screenY, TILE_SIZE + 1, TILE_SIZE + 1)
      return
    }

    ctx.save()
    ctx.globalAlpha = tag === 'debris' ? 0.4 : (tag === 'crater' ? 0.33 : 0.25)
    ctx.fillStyle = tag === 'debris' ? '#5a5244' : (tag === 'crater' ? '#2f2b28' : '#3f3a36')
    ctx.fillRect(screenX, screenY, TILE_SIZE + 1, TILE_SIZE + 1)
    ctx.restore()
  }

  // Ordinary late world effects can be painted after terrain fog. Seal only
  // uncharted cells once more before local presentation/HUD layers; this
  // neither changes visibility decisions nor hides explored terrain.
  paintFinalShadowOfWar(ctx, scrollOffset, width, height, gameState) {
    const visibilityMap = gameState?.visibilityMap
    if (!gameState?.shadowOfWarEnabled || !visibilityMap?.length) return
    const startX = Math.max(0, Math.floor(scrollOffset.x / TILE_SIZE))
    const startY = Math.max(0, Math.floor(scrollOffset.y / TILE_SIZE))
    const endX = Math.min(visibilityMap[0]?.length || 0, Math.ceil((scrollOffset.x + width) / TILE_SIZE))
    const endY = Math.min(visibilityMap.length, Math.ceil((scrollOffset.y + height) / TILE_SIZE))
    this.shadowOfWarOverlay.paintAuthoritativeRuns(ctx, scrollOffset, startX, startY, endX, endY, visibilityMap, false)
  }

  applyVisibilityOverlay(ctx, mapGrid, startTileX, startTileY, endTileX, endTileY, scrollOffset, gameState) {
    const visibilityMap = gameState?.visibilityMap
    const shadowEnabled = Boolean(gameState?.shadowOfWarEnabled && visibilityMap && visibilityMap.length)

    if (!shadowEnabled) return

    this.shadowOfWarOverlay.drawViewport(
      ctx,
      scrollOffset,
      startTileX,
      startTileY,
      endTileX,
      endTileY,
      visibilityMap
    )
  }

  /**
   * Draw a Smoothening Overlay Texture (SOT) on a single tile
   */
  drawSOT(ctx, tileX, tileY, orientation, scrollOffset, useTexture, sotApplied, type = 'street', _currentWaterFrame = null) {
    // Organic shores own the complete land alpha. A legacy water triangle
    // would punch an isolated hole behind the water-hosted feathered edge.
    if (this.useOrganicTerrain(useTexture) && type === 'water') return
    if (this.useOrganicTerrain(useTexture) && type !== 'water') {
      this.organicTerrain.drawTriangle(ctx, tileX, tileY, tileX * TILE_SIZE - scrollOffset.x,
        tileY * TILE_SIZE - scrollOffset.y, TILE_SIZE, orientation, type)
      return
    }
    const key = `${tileX},${tileY}`
    if (sotApplied.has(key)) return
    sotApplied.add(key)

    const screenX = tileX * TILE_SIZE - scrollOffset.x
    const screenY = tileY * TILE_SIZE - scrollOffset.y
    const offset = getSotDrawOffset(orientation)
    const drawX = screenX + offset.x
    const drawY = screenY + offset.y
    const drawSize = TILE_SIZE + 1

    ctx.save()
    ctx.beginPath()
    switch (orientation) {
      case 'top-left':
        ctx.moveTo(drawX, drawY)
        ctx.lineTo(drawX + drawSize, drawY)
        ctx.lineTo(drawX, drawY + drawSize)
        break
      case 'top-right':
        ctx.moveTo(drawX + drawSize, drawY)
        ctx.lineTo(drawX, drawY)
        ctx.lineTo(drawX + drawSize, drawY + drawSize)
        break
      case 'bottom-left':
        ctx.moveTo(drawX, drawY + drawSize)
        ctx.lineTo(drawX, drawY)
        ctx.lineTo(drawX + drawSize, drawY + drawSize)
        break
      case 'bottom-right':
        ctx.moveTo(drawX + drawSize, drawY + drawSize)
        ctx.lineTo(drawX, drawY + drawSize)
        ctx.lineTo(drawX + drawSize, drawY)
        break
    }
    ctx.closePath()
    ctx.clip()

    if (type === 'water') {
      const integratedWaterTile = this.textureManager.integratedSpriteSheetMode
        ? this.textureManager.getIntegratedTileForMapTile('water', tileX, tileY)
        : null
      if (!this.drawIntegratedTileImage(ctx, integratedWaterTile, drawX, drawY)) {
        this.drawProceduralWater(ctx, drawX, drawY, drawSize, tileX, tileY)
      }
    } else if (type === 'street') {
      const fullStreetTile = this.textureManager.selectFullStreetTileForSOT?.(tileX, tileY)
      if (fullStreetTile?.image && fullStreetTile?.rect) {
        this.drawIntegratedTileImage(ctx, fullStreetTile, drawX, drawY)
      }
    } else if (type === 'land') {
      const mapGrid = Array.isArray(this.groupingMapGrid) ? this.groupingMapGrid : undefined
      const sourceCoord = (() => {
        if (!mapGrid?.length) return { x: tileX, y: tileY }
        const mapHeight = mapGrid.length
        const mapWidth = mapGrid[0]?.length || 0
        const pick = (x, y) => {
          if (x < 0 || y < 0 || x >= mapWidth || y >= mapHeight) return null
          const tile = mapGrid[y]?.[x]
          if (!tile || (tile.type !== 'land' && tile.type !== 'street')) return null
          return { x, y }
        }
        switch (orientation) {
          case 'top-left':
            return pick(tileX - 1, tileY) || pick(tileX, tileY - 1) || { x: tileX, y: tileY }
          case 'top-right':
            return pick(tileX + 1, tileY) || pick(tileX, tileY - 1) || { x: tileX, y: tileY }
          case 'bottom-left':
            return pick(tileX - 1, tileY) || pick(tileX, tileY + 1) || { x: tileX, y: tileY }
          case 'bottom-right':
            return pick(tileX + 1, tileY) || pick(tileX, tileY + 1) || { x: tileX, y: tileY }
          default:
            return { x: tileX, y: tileY }
        }
      })()
      const integratedLandTile = this.textureManager.integratedSpriteSheetMode
        ? (mapGrid
          ? this.textureManager.getIntegratedTileForMapTile('land', sourceCoord.x, sourceCoord.y, { mapGrid })
          : this.textureManager.getIntegratedTileForMapTile('land', sourceCoord.x, sourceCoord.y))
        : null
      if (!this.drawIntegratedTileImage(ctx, integratedLandTile, drawX, drawY)) {
        ctx.fillStyle = TILE_COLORS[type]
        ctx.fill()
      }
    } else {
      const integratedTile = this.textureManager.getIntegratedTileForMapTile(type, tileX, tileY)
      if (!this.drawIntegratedTileImage(ctx, integratedTile, drawX, drawY)) {
        ctx.fillStyle = TILE_COLORS[type]
        ctx.fill()
      }
    }
    ctx.restore()
  }

  renderGrid(ctx, startTileX, startTileY, endTileX, endTileY, scrollOffset, gameState) {
    // Draw grid lines only if zoomed in closely enough for better performance
    if (TILE_SIZE > 8 && gameState.gridVisible) { // Only draw grid when tiles are big enough to see and grid is enabled
      const visibilityMap = gameState.shadowOfWarEnabled ? gameState.visibilityMap : null
      const clipToVisibility = Boolean(visibilityMap?.length)
      if (clipToVisibility) {
        // Debug grid remains visible on visible terrain only, never on
        // explored-hidden or uncharted tiles. This reads existing flags.
        ctx.save()
        ctx.beginPath()
        for (let y = startTileY; y < endTileY; y++) {
          let run = -1
          for (let x = startTileX; x <= endTileX; x++) {
            if (x < endTileX && visibilityMap[y]?.[x]?.visible && visibilityMap[y]?.[x]?.discovered) {
              if (run < 0) run = x
            } else if (run >= 0) {
              ctx.rect(run * TILE_SIZE - scrollOffset.x, y * TILE_SIZE - scrollOffset.y, (x - run) * TILE_SIZE, TILE_SIZE)
              run = -1
            }
          }
        }
        ctx.clip()
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.1)'
      ctx.beginPath()

      // Draw vertical grid lines
      for (let x = startTileX; x <= endTileX; x++) {
        const lineX = x * TILE_SIZE - scrollOffset.x
        ctx.moveTo(lineX, startTileY * TILE_SIZE - scrollOffset.y)
        ctx.lineTo(lineX, endTileY * TILE_SIZE - scrollOffset.y)
      }

      // Draw horizontal grid lines
      for (let y = startTileY; y <= endTileY; y++) {
        const lineY = y * TILE_SIZE - scrollOffset.y
        ctx.moveTo(startTileX * TILE_SIZE - scrollOffset.x, lineY)
        ctx.lineTo(endTileX * TILE_SIZE - scrollOffset.x, lineY)
      }

      ctx.stroke()
      if (clipToVisibility) ctx.restore()
    }
  }

  renderOccupancyMap(ctx, occupancyMap, startTileX, startTileY, endTileX, endTileY, scrollOffset, gameState, units = gameState.units) {
    if (!gameState.occupancyVisible || !occupancyMap) return

    const mode = gameState.occupancyMapViewMode || 'players'
    const mineOverlay = this.buildMineOverlay(mode, gameState.mines)
    const navalOverlay = this.navalOccupancyOverlay
    navalOverlay.clear()
    const width = occupancyMap[0]?.length || 0
    for (const unit of units || []) {
      if (!unit?.isNaval || unit.health <= 0 || unit.embarkedOnId) continue
      const x = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
      const y = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
      if (x >= startTileX && x < endTileX && y >= startTileY && y < endTileY) {
        navalOverlay.add(y * width + x)
      }
    }

    for (let y = startTileY; y < endTileY; y++) {
      for (let x = startTileX; x < endTileX; x++) {
        if (y < 0 || y >= occupancyMap.length || x < 0 || x >= occupancyMap[0].length) continue

        const rawOccupancy = occupancyMap[y][x]
        const fixedOccupied = hasFixedOccupancy(rawOccupancy)
        const movableOccupied = hasMovableOccupancy(rawOccupancy) || navalOverlay.has(y * width + x)
        const tileKey = `${x},${y}`
        const mineBlocked = mineOverlay && mineOverlay.has(tileKey)
        const tile = gameState?.mapGrid?.[y]?.[x]
        const buildOnlyStreet = Boolean(tile?.buildOnlyOccupied) && tile?.type === 'street'
        const water = tile?.type === 'water' && !tile.building && !tile.seedCrystal
        if (fixedOccupied || movableOccupied || mineBlocked || buildOnlyStreet || water) {
          const tileX = x * TILE_SIZE - scrollOffset.x
          const tileY = y * TILE_SIZE - scrollOffset.y
          if (movableOccupied) {
            ctx.fillStyle = 'rgba(255, 140, 0, 0.55)'
          } else if ((water || (buildOnlyStreet && !fixedOccupied)) && !mineBlocked) {
            ctx.fillStyle = 'rgba(255, 255, 0, 0.35)'
          } else {
            ctx.fillStyle = 'rgba(255, 0, 0, 0.3)'
          }
          ctx.fillRect(tileX, tileY, TILE_SIZE, TILE_SIZE)
        }
      }
    }
  }

  buildMineOverlay(mode, mines) {
    if (!mode || mode === 'off' || !Array.isArray(mines) || mines.length === 0) return null

    const overlay = new Set()
    const showAll = mode === 'players'
    const specialOwner = showAll ? null : mode

    mines.forEach(mine => {
      if (!mine || !mine.active) return
      if (showAll || mine.owner === specialOwner) {
        overlay.add(`${mine.tileX},${mine.tileY}`)
      }
    })

    return overlay
  }

  /**
   * Render only the SOT (Smoothening Overlay Texture) overlays without base tiles.
   * Used when GPU rendering handles base tiles but SOT still needs 2D canvas rendering.
   * Also renders ore/seed overlays after SOT to ensure correct z-order (SOT below ore).
   */
  renderSOTOverlays(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, options = {}) {
    const { skipWaterSot = false, gpuRenderedResources = false, gpuRenderedStreetTerrain = false } = options
    // Ensure SOT mask is computed
    if (!this.sotMask) {
      this.computeSOTMask(mapGrid)
    }

    const useTexture = USE_TEXTURES && this.textureManager.allTexturesLoaded
    const currentWaterFrame = this.textureManager.waterFrames.length
      ? this.textureManager.getCurrentWaterFrame()
      : null

    const sotApplied = new Set()
    const previousGroupingMap = this.groupingMapGrid
    this.groupingMapGrid = mapGrid

    // When GPU renders the base layer, repaint street tiles on CPU using the new street-sheet
    // pipeline so this works even while Custom sprite sheets is disabled.
    for (let y = startTileY; y < endTileY; y++) {
      for (let x = startTileX; x < endTileX; x++) {
        const tile = mapGrid[y][x]
        const visualTileType = tile?.airstripStreet ? 'land' : tile.type
        if (visualTileType !== 'street' || gpuRenderedStreetTerrain) continue
        const screenX = x * TILE_SIZE - scrollOffset.x
        const screenY = y * TILE_SIZE - scrollOffset.y
        this.drawTileBase(ctx, x, y, 'street', screenX, screenY, useTexture, currentWaterFrame)
      }
    }

    // Match the CPU terrain order when the GPU supplies the base water/ground:
    // coastline material belongs above water and below every remaining terrain
    // overlay and entity pass.
    if (useTexture && this.useOrganicTerrain(useTexture)) {
      this.drawOrganicLandTransitions(ctx, mapGrid, startTileX, startTileY, endTileX, endTileY, scrollOffset.x, scrollOffset.y)
    }

    // First pass: render all SOT overlays.
    // Street-type SOT is generated only for full-street cluster corners on terrain tiles.
    // Allow water SOT on street-hosted tiles so coastline smoothing still works against the
    // street underlay terrain.
    for (let y = startTileY; y < endTileY; y++) {
      for (let x = startTileX; x < endTileX; x++) {
        const tile = mapGrid[y][x]
        const visualTileType = tile?.airstripStreet ? 'land' : tile.type
        if (this.sotMask[y]?.[x] && !(this.useOrganicTerrain(useTexture) && this.sotMask[y][x].type !== 'water')) {
          const sotInfo = this.sotMask[y][x]
          if (visualTileType === 'street') {
            continue
          }
          if (skipWaterSot && sotInfo.type === 'water') {
            continue
          }
          this.drawSOT(ctx, x, y, sotInfo.orientation, scrollOffset, useTexture, sotApplied, sotInfo.type, currentWaterFrame)
        }
      }
    }

    // Second pass: render ore/seed overlays on top of SOT to maintain correct z-order
    for (let y = startTileY; y < endTileY; y++) {
      for (let x = startTileX; x < endTileX; x++) {
        const tile = mapGrid[y][x]
        const screenX = x * TILE_SIZE - scrollOffset.x
        const screenY = y * TILE_SIZE - scrollOffset.y

        this.drawTileDecalOverlay(ctx, tile, x, y, screenX, screenY, mapGrid)

        if (tile.seedCrystal) {
          this.drawCrystalGlow(ctx, 'seedCrystal', tile.seedCrystalDensity || tile.oreDensity || 1, x, y, screenX, screenY)
          if (gpuRenderedResources && !this.shouldRenderCrystalOverlayOnCpu(tile, x, y)) {
            continue
          }
          this.drawSeedOverlay(ctx, x, y, screenX, screenY, useTexture, tile.seedCrystalDensity || tile.oreDensity || 1)
        } else if (tile.ore) {
          this.drawCrystalGlow(ctx, 'ore', tile.oreDensity || 1, x, y, screenX, screenY)
          if (gpuRenderedResources && !this.shouldRenderCrystalOverlayOnCpu(tile, x, y)) {
            continue
          }
          this.drawOreOverlay(ctx, x, y, screenX, screenY, useTexture, tile.oreDensity || 1)
        } else if (tile.sulfur) {
          this.drawCrystalGlow(ctx, 'sulfur', tile.sulfurDensity || 1, x, y, screenX, screenY)
          this.drawSulfurOverlay(ctx, x, y, screenX, screenY, useTexture, tile.sulfurDensity || 1)
        }
      }
    }
    this.groupingMapGrid = previousGroupingMap
  }

  shouldRenderCrystalOverlayOnCpu(tile, tileX, tileY) {
    if (!tile || (!tile.ore && !tile.seedCrystal)) return false
    if (CRYSTAL_GLOW_ENABLED) return true
    const density = Math.max(
      1,
      Math.min(
        5,
        Number.isFinite(tile.seedCrystalDensity)
          ? Math.floor(tile.seedCrystalDensity)
          : (Number.isFinite(tile.oreDensity) ? Math.floor(tile.oreDensity) : 1)
      )
    )

    const integratedTile = tile.seedCrystal
      ? (
        this.textureManager.selectCrystalTileByTags(['red', 'density_' + density], tileX, tileY)
          || this.textureManager.selectCrystalTileByTags(['ore', 'red', 'density_' + density], tileX, tileY)
          || this.textureManager.selectCrystalTileByTags(['ore', 'density_' + density], tileX, tileY)
      )
      : this.textureManager.selectCrystalTileByTags(['ore', 'density_' + density], tileX, tileY)

    if (!integratedTile?.rect || !integratedTile?.image) {
      return false
    }

    return integratedTile.image !== this.textureManager.primarySpriteSheetImage
  }

  drawCrystalGlow(ctx, type, density, tileX, tileY, screenX, screenY) {
    if (!CRYSTAL_GLOW_ENABLED || !this.canUseOffscreen) return
    this.crystalGlowRenderer.draw(ctx, type, density, tileX, tileY, screenX, screenY, this.crystalGlowTime, this.createGlowCanvas)
  }

  // IMP-8f89c5e3326c44369d19b17a7a7faeb6: erase dark oil behind the exact published decoration pages
  // and existing crystal silhouettes. The caller supplies destination-out on
  // the transparent oil-only surface; terrain, fog and flames are untouched.
  maskOilForeground(ctx, mapGrid, scrollOffset, gameCanvas, gameState) {
    if (!mapGrid?.[0]) return
    const { width, height } = getCanvasLogicalSize(gameCanvas)
    const startX = Math.max(0, Math.floor(scrollOffset.x / TILE_SIZE) - 1)
    const startY = Math.max(0, Math.floor(scrollOffset.y / TILE_SIZE) - 1)
    const endX = Math.min(mapGrid[0]?.length || 0, Math.ceil((scrollOffset.x + width) / TILE_SIZE) + 1)
    const endY = Math.min(mapGrid.length, Math.ceil((scrollOffset.y + height) / TILE_SIZE) + 1)
    const useTexture = USE_TEXTURES && this.textureManager.allTexturesLoaded
    const previousGroupingMap = this.groupingMapGrid
    this.groupingMapGrid = mapGrid
    ctx.save()
    try {
      // Do not reveal silhouettes in fogged tiles through the ink's fringe.
      if (gameState?.shadowOfWarEnabled) {
        ctx.beginPath()
        for (let y = startY; y < endY; y++) {
          for (let x = startX; x < endX; x++) {
            if (gameState.visibilityMap?.[y]?.[x]?.visible) ctx.rect(x * TILE_SIZE - scrollOffset.x, y * TILE_SIZE - scrollOffset.y, TILE_SIZE, TILE_SIZE)
          }
        }
        ctx.clip()
      }
      // Match the native nearest-neighbour terrain resource raster.
      ctx.imageSmoothingEnabled = false
      for (let y = startY; y < endY; y++) {
        for (let x = startX; x < endX; x++) {
          const tile = mapGrid[y][x]
          const sx = x * TILE_SIZE - scrollOffset.x
          const sy = y * TILE_SIZE - scrollOffset.y
          if (tile.seedCrystal) this.drawSeedOverlay(ctx, x, y, sx, sy, useTexture, tile.seedCrystalDensity || tile.oreDensity || 1)
          else if (tile.ore) this.drawOreOverlay(ctx, x, y, sx, sy, useTexture, tile.oreDensity || 1)
          else if (tile.sulfur) this.drawSulfurOverlay(ctx, x, y, sx, sy, useTexture, tile.sulfurDensity || 1)
        }
      }
      // Use the actually painted page and fade, not a second decoration bake.
      for (const { chunk, drawX, drawY, alpha } of this.oilForegroundPages) {
        if (!chunk.decorativeCanvas) continue
        ctx.globalAlpha = alpha
        ctx.drawImage(chunk.decorativeCanvas, drawX, drawY)
      }
    } finally {
      ctx.restore()
      this.groupingMapGrid = previousGroupingMap
    }
  }

  render(ctx, mapGrid, scrollOffset, gameCanvas, gameState, occupancyMap = null, options = {}) {
    const { skipBaseLayer = false, skipWaterSot = false, skipWaterBase = false, separateWaterLayer = false } = options || {}
    // Guard against empty or invalid mapGrid
    if (!mapGrid || !Array.isArray(mapGrid) || mapGrid.length === 0 || !mapGrid[0]) {
      return
    }
    this.resetFrameChunkStats()
    this.oilForegroundPages.length = 0
    this.captureOilForeground = Boolean(gameState?.oilTrails?.length)
    this.crystalGlowTime = typeof performance !== 'undefined' ? performance.now() : Date.now()
    this.dynamicWaterLandBlendEnabled = gameState?.dynamicWaterLandBlendEnabled !== false
    // Calculate visible tile range - improved for better performance
    const startTileX = Math.max(0, Math.floor(scrollOffset.x / TILE_SIZE))
    const startTileY = Math.max(0, Math.floor(scrollOffset.y / TILE_SIZE))
    const { width: logicalCanvasWidth, height: logicalCanvasHeight } = getCanvasLogicalSize(gameCanvas)
    const tilesX = Math.ceil(logicalCanvasWidth / TILE_SIZE) + 1
    const tilesY = Math.ceil(logicalCanvasHeight / TILE_SIZE) + 1
    const endTileX = Math.min(mapGrid[0].length, startTileX + tilesX)
    const endTileY = Math.min(mapGrid.length, startTileY + tilesY)

    if (!skipBaseLayer) {
      const waterBeforeTerrain = separateWaterLayer && this.useOrganicTerrain(USE_TEXTURES && this.textureManager.allTexturesLoaded)
      // Animated water goes beneath cached alpha shorelines, matching the GPU
      // layering. Drawing it afterwards erases every shoreline on water cells.
      if (waterBeforeTerrain && (!skipWaterBase || !skipWaterSot)) {
        this.renderDynamicWaterLayer(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, {
          drawBase: !skipWaterBase, drawSot: !skipWaterSot
        })
      }
      this.renderTiles(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, gameState, {
        skipWaterBase: separateWaterLayer ? true : skipWaterBase,
        skipWaterSot: separateWaterLayer ? true : skipWaterSot,
        prewarmStaticTerrain: separateWaterLayer || (skipWaterBase && skipWaterSot),
        gpuStaticGround: options.gpuStaticGround
      })
      if (separateWaterLayer && !waterBeforeTerrain && (!skipWaterBase || !skipWaterSot)) {
        this.renderDynamicWaterLayer(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, {
          drawBase: !skipWaterBase,
          drawSot: !skipWaterSot
        })
      }
    } else {
      // When GPU renders base tiles, we still need to render SOT overlays with 2D canvas
      this.renderSOTOverlays(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, {
        skipWaterSot,
        gpuRenderedResources: Boolean(options?.gpuRenderedResources)
      })
      // FEAT-4876a677595045ad8d7b27d0f6b36866 — fixture over the GPU ground.
      drawRelief(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY)
      this.drawElevationFixtureLayer(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY, gameState)
    }
    renderBridges(ctx, mapGrid, scrollOffset, startTileX, startTileY, endTileX, endTileY)
    // Tracks belong to the terrain: fog must obscure them before entities render.
    ctx.save()
    const opacityLevel = gameState?.entityImageOpacityLevel
    ctx.globalAlpha *= opacityLevel === 1 ? 0.5 : (opacityLevel === 2 ? 0 : 1)
    this.trackMarksRenderer.render(ctx, scrollOffset, gameState)
    ctx.restore()
    this.applyVisibilityOverlay(ctx, mapGrid, startTileX, startTileY, endTileX, endTileY, scrollOffset, gameState)
    if (!isZenModeEnabled()) {
      this.renderGrid(ctx, startTileX, startTileY, endTileX, endTileY, scrollOffset, gameState)
      this.renderOccupancyMap(ctx, occupancyMap, startTileX, startTileY, endTileX, endTileY, scrollOffset, gameState, options.units)
    }
    this.frameChunkStats.chunkCacheSize = this.chunkCache.size
    this.frameChunkStats.chunkWarmQueueSize = this.chunkWarmQueue.size
    this.frameChunkStats.warmBacklog = this.chunkWarmQueue.size
    this.frameChunkStats.warmExpiredJobs = this.chunkWarmQueue.expiredJobs
    this.frameChunkStats.warmCancelledJobs = this.chunkWarmQueue.cancelledJobs
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
    this.frameChunkStats.warmMaxJobAgeMs = this.chunkWarmQueue.getOldestAge(now)
    this.updateTerrainByteTelemetry()
    renderDiagnostics.addCounter(RENDER_COUNTER_IDS.BACKLOG, this.chunkWarmQueue.size)
    for (const key of this.chunkStatKeys) {
      this.lastFrameChunkStats[key] = this.frameChunkStats[key]
    }
    this.lastScrollOffset.x = scrollOffset.x
    this.lastScrollOffset.y = scrollOffset.y
    this.hasLastScrollOffset = true
  }
}

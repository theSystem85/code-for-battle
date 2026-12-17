import { describe, it, expect, vi } from 'vitest'
import { MapRenderer } from '../../src/rendering/mapRenderer.js'
import { GameWebGLRenderer } from '../../src/rendering/webglRenderer.js'

describe('MapRenderer water rendering', () => {
  const makeTextureManager = () => ({
    integratedSpriteSheetMode: false,
    allTexturesLoaded: false,
    tileTextureCache: { land: [] },
    waterFrames: [{ id: 'legacy-water-frame' }],
    getCurrentWaterFrame: () => ({ id: 'legacy-water-frame' }),
    getTileVariation: () => 0,
    integratedRenderSignature: 'sig',
    getIntegratedTileForMapTile: vi.fn(() => null)
  })

  it('[U02663] uses procedural water for base water tiles instead of water frame assets', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const ctx = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: '#000'
    }

    mapRenderer.drawTileBase(ctx, 5, 6, 'water', 100, 120, false, null)

    expect(ctx.drawImage).not.toHaveBeenCalled()
    expect(ctx.fillRect).toHaveBeenCalled()
  })

  it('[U02664] renders a land transition over a water tile, including land SOT corners', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    mapRenderer.sotMask = [[null, { orientation: 'top-left', type: 'land' }], [null, null]]
    mapRenderer.organicTerrain.drawBiomeTransition = vi.fn()
    mapRenderer.organicTerrain.drawBiomeShore = vi.fn()
    const mapGrid = [
      [{ type: 'land', biome: 'sand' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }]
    ]

    mapRenderer.drawOrganicLandTransition({}, mapGrid, 1, 0, 20, 0)

    expect(mapRenderer.organicTerrain.drawBiomeTransition).not.toHaveBeenCalled()
    expect(mapRenderer.organicTerrain.drawBiomeShore).toHaveBeenCalledWith(
      expect.anything(), 1, 0, 20, 0, expect.any(Number), 9, 'sand'
    )
  })

  it('[U02665] treats rock as shoreline land and uses its sand underlay', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const waterGrid = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => ({ type: 'water' })))
    waterGrid[1][2] = { type: 'rock', biome: 'snow', shorelineBiome: 'sand' }
    waterGrid[2][1] = { type: 'rock', biome: 'snow', shorelineBiome: 'sand' }
    const sot = mapRenderer.computeSOTForTile(waterGrid, 2, 2, 5, 5, 'water')
    expect(sot).toEqual({ orientation: 'top-left', type: 'land' })

    mapRenderer.sotMask = Array.from({ length: 5 }, () => Array(5).fill(null))
    mapRenderer.sotMask[2][2] = sot
    mapRenderer.organicTerrain.drawBiomeShore = vi.fn()
    mapRenderer.drawOrganicLandTransition({}, waterGrid, 2, 2, 64, 64)

    expect(mapRenderer.organicTerrain.drawBiomeShore).toHaveBeenCalledWith(
      expect.anything(), 2, 2, 64, 64, expect.any(Number), 11, 'sand'
    )
  })

  it('[U02666] draws the natural shore underneath a connected street corner in the organic road pass', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'street' }, { type: 'street' }, { type: 'water' }],
      [{ type: 'street' }, { type: 'water' }, { type: 'land', biome: 'sand' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }]
    ]
    mapRenderer.computeSOTMask(mapGrid)
    mapRenderer.organicTerrain.drawBiomeShore = vi.fn()
    mapRenderer.organicTerrain.drawTriangle = vi.fn()

    mapRenderer.drawOrganicLandTransition({}, mapGrid, 1, 1, 32, 32)
    expect(mapRenderer.organicTerrain.drawBiomeShore).toHaveBeenCalledWith(
      expect.anything(), 1, 1, 32, 32, expect.any(Number), 6, 'sand'
    )
    expect(mapRenderer.organicTerrain.drawTriangle).not.toHaveBeenCalled()

    mapRenderer.organicTerrain.drawRoadFringe({}, mapGrid, 1, 1, 32, 32, 32)
    expect(mapRenderer.organicTerrain.drawTriangle).toHaveBeenCalledExactlyOnceWith(
      expect.anything(), 1, 1, 32, 32, 32, 'top-left', 'street'
    )
  })

  it('[U07547] continues a dry bank through an approach corner without painting over the deck', () => {
    const renderer = new MapRenderer(makeTextureManager())
    renderer.organicTerrain.drawBiomeShore = vi.fn()
    const grid = [[{ type: 'land', biome: 'sand' }, { type: 'street' }, { type: 'water' }]]
    renderer.drawOrganicLandTransition({}, grid, 1, 0, 32, 0)
    expect(renderer.organicTerrain.drawBiomeShore).toHaveBeenCalledWith({}, 1, 0, 32, 0, 32, 9, 'sand')
    grid[0][1].bridge = {}
    renderer.drawOrganicLandTransition({}, grid, 1, 0, 32, 0)
    expect(renderer.organicTerrain.drawBiomeShore).toHaveBeenCalledTimes(1)
  })

  it('[U02667] omits the organic land underlay beneath shoreline street tiles', () => {
    const textureManager = { ...makeTextureManager(), allTexturesLoaded: true }
    const mapRenderer = new MapRenderer(textureManager)
    mapRenderer.organicTerrain.ready = true
    mapRenderer.organicTerrain.drawGrass = vi.fn()
    mapRenderer.groupingMapGrid = [[{ type: 'street' }, { type: 'water' }]]

    mapRenderer.drawTileBase({}, 0, 0, 'street', 0, 0, true, null)

    expect(mapRenderer.organicTerrain.drawGrass).not.toHaveBeenCalled()
  })

  it('[U02668] renders water beneath shoreline street tiles in the CPU water pass', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    mapRenderer.sotMask = [[null, null]]
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn()
    }

    mapRenderer.renderDynamicWaterLayer(ctx, [[{ type: 'street' }, { type: 'water' }]], { x: 0, y: 0 }, 0, 0, 2, 1)

    expect(mapRenderer.cpuWaterPass.runLength).toBeGreaterThan(0)
    expect(ctx.fillRect).toHaveBeenCalled()
  })

  it('[U02669] does not paint animated water over a land tile for the organic shoreline transition', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    mapRenderer.organicTerrain.drawBiomeTransition = vi.fn()

    mapRenderer.drawOrganicLandTransition({}, [[{ type: 'land' }, { type: 'water' }]], 0, 0, 0, 0)

    expect(mapRenderer.organicTerrain.drawBiomeTransition).not.toHaveBeenCalled()
  })

  it('[U02670] draws organic transitions above water but below cliffs and tile decals', () => {
    const textureManager = { ...makeTextureManager(), allTexturesLoaded: true }
    const mapRenderer = new MapRenderer(textureManager)
    mapRenderer.organicTerrain.ready = true
    mapRenderer.organicTerrain.cliffs = { complete: true, naturalWidth: 1 }
    mapRenderer.sotMask = [[null, null]]
    mapRenderer.drawTileBase = vi.fn()
    mapRenderer.drawOrganicLandTransitions = vi.fn()
    mapRenderer.organicTerrain.drawCliffs = vi.fn()
    mapRenderer.organicTerrain.drawDecoration = vi.fn()
    mapRenderer.drawTileDecalOverlay = vi.fn()
    const ctx = {}

    mapRenderer.drawBaseLayer(ctx, [[{ type: 'water' }, { type: 'rock', decal: { tag: 'crack' } }]], 0, 0, 2, 1, 0, 0, true, null)

    expect(mapRenderer.drawTileBase).toHaveBeenCalledWith(ctx, 0, 0, 'water', 0, 0, true, null)
    expect(mapRenderer.drawOrganicLandTransitions).toHaveBeenCalledWith(ctx, expect.any(Array), 0, 0, 2, 1, 0, 0)
    expect(mapRenderer.drawOrganicLandTransitions.mock.invocationCallOrder[0]).toBeGreaterThan(mapRenderer.drawTileBase.mock.invocationCallOrder[0])
    expect(mapRenderer.drawOrganicLandTransitions.mock.invocationCallOrder[0]).toBeLessThan(mapRenderer.organicTerrain.drawCliffs.mock.invocationCallOrder[0])
    expect(mapRenderer.organicTerrain.drawCliffs.mock.invocationCallOrder[0]).toBeLessThan(mapRenderer.drawTileDecalOverlay.mock.invocationCallOrder[0])
  })

  it('[U02671] keeps the chunk cache active for static CPU terrain over GPU water-only rendering', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    mapRenderer.canUseOffscreen = true
    mapRenderer.sotMask = [[null, null], [null, null]]
    const chunk = {
      canvas: { width: 42, height: 42 },
      ctx: { clearRect: vi.fn(), imageSmoothingEnabled: true },
      startX: 0,
      startY: 0,
      endX: 2,
      endY: 2,
      padding: 2,
      offsetX: -2,
      offsetY: -2
    }
    const ctx = {
      drawImage: vi.fn(),
      imageSmoothingEnabled: true
    }
    const mapGrid = [
      [{ type: 'street' }, { type: 'water' }],
      [{ type: 'land' }, { type: 'street' }]
    ]
    const updateChunkCache = vi.spyOn(mapRenderer, 'updateChunkCache').mockImplementation(() => {})
    vi.spyOn(mapRenderer, 'getOrCreateChunk').mockReturnValue(chunk)

    mapRenderer.renderTiles(ctx, mapGrid, { x: 0, y: 0 }, 0, 0, 2, 2, {}, {
      skipWaterBase: true,
      skipWaterSot: true
    })

    expect(updateChunkCache).toHaveBeenCalledWith(
      chunk,
      mapGrid,
      expect.any(Boolean),
      expect.anything(),
      expect.objectContaining({ skipWaterBase: true, skipWaterSot: true })
    )
    expect(ctx.drawImage).toHaveBeenCalledWith(chunk.canvas, -2, -2)
  })

  it('[U02672] reports chunk cache hits, misses, redraws, and drawn chunks for the last frame', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    mapRenderer.canUseOffscreen = true
    const ctx = {
      drawImage: vi.fn(),
      imageSmoothingEnabled: true
    }
    const mapGrid = [
      [{ type: 'land' }, { type: 'land' }],
      [{ type: 'land' }, { type: 'land' }]
    ]

    mapRenderer.renderTiles(ctx, mapGrid, { x: 0, y: 0 }, 0, 0, 2, 2, {}, {})
    const firstFrameStats = { ...mapRenderer.frameChunkStats }

    mapRenderer.resetFrameChunkStats()
    mapRenderer.renderTiles(ctx, mapGrid, { x: 0, y: 0 }, 0, 0, 2, 2, {}, {})
    const secondFrameStats = { ...mapRenderer.frameChunkStats }

    expect(firstFrameStats.chunksDrawn).toBe(1)
    expect(firstFrameStats.chunkMisses).toBe(1)
    expect(secondFrameStats.chunksDrawn).toBe(1)
    expect(secondFrameStats.chunkHits).toBe(1)

    mapGrid[0][0].type = 'street'
    mapRenderer.markTileDirty(0, 0)
    mapRenderer.resetFrameChunkStats()
    mapRenderer.renderTiles(ctx, mapGrid, { x: 0, y: 0 }, 0, 0, 2, 2, {}, {})

    expect(mapRenderer.frameChunkStats.chunkRedraws).toBe(1)
  })

  it('[U02673] keeps mixed water chunks static when dynamic water is rendered separately', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const ctx = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      imageSmoothingEnabled: true,
      fillStyle: '#000',
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn()
    }
    vi.spyOn(mapRenderer, 'applyVisibilityOverlay').mockImplementation(() => {})
    vi.spyOn(mapRenderer, 'renderGrid').mockImplementation(() => {})
    vi.spyOn(mapRenderer, 'renderOccupancyMap').mockImplementation(() => {})
    const canvas = document.createElement('canvas')
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 128 })
    Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 128 })
    canvas.getBoundingClientRect = () => ({ width: 128, height: 128 })
    const mapGrid = Array.from({ length: 4 }, (_, y) =>
      Array.from({ length: 4 }, (_, x) => ({ type: (x + y) % 2 === 0 ? 'water' : 'street' }))
    )

    mapRenderer.render(ctx, mapGrid, { x: 0, y: 0 }, canvas, {}, null, { separateWaterLayer: true })
    const firstFrameStats = mapRenderer.getLastFrameChunkStats()
    mapRenderer.render(ctx, mapGrid, { x: 0, y: 0 }, canvas, {}, null, { separateWaterLayer: true })
    const secondFrameStats = mapRenderer.getLastFrameChunkStats()

    expect(firstFrameStats.chunkMisses).toBe(1)
    expect(secondFrameStats.chunkHits).toBe(1)
    expect(secondFrameStats.chunkRedraws).toBe(0)
  })

  it('[U02674] moves cached terrain and live overlays by the same fractional camera delta', () => {
    const renderer = new MapRenderer(makeTextureManager())
    const ctx = { drawImage: vi.fn(), fillRect: vi.fn(), imageSmoothingEnabled: true }
    const map = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ({ type: 'land' })))
    renderer.renderTiles(ctx, map, { x: 0.1, y: 0.2 }, 0, 0, 4, 4, {}, { skipWaterBase: true, skipWaterSot: true })
    const first = ctx.drawImage.mock.calls.at(-1)
    ctx.drawImage.mockClear()
    renderer.renderTiles(ctx, map, { x: 0.6, y: 0.95 }, 0, 0, 4, 4, {}, { skipWaterBase: true, skipWaterSot: true })
    const second = ctx.drawImage.mock.calls.at(-1)
    expect(second[1] - first[1]).toBeCloseTo(-0.5)
    expect(second[2] - first[2]).toBeCloseTo(-0.75)
    renderer.drawTileDecalOverlay = vi.fn()
    renderer.renderSOTOverlays(ctx, map, { x: 0.6, y: 0.95 }, 0, 0, 4, 4, { skipWaterSot: true })
    expect(renderer.drawTileDecalOverlay).toHaveBeenCalledWith(ctx, map[0][0], 0, 0, -0.6, -0.95, map)
  })

  it('[U02675] prewarms static terrain chunks so scrolling does not discover uncached terrain', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const ctx = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      imageSmoothingEnabled: true,
      fillStyle: '#000',
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn()
    }
    vi.spyOn(mapRenderer, 'applyVisibilityOverlay').mockImplementation(() => {})
    vi.spyOn(mapRenderer, 'renderGrid').mockImplementation(() => {})
    vi.spyOn(mapRenderer, 'renderOccupancyMap').mockImplementation(() => {})
    const canvas = document.createElement('canvas')
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 390 })
    Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 844 })
    canvas.getBoundingClientRect = () => ({ width: 390, height: 844 })
    const mapGrid = Array.from({ length: 64 }, (_, y) =>
      Array.from({ length: 64 }, (_, x) => ({ type: (x + y) % 5 === 0 ? 'water' : 'street' }))
    )

    mapRenderer.render(ctx, mapGrid, { x: 0, y: 0 }, canvas, {}, null, { separateWaterLayer: true })
    const firstFrameStats = mapRenderer.getLastFrameChunkStats()
    mapRenderer.render(ctx, mapGrid, { x: 1300, y: 1000 }, canvas, {}, null, { separateWaterLayer: true })
    const scrolledFrameStats = mapRenderer.getLastFrameChunkStats()

    expect(mapRenderer.chunkCache.size).toBe(16)
    expect(firstFrameStats.chunksPrewarmed).toBe(16)
    expect(firstFrameStats.chunkMisses).toBe(16)
    expect(scrolledFrameStats.chunkMisses).toBe(0)
    expect(scrolledFrameStats.chunkRedraws).toBe(0)
    expect(scrolledFrameStats.chunkHits).toBeGreaterThan(0)
  })

  it('[U02676] evicts old terrain chunks so cache memory does not grow with explored map area', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    mapRenderer.maxCachedChunks = 4
    const ctx = {
      drawImage: vi.fn(),
      imageSmoothingEnabled: true
    }
    const mapGrid = Array.from({ length: 96 }, () =>
      Array.from({ length: 96 }, () => ({ type: 'land' }))
    )

    mapRenderer.renderTiles(ctx, mapGrid, { x: 0, y: 0 }, 0, 0, 18, 18, {}, {})
    mapRenderer.resetFrameChunkStats()
    mapRenderer.renderTiles(ctx, mapGrid, { x: 64 * 32, y: 64 * 32 }, 64, 64, 96, 96, {}, {})

    expect(mapRenderer.chunkCache.size).toBeLessThanOrEqual(4)
    expect(mapRenderer.frameChunkStats.chunksEvicted).toBeGreaterThan(0)
  })

  it('[U02677] caches cold visible chunks once while scrolling instead of redrawing an uncached fallback every frame', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    mapRenderer.lastScrollOffset = { x: 0, y: 0 }
    const ctx = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      fill: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      clip: vi.fn(),
      imageSmoothingEnabled: true,
      fillStyle: '#000'
    }
    const mapGrid = Array.from({ length: 64 }, (_, y) =>
      Array.from({ length: 64 }, (_, x) => ({ type: (x + y) % 4 === 0 ? 'water' : 'street' }))
    )

    mapRenderer.renderTiles(ctx, mapGrid, { x: 800, y: 0 }, 25, 0, 40, 20, {}, {
      skipWaterBase: true,
      skipWaterSot: true
    })

    expect(mapRenderer.frameChunkStats.chunkFallbacks).toBe(0)
    expect(mapRenderer.frameChunkStats.chunksQueued).toBeGreaterThan(0)
    expect(mapRenderer.frameChunkStats.chunkMisses).toBeGreaterThan(0)
    expect(ctx.drawImage).toHaveBeenCalled()
  })

  it('[U02678] warms queued chunks outside the visible render path', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    mapRenderer.lastScrollOffset = { x: 0, y: 0 }
    const ctx = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      imageSmoothingEnabled: true,
      fillStyle: '#000'
    }
    const mapGrid = Array.from({ length: 64 }, () =>
      Array.from({ length: 64 }, () => ({ type: 'land' }))
    )

    mapRenderer.renderTiles(ctx, mapGrid, { x: 800, y: 0 }, 25, 0, 40, 20, {}, {})
    expect(mapRenderer.chunkWarmQueue.size).toBeGreaterThan(0)

    mapRenderer.deferChunkWarmUntil = 0
    mapRenderer.processChunkWarmQueue(null)

    expect(mapRenderer.idleChunksWarmedSinceLastFrame).toBeGreaterThan(0)
    expect([...mapRenderer.chunkCache.values()].some(chunk => chunk.everRendered)).toBe(true)
  })

  it('[U02679] renders dynamic water after static terrain chunks so fallback tiles cannot cover water animation', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const calls = []
    vi.spyOn(mapRenderer, 'renderTiles').mockImplementation(() => calls.push('terrain'))
    vi.spyOn(mapRenderer, 'renderDynamicWaterLayer').mockImplementation(() => calls.push('water'))
    vi.spyOn(mapRenderer, 'applyVisibilityOverlay').mockImplementation(() => {})
    vi.spyOn(mapRenderer, 'renderGrid').mockImplementation(() => {})
    vi.spyOn(mapRenderer, 'renderOccupancyMap').mockImplementation(() => {})
    const canvas = document.createElement('canvas')
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 128 })
    Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 128 })
    canvas.getBoundingClientRect = () => ({ width: 128, height: 128 })
    const mapGrid = [
      [{ type: 'water' }, { type: 'land' }],
      [{ type: 'street' }, { type: 'water' }]
    ]

    mapRenderer.render({ imageSmoothingEnabled: true, globalAlpha: 1, save: vi.fn(), restore: vi.fn() }, mapGrid, { x: 0, y: 0 }, canvas, {}, null, {
      separateWaterLayer: true
    })

    expect(calls).toEqual(['terrain', 'water'])
  })

  it('[U02680] uses logical canvas dimensions for visible tile bounds on high-DPR screens', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = Array.from({ length: 128 }, () => Array.from({ length: 128 }, () => ({ type: 'land' })))
    const renderTiles = vi.spyOn(mapRenderer, 'renderTiles').mockImplementation(() => {})
    vi.spyOn(mapRenderer, 'applyVisibilityOverlay').mockImplementation(() => {})
    vi.spyOn(mapRenderer, 'renderGrid').mockImplementation(() => {})
    vi.spyOn(mapRenderer, 'renderOccupancyMap').mockImplementation(() => {})
    const canvas = document.createElement('canvas')
    canvas.width = 1170
    canvas.height = 2532
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 390 })
    Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 844 })
    canvas.getBoundingClientRect = () => ({ width: 390, height: 844 })
    const originalDevicePixelRatio = window.devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', {
      configurable: true,
      value: 3
    })

    try {
      mapRenderer.render(
        { imageSmoothingEnabled: true, globalAlpha: 1, save: vi.fn(), restore: vi.fn() },
        mapGrid,
        { x: 0, y: 0 },
        canvas,
        {},
        null
      )
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', {
        configurable: true,
        value: originalDevicePixelRatio
      })
    }

    expect(renderTiles.mock.calls[0].slice(3, 7)).toEqual([0, 0, 14, 28])
  })

  it('[U02681] falls back to procedural water when custom sprite sheets are enabled without water tags', () => {
    const mapRenderer = new MapRenderer({
      ...makeTextureManager(),
      integratedSpriteSheetMode: true,
      getIntegratedTileForMapTile: vi.fn((type) => {
        if (type === 'land') {
          return {
            image: { id: 'custom-land-sheet' },
            rect: { x: 0, y: 0, width: 64, height: 64 },
            tags: ['grass', 'passable']
          }
        }
        return null
      })
    })
    const ctx = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: '#000'
    }

    mapRenderer.drawTileBase(ctx, 5, 6, 'water', 100, 120, false, null)

    expect(ctx.drawImage).not.toHaveBeenCalled()
    expect(ctx.fillRect).toHaveBeenCalled()
  })

  it('[U02682] draws land beneath integrated rock sprites so black-key transparency reveals terrain', () => {
    const integratedLookup = vi.fn((type) => {
      if (type === 'land') {
        return {
          image: { id: 'land-sheet' },
          rect: { x: 0, y: 0, width: 64, height: 64 },
          tags: ['grass', 'passable']
        }
      }

      if (type === 'rock') {
        return {
          image: { id: 'rock-sheet' },
          rect: { x: 64, y: 0, width: 64, height: 64 },
          tags: ['rocks']
        }
      }

      return null
    })
    const mapRenderer = new MapRenderer({
      ...makeTextureManager(),
      integratedSpriteSheetMode: true,
      getIntegratedTileForMapTile: integratedLookup
    })
    const ctx = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: '#000'
    }

    mapRenderer.drawTileBase(ctx, 7, 8, 'rock', 100, 120, false, null)

    expect(integratedLookup).toHaveBeenCalledWith('rock', 7, 8)
    expect(integratedLookup).toHaveBeenCalledWith('land', 7, 8)
    expect(ctx.drawImage).toHaveBeenCalledTimes(2)
    expect(ctx.drawImage.mock.calls[0][0]).toEqual({ id: 'land-sheet' })
    expect(ctx.drawImage.mock.calls[1][0]).toEqual({ id: 'rock-sheet' })
  })

  it('[U02683] uses procedural water for water SOT overlays', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const proceduralSpy = vi.spyOn(mapRenderer, 'drawProceduralWater')
    const ctx = {
      save: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
      drawImage: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: '#000'
    }

    mapRenderer.drawSOT(ctx, 4, 4, 'top-left', { x: 0, y: 0 }, false, new Set(), 'water', null)

    expect(proceduralSpy).toHaveBeenCalled()
    expect(ctx.drawImage).not.toHaveBeenCalled()
  })

  it('[U02684] uses integrated custom water tiles for water SOT overlays when available', () => {
    const mapRenderer = new MapRenderer({
      ...makeTextureManager(),
      integratedSpriteSheetMode: true,
      getIntegratedTileForMapTile: vi.fn((type) => {
        if (type === 'water') {
          return {
            image: { id: 'water-sheet' },
            rect: { x: 0, y: 0, width: 64, height: 64 },
            tags: ['water']
          }
        }
        return null
      })
    })
    const proceduralSpy = vi.spyOn(mapRenderer, 'drawProceduralWater')
    const ctx = {
      save: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
      drawImage: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: '#000'
    }

    mapRenderer.drawSOT(ctx, 4, 4, 'top-left', { x: 0, y: 0 }, false, new Set(), 'water', null)

    expect(proceduralSpy).not.toHaveBeenCalled()
    expect(ctx.drawImage).toHaveBeenCalledTimes(1)
    expect(ctx.drawImage.mock.calls[0][0]).toEqual({ id: 'water-sheet' })
  })

  it('[U02685] uses only full-tagged street art for street SOT overlays', () => {
    const selectFullStreetTileForSOT = vi.fn(() => ({
      image: { id: 'full-street-sheet' },
      rect: { x: 64, y: 128, width: 64, height: 64 },
      tags: ['street', 'full', 'grass']
    }))
    const mapRenderer = new MapRenderer({
      ...makeTextureManager(),
      selectFullStreetTileForSOT,
      getIntegratedTileForMapTile: vi.fn(() => ({
        image: { id: 'legacy-street-or-land' },
        rect: { x: 0, y: 0, width: 64, height: 64 },
        tags: ['street']
      }))
    })
    const ctx = {
      save: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
      drawImage: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: '#000'
    }

    mapRenderer.drawSOT(ctx, 4, 4, 'top-left', { x: 0, y: 0 }, false, new Set(), 'street', null)

    expect(selectFullStreetTileForSOT).toHaveBeenCalledWith(4, 4)
    expect(mapRenderer.textureManager.getIntegratedTileForMapTile).not.toHaveBeenCalled()
    expect(ctx.drawImage).toHaveBeenCalledTimes(1)
    expect(ctx.drawImage.mock.calls[0][0]).toEqual({ id: 'full-street-sheet' })
  })

  it('[U02686] can leave top-canvas water tiles transparent for GPU fallback while still drawing land tiles', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const drawTileBaseSpy = vi.spyOn(mapRenderer, 'drawTileBase').mockImplementation(() => {})
    const drawSotSpy = vi.spyOn(mapRenderer, 'drawSOT').mockImplementation(() => {})
    const ctx = {}
    const mapGrid = [
      [{ type: 'water' }, { type: 'land' }]
    ]

    mapRenderer.drawBaseLayer(ctx, mapGrid, 0, 0, 2, 1, 0, 0, false, null, { skipWaterBase: true })

    expect(drawTileBaseSpy).toHaveBeenCalledTimes(1)
    expect(drawTileBaseSpy).toHaveBeenCalledWith(ctx, 1, 0, 'land', 32, 0, false, null)
    expect(drawSotSpy).not.toHaveBeenCalled()
  })

  it('[U02687] cuts out coastline water SOT on the 2D fallback while still allowing land inverse SOT', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const drawTileBaseSpy = vi.spyOn(mapRenderer, 'drawTileBase').mockImplementation(() => {})
    const drawSotSpy = vi.spyOn(mapRenderer, 'drawSOT').mockImplementation(() => {})
    const clearTriangleSpy = vi.spyOn(mapRenderer, 'clearTriangleArea').mockImplementation(() => {})
    const ctx = {}
    const mapGrid = [
      [{ type: 'water' }, { type: 'land' }]
    ]

    mapRenderer.sotMask = [[
      { orientation: 'top-left', type: 'land' },
      { orientation: 'top-left', type: 'water' }
    ]]

    mapRenderer.drawBaseLayer(ctx, mapGrid, 0, 0, 2, 1, 0, 0, false, null, { skipWaterBase: true, skipWaterSot: true })

    expect(drawTileBaseSpy).toHaveBeenCalledTimes(1)
    expect(drawTileBaseSpy).toHaveBeenCalledWith(ctx, 1, 0, 'land', 32, 0, false, null)
    expect(drawSotSpy).toHaveBeenCalledTimes(1)
    expect(drawSotSpy).toHaveBeenCalledWith(
      ctx,
      0,
      0,
      'top-left',
      { x: 0, y: 0 },
      false,
      expect.any(Set),
      'land',
      null
    )
    expect(clearTriangleSpy).toHaveBeenCalledTimes(1)
    expect(clearTriangleSpy).toHaveBeenCalledWith(ctx, 32, 0, 32, 'top-left')
  })

  it('[U02688] adds water SOT triangles to the WebGL tile batch so they match shader-rendered water', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }],
      [{ type: 'land' }, { type: 'land' }, { type: 'land' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    const webglRenderer = new GameWebGLRenderer(null, makeTextureManager(), mapRenderer)
    const instances = webglRenderer.buildTileInstances(mapGrid, 0, 0, 3, 3)
    const waterSotInstances = instances.filter(instance => instance.textureType === 2 && instance.clipOrientation > 0)

    expect(waterSotInstances).toHaveLength(1)
    expect(waterSotInstances[0].translation).toEqual([1, 1])
  })

  it('[U02689] adds coastline water SOT triangles to the WebGL water-only fallback batch', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }],
      [{ type: 'land' }, { type: 'land' }, { type: 'land' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    const webglRenderer = new GameWebGLRenderer(null, makeTextureManager(), mapRenderer)
    const instances = webglRenderer.buildTileInstances(mapGrid, 0, 0, 3, 3, { waterOnly: true })
    const waterSotInstances = instances.filter(instance => instance.textureType === 2 && instance.clipOrientation > 0)

    expect(waterSotInstances).toHaveLength(1)
    expect(waterSotInstances[0].translation).toEqual([1, 1])
  })

  it('[U02690] adds procedural water beneath shoreline streets in the GPU water-only batch', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [[{ type: 'street' }, { type: 'water' }]]
    const webglRenderer = new GameWebGLRenderer(null, makeTextureManager(), mapRenderer)

    const instances = webglRenderer.buildTileInstances(mapGrid, 0, 0, 2, 1, { waterOnly: true })
    const streetUnderlay = instances.find(instance =>
      instance.textureType === 2 &&
      instance.clipOrientation === 0 &&
      instance.translation[0] === 0 &&
      instance.translation[1] === 0
    )

    expect(streetUnderlay).toBeDefined()
  })

  it('[U02691] uses the actual canvas backing-store ratio for WebGL water placement', () => {
    const webglRenderer = new GameWebGLRenderer(null, makeTextureManager(), new MapRenderer(makeTextureManager()))
    const canvas = document.createElement('canvas')
    canvas.width = 390
    canvas.height = 844
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 390 })
    canvas.getBoundingClientRect = () => ({ width: 390, height: 844 })
    const originalDevicePixelRatio = window.devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', {
      configurable: true,
      value: 3
    })

    try {
      expect(webglRenderer.getCanvasPixelRatio(canvas)).toBe(1)
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', {
        configurable: true,
        value: originalDevicePixelRatio
      })
    }
  })

  it('[U02692] emits default street-sheet tiles through the WebGL secondary atlas', () => {
    const streetImage = { id: 'default-street-atlas', width: 256, height: 256 }
    const textureManager = {
      ...makeTextureManager(),
      allTexturesLoaded: true,
      tileTextureCache: {
        land: [{ x: 0, y: 0, width: 32, height: 32 }]
      },
      spriteImage: { id: 'legacy-atlas', width: 512, height: 512 },
      selectStreetTileByTags: vi.fn(() => ({
        image: streetImage,
        rect: { x: 64, y: 32, width: 32, height: 32 },
        tags: ['street', 'top']
      }))
    }
    const mapRenderer = new MapRenderer(textureManager)
    const webglRenderer = new GameWebGLRenderer(null, textureManager, mapRenderer)
    webglRenderer.secondaryAtlasImage = streetImage
    webglRenderer.secondaryAtlasSize = { width: 256, height: 256 }
    const mapGrid = [[{ type: 'street' }]]

    const instances = webglRenderer.buildTileInstances(mapGrid, 0, 0, 1, 1)
    const streetInstance = instances.find(instance => instance.textureSource === 1)

    expect(streetInstance).toBeDefined()
    expect(streetInstance.textureType).toBe(1)
    expect(streetInstance.uvRect).toEqual([0.25, 0.125, 0.375, 0.25])
  })

  it('[U02693] groups street sampler instances after primary base terrain instances', () => {
    const streetImage = { id: 'street-only-atlas', width: 1024, height: 1024 }
    const textureManager = {
      ...makeTextureManager(),
      allTexturesLoaded: true,
      tileTextureCache: {
        land: [{ x: 0, y: 0, width: 32, height: 32 }]
      },
      selectStreetTileByTags: vi.fn(() => ({
        image: streetImage,
        rect: { x: 0, y: 0, width: 64, height: 64 },
        tags: ['street']
      }))
    }
    const renderer = new GameWebGLRenderer(null, textureManager, null)
    renderer.secondaryAtlasImage = streetImage
    renderer.secondaryAtlasSize = { width: 1024, height: 1024 }

    const instances = renderer.buildTileInstances([[
      { type: 'street' }, { type: 'land' }, { type: 'street' }
    ]], 0, 0, 3, 1)
    const firstSecondaryIndex = instances.findIndex(instance => instance.textureSource === 1)

    expect(firstSecondaryIndex).toBeGreaterThan(0)
    expect(instances.slice(0, firstSecondaryIndex).every(instance => instance.textureSource === 0)).toBe(true)
    expect(instances.slice(firstSecondaryIndex).every(instance => instance.textureSource === 1)).toBe(true)
  })

  it('[U02694] skips CPU street repaint when GPU rendered default street terrain', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    mapRenderer.sotMask = [[null]]
    const drawTileBaseSpy = vi.spyOn(mapRenderer, 'drawTileBase').mockImplementation(() => {})
    const ctx = {
      drawImage: vi.fn(),
      imageSmoothingEnabled: true
    }
    const mapGrid = [[{ type: 'street' }]]

    mapRenderer.renderSOTOverlays(ctx, mapGrid, { x: 0, y: 0 }, 0, 0, 1, 1, {
      gpuRenderedStreetTerrain: true
    })

    expect(drawTileBaseSpy).not.toHaveBeenCalled()
  })

  it('[U02695] does not add a legacy WebGL decal layer when the 2D map pass renders decals', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'land', decal: { tag: 'impact', variantSeed: 7 } }]
    ]

    const webglRenderer = new GameWebGLRenderer(null, makeTextureManager(), mapRenderer)
    const instances = webglRenderer.buildTileInstances(mapGrid, 0, 0, 1, 1)

    expect(instances).toHaveLength(1)
    expect(instances[0].translation).toEqual([0, 0])
    expect(instances[0].clipOrientation).toBe(0)
  })

  it('[U02696] suppresses water SOT for a single land tile island inside water', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[1][1]).toBeNull()
  })

  it('[U02697] suppresses water SOT for islands smaller than a 3x3 cross footprint', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[1][1]).toBeNull()
    expect(mapRenderer.sotMask[2][2]).toBeNull()
  })

  it('[U02698] suppresses water SOT on narrow cross-shaped islands so inner land stays dominant', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[1][2]).toBeNull()
    expect(mapRenderer.sotMask[2][1]).toBeNull()
    expect(mapRenderer.sotMask[2][3]).toBeNull()
    expect(mapRenderer.sotMask[3][2]).toBeNull()
  })

  it('[U02699] does not add water SOT on enclosed solid land islands when no inverse corner smoothing is needed', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[1][1]).toBeNull()
    expect(mapRenderer.sotMask[1][3]).toBeNull()
    expect(mapRenderer.sotMask[3][1]).toBeNull()
    expect(mapRenderer.sotMask[3][3]).toBeNull()
  })

  it('[U02700] keeps water SOT for solid coastline land corners that are not enclosed islands', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'land' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'land' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'land' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'land' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[1][1]).toEqual({ orientation: 'top-left', type: 'water' })
  })

  it('[U02701] adds inverse land SOT on surrounding water tiles for enclosed cross-shaped islands', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[1][1]).toEqual({ orientation: 'bottom-right', type: 'land' })
    expect(mapRenderer.sotMask[1][3]).toEqual({ orientation: 'bottom-left', type: 'land' })
    expect(mapRenderer.sotMask[3][1]).toEqual({ orientation: 'top-right', type: 'land' })
    expect(mapRenderer.sotMask[3][3]).toEqual({ orientation: 'top-left', type: 'land' })
  })

  it('[U02702] adds inverse land SOT triangles to the WebGL batch for enclosed cross-shaped islands', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    const webglRenderer = new GameWebGLRenderer(null, makeTextureManager(), mapRenderer)
    const instances = webglRenderer.buildTileInstances(mapGrid, 0, 0, 5, 5)
    const inverseLandSotInstances = instances.filter(instance =>
      instance.clipOrientation > 0 &&
      instance.textureType === 0 &&
      JSON.stringify(instance.color) === JSON.stringify(webglRenderer.getColor('land'))
    )

    expect(inverseLandSotInstances).toHaveLength(4)
    expect(inverseLandSotInstances.map(instance => instance.translation)).toEqual(
      expect.arrayContaining([[1, 1], [3, 1], [1, 3], [3, 3]])
    )
  })

  it('[U02703] does not add inverse land SOT on coastline water tiles when the land mass reaches the map edge', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'land' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'land' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[1][1]).toBeNull()

    const webglRenderer = new GameWebGLRenderer(null, makeTextureManager(), mapRenderer)
    const instances = webglRenderer.buildTileInstances(mapGrid, 0, 0, 5, 5)
    const inverseLandSotInstances = instances.filter(instance =>
      instance.clipOrientation > 0 &&
      JSON.stringify(instance.color) === JSON.stringify(webglRenderer.getColor('land'))
    )

    expect(inverseLandSotInstances).toHaveLength(0)
  })

  it('[U02704] adds street SOT only when land corners sit between full-eligible street tiles', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'street' }, { type: 'street' }, { type: 'street' }, { type: 'land' }],
      [{ type: 'street' }, { type: 'street' }, { type: 'street' }, { type: 'land' }],
      [{ type: 'street' }, { type: 'street' }, { type: 'land' }, { type: 'land' }],
      [{ type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'land' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[2][2]).toEqual({ orientation: 'top-left', type: 'street' })
  })

  it('[U02705] keeps full street SOT dominant on water corners between full-eligible street tiles', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'street' }, { type: 'street' }, { type: 'street' }, { type: 'land' }],
      [{ type: 'street' }, { type: 'street' }, { type: 'street' }, { type: 'land' }],
      [{ type: 'street' }, { type: 'street' }, { type: 'water' }, { type: 'land' }],
      [{ type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'land' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[2][2]).toEqual({ orientation: 'top-left', type: 'street' })
  })

  it('[U02706] keeps asphalt out of mixed street-land corners over water', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => ({ type: 'water' })))
    mapGrid[1][2] = { type: 'street' }
    mapGrid[2][1] = { type: 'land' }

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[2][2]).toBeNull()
  })

  it('[U02707] does not add street SOT for non-full street corners', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'land' }, { type: 'street' }, { type: 'land' }],
      [{ type: 'street' }, { type: 'land' }, { type: 'land' }],
      [{ type: 'land' }, { type: 'land' }, { type: 'land' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[1][1]).toBeNull()
  })

  it('[U02708] adds inverse land SOT for enclosed island notch corners even when the diagonal tile is water', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'water' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[2][2]).toEqual({ orientation: 'top-left', type: 'land' })

    const webglRenderer = new GameWebGLRenderer(null, makeTextureManager(), mapRenderer)
    const instances = webglRenderer.buildTileInstances(mapGrid, 0, 0, 5, 5)
    const inverseLandSotInstances = instances.filter(instance =>
      instance.clipOrientation > 0 &&
      JSON.stringify(instance.color) === JSON.stringify(webglRenderer.getColor('land'))
    )

    expect(inverseLandSotInstances.map(instance => instance.translation)).toEqual(
      expect.arrayContaining([[2, 2]])
    )
  })

  it('[U02709] adds inverse land SOT for enclosed island diagonal shoulder corners', () => {
    const mapRenderer = new MapRenderer(makeTextureManager())
    const mapGrid = [
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'water' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'land' }, { type: 'land' }, { type: 'land' }, { type: 'water' }],
      [{ type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }, { type: 'water' }]
    ]

    mapRenderer.computeSOTMask(mapGrid)

    expect(mapRenderer.sotMask[1][1]).toEqual({ orientation: 'bottom-right', type: 'land' })
    expect(mapRenderer.sotMask[2][1]).toEqual({ orientation: 'top-right', type: 'land' })

    const webglRenderer = new GameWebGLRenderer(null, makeTextureManager(), mapRenderer)
    const instances = webglRenderer.buildTileInstances(mapGrid, 0, 0, 6, 5)
    const inverseLandSotInstances = instances.filter(instance =>
      instance.clipOrientation > 0 &&
      JSON.stringify(instance.color) === JSON.stringify(webglRenderer.getColor('land'))
    )

    expect(inverseLandSotInstances.map(instance => instance.translation)).toEqual(
      expect.arrayContaining([[1, 1], [1, 2]])
    )
  })
})

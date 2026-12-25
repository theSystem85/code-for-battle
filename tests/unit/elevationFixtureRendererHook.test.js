// FEAT-4876a677595045ad8d7b27d0f6b36866 — wiring regression: the map renderer
// must route its decorative elevation fixture layer through the fixture module
// with the visible tile range as the view rectangle. The fixture module itself
// is mocked here so the hook can be observed without the opt-in query flag.
import { describe, expect, it, vi } from 'vitest'
import '../setup.js'
import { TILE_SIZE } from '../../src/config.js'

const drawElevationFixture = vi.hoisted(() => vi.fn())

vi.mock('../../src/rendering/elevationFixture.js', () => ({
  drawElevationFixture,
  isElevationFixtureEnabled: () => false,
  ELEVATION_FIXTURE_QUERY_PARAM: 'terrainElevationTest',
  TERRAIN_ELEVATION_FIXTURE_PATCHES: Object.freeze([])
}))

import { MapRenderer } from '../../src/rendering/mapRenderer.js'

function makeTextureManager() {
  return {
    integratedSpriteSheetMode: false,
    integratedRenderSignature: 'hook-test',
    allTexturesLoaded: false,
    tileTextureCache: { land: [], street: [], water: [] },
    waterFrames: [],
    waterFrameIndex: 0,
    getCurrentWaterFrame: () => null,
    getTileVariation: () => 0,
    getIntegratedTileForMapTile: () => null,
    getDecalTileCandidatesByTags: () => []
  }
}

describe('MapRenderer elevation fixture hook', () => {
  it('[U11264] routes the fixture layer with the visible tile range as view rect', () => {
    const renderer = new MapRenderer(makeTextureManager())
    const ctx = { imageSmoothingEnabled: true, drawImage: vi.fn() }
    const mapGrid = []
    const scrollOffset = { x: 333, y: 657 }
    const gameState = { humanPlayer: 'player1', multiplayerSession: { isRemote: false } }
    renderer.drawElevationFixtureLayer(ctx, mapGrid, scrollOffset, 10, 20, 30, 45, gameState)
    expect(drawElevationFixture).toHaveBeenCalledTimes(1)
    const [calledCtx, calledGrid, calledScroll, view, options] = drawElevationFixture.mock.calls[0]
    expect(calledCtx).toBe(ctx)
    expect(calledGrid).toBe(mapGrid)
    expect(calledScroll).toBe(scrollOffset)
    expect(view).toEqual({
      x: 10 * TILE_SIZE - scrollOffset.x,
      y: 20 * TILE_SIZE - scrollOffset.y,
      width: 20 * TILE_SIZE,
      height: 25 * TILE_SIZE
    })
    expect(options).toEqual({ gameState })
    drawElevationFixture.mockClear()
  })

  it('[U11265] exposes the fixture layer method on the map renderer prototype', () => {
    expect(typeof MapRenderer.prototype.drawElevationFixtureLayer).toBe('function')
  })
})

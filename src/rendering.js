import { prepareRelief, hasRelief } from './rendering/landRelief.js'
import { prepareBridges } from './rendering/bridgeRenderer.js'
import { updateDiplomacyPanel } from './ui/diplomacyPanel.js'
// rendering.js - Refactored to use modular components
import { Renderer } from './rendering/renderer.js'
import { tickCivilianLaunchPlayback } from './rendering/civilianLaunch.js'
import { TILE_SIZE } from './config.js'
import { getCanvasLogicalSize, getCanvasPixelRatio } from './rendering/renderingUtils.js'
import { staticTerrainPageBytes } from './rendering/prepared/staticTerrainPages.js'
import { RENDER_REVISION_DOMAINS } from './rendering/prepared/renderRevisionStore.js'
import { addMapReplacedListener } from './rendering/prepared/mapMutationNotifier.js'
import { startSatellitePreparation } from './rendering/prepared/satelliteMinimap.js'
import {
  bindRenderingDensityPreparation,
  prepareRuntimeMap,
  prepareRuntimeSprites
} from './rendering/prepared/renderingPipeline.js'

export { RENDER_REVISION_DOMAINS }

// Create a single renderer instance
const gameRenderer = new Renderer()
let satelliteMapGeneration = 0
let satelliteJob = null
let renderRecoveryPending = false
function releaseSatelliteImage(image) {
  if (typeof image?.close === 'function') image.close()
  else if (image) image.width = image.height = 1
}
addMapReplacedListener(() => {
  satelliteMapGeneration++
  satelliteJob?.cancel()
  satelliteJob = null
  releaseSatelliteImage(gameRenderer.minimapRenderer.satelliteImage?.canvas)
  gameRenderer.minimapRenderer.satelliteImage = null
})
if (typeof document !== 'undefined') {
  document.addEventListener('canvas-density-changed', () => {
    const grid = gameRenderer.mapRenderer.terrainRevisions.mapGrid
    if (grid?.length) void publishPreparedRuntimeMap(grid)
  })
  document.addEventListener('water-graphics-preparation', () => {
    const mapGrid = gameRenderer.mapRenderer.cpuWaterPass.mapGrid
    if (mapGrid?.length) gameRenderer.prepareWaterResources(mapGrid)
  })
}
// Export main rendering functions for compatibility with existing code
export function renderGame(gameCtx, gameCanvas, mapGrid, factories, units, bullets, buildings, scrollOffset, selectionActive, selectionStart, selectionEnd, gameState, gpuContext = null, gpuCanvas = null, webgpuCanvas = null) {
  // One check per frame, independent of entity count and DPR. Lost contexts
  // cannot present; wait for restoration without stopping simulation/input.
  if (gameCtx?.isContextLost?.()) return
  try {
    if (typeof document !== 'undefined') updateDiplomacyPanel()
    tickCivilianLaunchPlayback(gameState, scrollOffset)
    const result = gameRenderer.renderGame(gameCtx, gameCanvas, mapGrid, factories, units, bullets, buildings, scrollOffset, selectionActive, selectionStart, selectionEnd, gameState, gpuContext, gpuCanvas, webgpuCanvas)
    renderRecoveryPending = false
    return result
  } catch (error) {
    // drawImage can reject a source whose backing store was lost during loading.
    // Reset also removes any unbalanced save/clip left by the interrupted draw.
    // Programming errors must still surface instead of being silently retried.
    if (error?.name !== 'InvalidStateError' || !gameCtx || !gameCanvas) throw error
    const ratio = getCanvasPixelRatio(gameCanvas)
    const backingWidth = gameCanvas.width
    gameCanvas.width = backingWidth
    gameCtx.setTransform(ratio, 0, 0, ratio, 0, 0)
    gameCtx.imageSmoothingEnabled = true
    gameCtx.imageSmoothingQuality = 'high'
    if (!renderRecoveryPending) globalThis.window?.logger?.warn?.('Rendering interrupted by an unavailable image; retrying next frame', error)
    renderRecoveryPending = true
    return
  }
}

export function renderMinimap(minimapCtx, minimapCanvas, mapGrid, scrollOffset, gameCanvas, units, buildings, gameState) {
  return gameRenderer.renderMinimap(minimapCtx, minimapCanvas, mapGrid, scrollOffset, gameCanvas, units, buildings, gameState)
}

export function setSatelliteMinimapEnabled(enabled) {
  gameRenderer.minimapRenderer.satelliteEnabled = enabled
}

// IMP-f70d02dca7db49ef8fc38919f863344c — defer visual-only satellite generation until gameplay can proceed.
export function prepareSatelliteMinimap(mapGrid) {
  const minimap = document.getElementById('minimap')
  const renderer = gameRenderer.minimapRenderer
  if (!minimap || !mapGrid[0]?.length || renderer.satelliteImage?.grid === mapGrid || satelliteJob?.grid === mapGrid) return
  satelliteJob?.cancel()
  const generation = ++satelliteMapGeneration
  releaseSatelliteImage(renderer.satelliteImage?.canvas)
  renderer.satelliteImage = null
  let renderPatch
  const job = { grid: mapGrid, cancel: () => {} }
  satelliteJob = job
  job.cancel = startSatellitePreparation({
    grid: mapGrid, width: minimap.width, height: minimap.height,
    renderPatch(ctx, patch, width, height) {
      renderPatch ||= gameRenderer.mapRenderer.createSatellitePatchRenderer(mapGrid)
      renderPatch(ctx, patch, width, height)
    },
    publish(canvas) {
      if (generation !== satelliteMapGeneration || satelliteJob !== job) {
        releaseSatelliteImage(canvas)
        return
      }
      satelliteJob = null
      renderer.satelliteImage = { grid: mapGrid, canvas }
    },
    onError(error) {
      if (satelliteJob === job) satelliteJob = null
      globalThis.window?.logger?.warn?.('Failed to prepare satellite minimap', error)
    }
  })
}

// Export the preload function so it can be called from main.js
export function preloadTileTextures(callback, onProgress) {
  gameRenderer.preloadTextures(callback, onProgress)
}

// Export the textureManager for accessing texture-related functions
export function getTextureManager() {
  return gameRenderer.textureManager
}

// Export the mapRenderer for SOT mask updates when tiles change
export function getMapRenderer() {
  return gameRenderer.mapRenderer
}

export function getGameRenderer() {
  return gameRenderer
}

/**
 * Notify the map renderer that a tile has changed and SOT mask needs update.
 * Call this when tile.type changes (e.g., land <-> street <-> water transitions).
 * @param {Array} mapGrid - The map grid
 * @param {number} tileX - X coordinate of the changed tile
 * @param {number} tileY - Y coordinate of the changed tile
 */
export function notifyTileMutation(mapGrid, tileX, tileY) {
  if (gameRenderer.mapRenderer) {
    gameRenderer.mapRenderer.updateSOTMaskForTile(mapGrid, tileX, tileY)
  }
}

/**
 * Notify terrain rendering about a mutation using the C00 revision-domain contract.
 * Mutation producers pass both footprints when a visual moves or changes dimensions.
 */
export function notifyTerrainMutation(mapGrid, domain, oldBounds, newBounds = oldBounds) {
  gameRenderer.mapRenderer?.notifyTerrainMutation(mapGrid, domain, oldBounds, newBounds)
}

/**
 * Force recomputation of the entire SOT mask.
 * Call this when loading a new map or after bulk tile changes.
 * @param {Array} mapGrid - The map grid
 */
export function recomputeSOTMask(mapGrid) {
  if (gameRenderer.mapRenderer) {
    gameRenderer.mapRenderer.computeSOTMask(mapGrid)
  }
}

export function publishPreparedRuntimeMap(mapGrid) {
  const mapRenderer = gameRenderer.mapRenderer
  mapRenderer?.attachMutationStore?.(mapGrid)
  bindRenderingDensityPreparation()
  if (!mapGrid?.length) return Promise.resolve(null)
  if (gameRenderer.textureManager.integratedSpriteSheetMode) gameRenderer.textureManager.prepareDecorationLayout(mapGrid)
  if (mapRenderer && !mapRenderer.sotMask) mapRenderer.computeSOTMask(mapGrid)
  const canvas = typeof document !== 'undefined' ? document.getElementById('gameCanvas') : null
  const density = canvas ? getCanvasLogicalSize(canvas).pixelRatio || 1 : 1
  if (hasRelief(mapGrid)) prepareRelief(mapGrid, true, undefined, undefined, density)
  return Promise.all([
    gameRenderer.textureManager.preloadAllTextures(),
    prepareBridges(mapGrid, density),
    mapRenderer.organicTerrain.readiness
  ]).then(() => prepareRuntimeMap({
    grid: mapGrid, sotMask: mapRenderer?.sotMask, density,
    runtimePageFactory: async({ budget, signal }) => {
      await mapRenderer.organicTerrain.prepareRasterCaches(TILE_SIZE, undefined, budget)
      signal?.throwIfAborted()
      const nativeBytes = staticTerrainPageBytes(mapGrid[0].length, mapGrid.length, { density })
      const gpuWorldRaster = nativeBytes > mapRenderer.staticTerrainPageLimit && await gameRenderer.prepareTerrainGpuBackend()
      const pages = await mapRenderer.prepareStaticTerrain(mapGrid, { budget, density: gpuWorldRaster ? 1 : density, signal,
        bitmapOptions: gpuWorldRaster ? { premultiplyAlpha: 'none' } : undefined })
      if (pages && gpuWorldRaster) {
        try {
          await gameRenderer.prepareTerrainGpuPages(pages, budget)
        } catch (error) {
          pages.gpuRasterPass?.close()
          pages.gpuRasterPass = null
          window.logger?.warn?.('Terrain GPU upload failed; using CPU pages', error)
        }
      }
      return pages
    }
  })).then(async prepared => {
    mapRenderer.publishStaticTerrain(prepared?.resources?.runtimeStaticPages || null)
    gameRenderer.prepareWaterResources(mapGrid)
    await gameRenderer.prepareTerrainGpuStandby(prepared?.resources?.runtimeStaticPages)
    return prepared
  }).catch(error => {
    if (typeof window !== 'undefined') window.logger?.warn?.('Prepared map generation failed', error)
    return null
  })
}

export { prepareRuntimeSprites }

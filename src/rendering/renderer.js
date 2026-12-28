import { isZenModeEnabled } from '../ui/zenMode.js'
import { prepareFireSprites } from './fireSprites.js'
import { renderFires } from './fireRenderer.js'
import { renderNavalFireArtwork } from './navalFireArtwork.js'
import { prepareOilSprites, renderOilTrails } from './oilTrailRenderer.js'
import { updateContrailTrails, renderContrailTrails } from './contrailTrails.js'
import { getSimulationTime } from '../game/time.js'
import { withTimeout } from '../utils/assetLoading.js'
import { renderCityOverhangs } from './cityOverhangs.js'
import { renderCityHealthBars } from '../game/cityBuildings.js'
import { setDecalSurfaceBlocker } from '../game/tileDecals.js'
import { factoryExitVisibility } from '../game/factoryExit.js'
import { renderFactoryExitEffects, clipOutsideFactoryBody } from './factoryExitRenderer.js'
// rendering/renderer.js
import { TextureManager } from './textureManager.js'
import { performanceMonitor } from '../performance/performanceMonitor.js'
import { MapRenderer } from './mapRenderer.js'
import { BuildingRenderer } from './buildingRenderer.js'
import { drawCivilianLaunchForeground } from './civilianLaunch.js'
import { renderCulledOrdinaryServiceCircles } from './ordinaryServiceCircleCulling.js'
import { prepareQuadcopterDisplaySpacing } from './quadcopterDisplaySpacing.js'
import { UnitRenderer } from './unitRenderer.js'
import { EffectsRenderer } from './effectsRenderer.js'
import { MovementTargetRenderer } from './movementTargetRenderer.js'
import { RetreatTargetRenderer } from './retreatTargetRenderer.js'
import { GuardRenderer } from './guardRenderer.js'
import { CoverRenderer } from './coverRenderer.js'
import { PathPlanningRenderer } from './pathPlanningRenderer.js'
import { UIRenderer } from './uiRenderer.js'
import { MinimapRenderer } from './minimapRenderer.js'
import { HarvesterHUD } from '../ui/harvesterHUD.js'
import { DangerZoneRenderer } from './dangerZoneRenderer.js'
import { WreckRenderer } from './wreckRenderer.js'
import { renderMineIndicators, renderMineDeploymentPreview, renderSweepAreaPreview, renderFreeformSweepPreview } from './mineRenderer.js'
import { GameWebGLRenderer } from './webglRenderer.js'
import { GameWebGPURenderer } from './webgpuRenderer.js'
import { StaticTerrainGpuPages } from './prepared/staticTerrainGpuPages.js'
import { prewarmDestructionExplosionTexture } from '../game/spriteSheetEffects.js'
import { updatePreparedSpriteDemand } from './prepared/preparedSpritePipeline.js'
import { gameState } from '../gameState.js'
import { getCanvasLogicalSize } from './renderingUtils.js'
import { selectedUnits } from '../inputHandler.js'
import {
  RENDERER_BACKEND,
  COASTAL_SHALLOWS_ENABLED,
  COASTAL_SHALLOWS_LENGTH,
  WATER_EFFECT_TONE,
  WATER_EFFECT_SATURATION,
  WATER_EFFECT_ZOOM,
  TILE_SIZE,
  UNIT_SHADOWS_ENABLED,
  USE_PROCEDURAL_WATER_RENDERING,
  getRendererBackendChoice,
  publishRenderedTerrainFrame
} from '../config.js'
import {
  getRendererFrameReport,
  summarizeWebGPUFailure
} from './rendererBackendSelection.js'
import { RENDER_REVISION_DOMAINS } from './prepared/renderRevisionStore.js'
import { FRAME_PHASE, framePhases } from '../performance/framePhases.js'
import { isAirborneUnit } from '../game/movementHelpers.js'
import { renderProfiler } from '../performance/renderProfiler.js'
import { PROFILER_SPAN_IDS } from '../performance/profilerIds.js'
import {
  bindRenderingDensityPreparation,
  prepareRuntimeSprites
} from './prepared/renderingPipeline.js'

export class Renderer {
  constructor() {
    this.textureManager = new TextureManager()
    this.mapRenderer = new MapRenderer(this.textureManager)
    this.textureManager.onSpriteTierPublication = publication => this.mapRenderer.notifySpriteTierPublication(publication)
    // Impassable decorations (trees, frozen lakes, city blocks) never carry impact decals.
    const textureManager = this.textureManager
    setDecalSurfaceBlocker('impassableDecorations', (mapGrid, tileX, tileY, tile) => {
      if (!textureManager.integratedSpriteSheetMode || tile.type !== 'land') return false
      return Boolean(textureManager.getIntegratedTileForMapTile('land', tileX, tileY, { mapGrid })?.tags?.includes('impassable'))
    })
    this.buildingRenderer = new BuildingRenderer()
    this.unitRenderer = new UnitRenderer()
    this.effectsRenderer = new EffectsRenderer()
    this.uiRenderer = new UIRenderer()
    this.minimapRenderer = new MinimapRenderer()
    this.movementTargetRenderer = new MovementTargetRenderer()
    this.retreatTargetRenderer = new RetreatTargetRenderer()
    this.guardRenderer = new GuardRenderer()
    this.coverRenderer = new CoverRenderer()
    this.pathPlanningRenderer = new PathPlanningRenderer()
    this.harvesterHUD = new HarvesterHUD()
    this.dangerZoneRenderer = new DangerZoneRenderer()
    this.wreckRenderer = new WreckRenderer()
    this.gpuRenderer = null
    this.webgpuRenderer = null
    this.gpuOverlay = {
      backend: 'cpu',
      fallbackReason: null,
      bytesInUse: null,
      maxBufferSize: null,
      vendor: '',
      architecture: '',
      drawCalls: 0,
      canvasWidth: 0,
      canvasHeight: 0,
      devicePixelRatio: 1,
      gpuMilliseconds: null
    }
    // renderGame runs once per animation frame. These containers are mutated in
    // place so a 200-entity scene does not allocate six replacement lists and
    // a target index on every one of the 75 expected frames per second.
    this.singleExitingUnit = [null]
    this.frameLayers = {
      groundedUnits: [],
      airborneUnits: [],
      descendingUnits: [],
      visibleGroundedUnits: [],
      visibleAirborneUnits: [],
      visibleDescendingUnits: [],
      visibleBuildings: [],
      visibleFactories: [],
      exitingUnits: [],
      visibleExitingUnits: []
    }
    this.frameEntityIndex = new Map()
    this.attackQueueBuffer = []
    this.terrainFrameEvent = {
      drawing: null,
      phase: null,
      reasonCode: null,
      failureSummary: null
    }
  }

  prepareWaterResources(mapGrid) {
    if (!mapGrid?.length) return
    const cpu = this.mapRenderer.cpuWaterPass
    const revision = this.mapRenderer.terrainRevisions.store?.getGeneration(RENDER_REVISION_DOMAINS.WATER) || this.mapRenderer.sotMaskVersion
    cpu.setTopology(mapGrid, this.mapRenderer.sotMask, revision)
    cpu.updatePalette({ tone: WATER_EFFECT_TONE, saturation: WATER_EFFECT_SATURATION, zoom: WATER_EFFECT_ZOOM })
    const ctx = typeof document !== 'undefined' ? document.getElementById('gameCanvas')?.getContext('2d') : null
    if (ctx && COASTAL_SHALLOWS_ENABLED) {
      cpu.coastalStyles.prepare(ctx, cpu.shoreDepth, cpu.palette, TILE_SIZE, ctx.getTransform?.().a || 1, this.mapRenderer.sotMask, COASTAL_SHALLOWS_LENGTH)
    }
    if (!this.gpuRenderer) this.gpuRenderer = new GameWebGLRenderer(null, this.textureManager, this.mapRenderer)
    this.gpuRenderer.prepareRetainedWaterTopology(mapGrid)
    this.webgpuRenderer?.prepareRetainedWaterTopology(mapGrid)
  }

  async prepareTerrainGpuBackend() {
    if (!USE_PROCEDURAL_WATER_RENDERING ||
        (this.textureManager.integratedSpriteSheetMode && this.textureManager.integratedTagBuckets?.water?.length)) return false
    const gl = document.getElementById('gameCanvasGL')?.getContext('webgl2')
    if (!this.gpuRenderer) this.gpuRenderer = new GameWebGLRenderer(gl, this.textureManager, this.mapRenderer)
    else this.gpuRenderer.setContext(gl)
    const hardwareGl = this.gpuRenderer.ensureInitialized() && this.gpuRenderer.hardwareGpuAvailable
    if (RENDERER_BACKEND === 'webgpu' && navigator.gpu) {
      if (!this.webgpuRenderer) this.webgpuRenderer = new GameWebGPURenderer(this.textureManager, this.mapRenderer)
      await this.webgpuRenderer.beginInitialize(document.getElementById('gameCanvasGPU'))
    }
    return Boolean(hardwareGl)
  }

  async validateTerrainGpuPages(pass) {
    const device = this.webgpuRenderer.device
    device.pushErrorScope('validation')
    let failure = null
    try { pass.prepareGpu(this.webgpuRenderer) } catch (error) { failure = error }
    const validation = await device.popErrorScope()
    if (failure || validation) throw failure || new Error(validation.message)
    await withTimeout(device.queue.onSubmittedWorkDone(), 10000, 'Terrain GPU upload')
  }

  async prepareTerrainGpuPages(pages, budget) {
    const old = this.mapRenderer.preparedPages?.gpuRasterPass
    if (old && pages.bytes + pages.pages.size * 256 + 48 > budget.limits.gpuTerrain - budget.usage.gpuTerrain) {
      if (this.webgpuRenderer?.status === 'ready' && RENDERER_BACKEND === 'webgpu') old.releaseGl()
      else old.releaseGpu()
    }
    const pass = new StaticTerrainGpuPages(pages, budget)
    pages.gpuRasterPass = pass
    if (this.webgpuRenderer?.status === 'ready' && RENDERER_BACKEND === 'webgpu') await this.validateTerrainGpuPages(pass)
    else {
      pass.prepareGl(this.gpuRenderer.gl)
      await pass.waitGlReady()
    }
  }

  async prepareTerrainGpuStandby(pages) {
    const pass = pages?.gpuRasterPass
    if (!pass) return
    pass.prepareGl(this.gpuRenderer.gl)
    this.gpuRenderer.uploadRetainedWaterTopology(this.gpuRenderer.prepareRetainedWaterTopology(pages.grid))
    await pass.waitGlReady()
    if (this.webgpuRenderer?.status === 'ready') {
      this.webgpuRenderer.uploadRetainedWaterTopology(this.webgpuRenderer.prepareRetainedWaterTopology(pages.grid))
      await this.validateTerrainGpuPages(pass)
    }
  }

  publishTerrainFrame(drawing, phase, reasonCode = null, failureSummary = null) {
    const event = this.terrainFrameEvent
    event.drawing = drawing
    event.phase = phase
    event.reasonCode = reasonCode
    event.failureSummary = failureSummary
    publishRenderedTerrainFrame(event)
  }

  publishGpuOverlay(gpuBackend, frameDrawCalls, webgpuCanvas, gpuCanvas) {
    const overlay = this.gpuOverlay
    const webgpu = this.webgpuRenderer
    const frame = getRendererFrameReport()
    const activeCanvas = gpuBackend === 'webgpu' ? webgpuCanvas : gpuCanvas
    const activeRenderer = gpuBackend === 'webgpu' ? webgpu : this.gpuRenderer
    const timing = activeRenderer?.gpuTiming
    overlay.backend = frame.phase ? (frame.drawing || gpuBackend) : gpuBackend
    overlay.fallbackReason = frame.reasonText || null
    overlay.bytesInUse = gpuBackend === 'webgpu' ? webgpu.gpuMemory.bytesInUse : null
    overlay.maxBufferSize = Number.isFinite(webgpu?.maxBufferSize) ? webgpu.maxBufferSize : null
    overlay.vendor = webgpu?.adapterInfo?.vendor || ''
    overlay.architecture = webgpu?.adapterInfo?.architecture || ''
    overlay.drawCalls = frameDrawCalls
    overlay.canvasWidth = activeCanvas?.width || 0
    overlay.canvasHeight = activeCanvas?.height || 0
    overlay.devicePixelRatio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1
    overlay.gpuMilliseconds = gpuBackend === 'webgpu' && timing?.available && Number.isFinite(timing.milliseconds)
      ? timing.milliseconds
      : null
  }

  partitionUnitsByRenderLayer(units) {
    const { groundedUnits, airborneUnits, exitingUnits, descendingUnits } = this.frameLayers
    exitingUnits.length = 0
    groundedUnits.length = 0
    airborneUnits.length = 0
    descendingUnits.length = 0

    ;(units || []).forEach(unit => {
      if (unit.factoryExit) { exitingUnits.push(unit); return }
      if (unit.c5Drop) { descendingUnits.push(unit); return }
      if (unit.type === 'c5Galaxy' || isAirborneUnit(unit) || unit.carrierId || unit.carrierOperation?.carrierId) {
        airborneUnits.push(unit)
        return
      }
      groundedUnits.push(unit)
    })

    return this.frameLayers
  }

  setPreparedSpriteRegistry(registry) {
    if (registry?.density) this.textureManager.prepareCityVisuals?.(registry.density)
    this.buildingRenderer.setPreparedSpriteRegistry(registry)
    this.wreckRenderer.setPreparedSpriteRegistry?.(registry)
  }

  frameNeedsEntityIndex(units, buildings, factories, wrecks, currentGameState) {
    if (currentGameState?.attackGroupTargets?.length) return true
    if (selectedUnits?.some(entity =>
      entity?.selected && (
        entity.target?.id !== undefined ||
        entity.attackQueue?.length ||
        entity.forcedAttackTarget?.id !== undefined ||
        entity.forcedAttackQueue?.length ||
        entity.utilityQueue?.currentTargetId ||
        entity.utilityQueue?.targets?.length ||
        ((entity.type === 'ambulance' || entity.type === 'tankerTruck' || entity.type === 'recoveryTank') && (
          entity.repairTarget?.id !== undefined || entity.repairTargetUnit?.id !== undefined ||
          entity.towedUnit?.id !== undefined || entity.healingTarget?.id !== undefined ||
          entity.refuelTarget?.id !== undefined || entity.emergencyTarget?.id !== undefined
        ))
      )
    )) {
      return true
    }
    for (const unit of units || []) {
      if (
        unit?.refuelTarget?.id !== undefined ||
        unit?.ammoResupplyTarget?.id !== undefined ||
        unit?.targetRefinery ||
        unit?.navalFireHose?.targetId != null ||
        unit?.utilityQueue?.currentTargetId ||
        unit?.utilityQueue?.targets?.length ||
        (unit?.selected && unit?.embarkedUnitIds?.length)
      ) {
        return true
      }
    }
    for (const building of buildings || []) {
      if (
        building?.type === 'constructionYard' ||
        building?.type === 'vehicleFactory'
      ) {
        return true
      }
    }
    return false
  }

  prepareFrameEntityIndex(units, buildings, factories, wrecks, currentGameState) {
    const index = this.frameEntityIndex
    index.clear()
    if (!this.frameNeedsEntityIndex(units, buildings, factories, wrecks, currentGameState)) {
      return null
    }

    for (const unit of units || []) {
      if (unit?.id !== undefined) index.set(`unit:${unit.id}`, unit)
    }
    for (const building of buildings || []) {
      if (!building) continue
      if (building.id !== undefined) index.set(`building:${building.id}`, building)
      if (building.type === 'oreRefinery') {
        index.set(`refinery:${building.id || `refinery_${building.x}_${building.y}`}`, building)
      }
    }
    for (const factory of factories || []) {
      if (!factory) continue
      if (factory.id !== undefined) {
        index.set(`factory:${factory.id}`, factory)
        index.set(`building:${factory.id}`, factory)
      }
      if (factory.type === 'oreRefinery') {
        index.set(`refinery:${factory.id || `refinery_${factory.x}_${factory.y}`}`, factory)
      }
    }
    for (const wreck of wrecks || []) {
      if (wreck?.id !== undefined) index.set(`wreck:${wreck.id}`, wreck)
    }
    for (const target of currentGameState.attackGroupTargets || []) {
      if (target?.id !== undefined) index.set(`attackIndicator:${target.id}`, true)
    }
    for (const selected of selectedUnits || []) {
      if (!selected?.selected) continue
      if (selected.target?.id !== undefined) index.set(`attackIndicator:${selected.target.id}`, true)
      for (const target of selected.attackQueue || []) {
        if (target?.id !== undefined) index.set(`attackIndicator:${target.id}`, true)
      }
      if (selected.isBuilding && selected.owner === currentGameState.humanPlayer) {
        let position = 1
        if (selected.forcedAttackTarget?.id !== undefined) {
          this.setMinimumFramePosition(index, `forcedAttackPosition:${selected.forcedAttackTarget.id}`, position++)
        }
        for (const target of selected.forcedAttackQueue || []) {
          if (target?.id !== undefined) {
            this.setMinimumFramePosition(index, `forcedAttackPosition:${target.id}`, position)
          }
          position++
        }
      }
      this.indexUtilityTargets(index, selected)
    }
    return index
  }

  setMinimumFramePosition(index, key, position) {
    const current = index.get(key)
    if (!Number.isFinite(current) || position < current) index.set(key, position)
  }

  indexUtilityTargets(index, selected) {
    if (!['ambulance', 'tankerTruck', 'recoveryTank'].includes(selected.type)) return
    const queue = selected.utilityQueue
    let position = 1
    if (queue?.currentTargetId) {
      this.setMinimumFramePosition(
        index,
        `utilityPosition:${queue.currentTargetType || 'unit'}:${queue.currentTargetId}`,
        position++
      )
    }
    for (const entry of queue?.targets || []) {
      const id = typeof entry === 'object' ? entry?.id : entry
      const type = typeof entry === 'object' ? (entry?.type || 'unit') : 'unit'
      if (id !== undefined) this.setMinimumFramePosition(index, `utilityPosition:${type}:${id}`, position)
      position++
    }
    const directTargets = [
      selected.repairTarget,
      selected.repairTargetUnit,
      selected.towedUnit,
      selected.healingTarget,
      selected.refuelTarget,
      selected.emergencyTarget
    ]
    for (const target of directTargets) {
      if (target?.id !== undefined) this.setMinimumFramePosition(index, `utilityPosition:unit:${target.id}`, 1)
    }
  }

  getRenderableAttackQueue(entity) {
    const queue = this.attackQueueBuffer
    queue.length = 0
    if (!entity) {
      return queue
    }

    if (Array.isArray(entity.attackQueue) && entity.attackQueue.length > 0) {
      for (const target of entity.attackQueue) {
        if (target && (target.health === undefined || target.health > 0)) queue.push(target)
      }
      return queue
    }

    if (entity.isBuilding) {
      if (entity.forcedAttackTarget && (entity.forcedAttackTarget.health === undefined || entity.forcedAttackTarget.health > 0)) {
        queue.push(entity.forcedAttackTarget)
      }
      if (Array.isArray(entity.forcedAttackQueue) && entity.forcedAttackQueue.length > 0) {
        for (const target of entity.forcedAttackQueue) {
          if (target && (target.health === undefined || target.health > 0)) queue.push(target)
        }
      }
      return queue
    }

    return queue
  }

  getEntityCenterWorld(entity) {
    if (!entity) {
      return null
    }

    if (entity.isBuilding) {
      return {
        x: (entity.x + entity.width / 2) * TILE_SIZE,
        y: (entity.y + entity.height / 2) * TILE_SIZE
      }
    }

    if (typeof entity.x === 'number' && typeof entity.y === 'number') {
      return { x: entity.x + TILE_SIZE / 2, y: entity.y + TILE_SIZE / 2 }
    }

    return null
  }

  renderQueuedAttackLines(ctx, scrollOffset) {
    if (!Array.isArray(selectedUnits) || selectedUnits.length === 0) {
      return
    }

    selectedUnits.forEach(attacker => {
      if (!attacker?.selected) return
      const queue = this.getRenderableAttackQueue(attacker)
      if (queue.length < 2) {
        return
      }

      const start = this.getEntityCenterWorld(attacker)
      if (!start) {
        return
      }

      let previous = start
      ctx.save()
      ctx.strokeStyle = 'rgba(255, 0, 0, 0.8)'
      ctx.lineWidth = 1.5
      ctx.setLineDash([6, 4])

      queue.forEach(target => {
        const targetCenter = this.getEntityCenterWorld(target)
        if (!targetCenter) {
          return
        }
        ctx.beginPath()
        ctx.moveTo(previous.x - scrollOffset.x, previous.y - scrollOffset.y)
        ctx.lineTo(targetCenter.x - scrollOffset.x, targetCenter.y - scrollOffset.y)
        ctx.stroke()
        previous = targetCenter
      })

      ctx.restore()
    })
  }

  // Initialize texture loading
  preloadTextures(callback, onProgress) {
    if (!this.assetPreloadPromise) {
      bindRenderingDensityPreparation()
      this.assetPreloadPromise = Promise.allSettled([
        this.textureManager.preloadAllTextures(),
        prepareRuntimeSprites().then(prepared => {
          if (prepared?.registry) this.setPreparedSpriteRegistry(prepared.registry)
        }),
        Promise.resolve().then(prepareOilSprites),
        withTimeout(prepareFireSprites(), 10000, 'Fire preparation'),
        withTimeout(prewarmDestructionExplosionTexture(gameState), 10000, 'Explosion preparation')
      ]).then(results => {
        for (const result of results) {
          if (result.status === 'rejected') window.logger?.warn?.('Optional asset preparation failed', result.reason)
        }
      }).catch(error => {
        window.logger?.warn?.('Optional rendering caches unavailable; using fallback', error)
      })
      document.addEventListener('prepared-sprites-published', event => {
        if (event.detail?.registry) this.setPreparedSpriteRegistry(event.detail.registry)
      })
    }
    this.assetPreloadPromise.then(() => {
      onProgress?.(1)
      callback?.()
    })
  }

  requestWebGPUAttempt() {
    const webgpuRenderer = this.webgpuRenderer
    if (!webgpuRenderer || webgpuRenderer.status !== 'failed') return
    webgpuRenderer.needsRestore = true
  }

  renderGame(gameCtx, gameCanvas, mapGrid, factories, units, bullets, buildings, scrollOffset, selectionActive, selectionStart, selectionEnd, gameState, gpuContext = null, gpuCanvas = null, webgpuCanvas = null) {
    if (!gameState || !gameCtx) {
      return
    }

    // If texture loading hasn't started yet, start it (this should only happen once)
    if (!this.textureManager.loadingStarted) {
      this.textureManager.preloadAllTextures()
    }

    const { width: logicalCanvasWidth, height: logicalCanvasHeight, pixelRatio } = getCanvasLogicalSize(gameCanvas)
    if (mapGrid?.length && this.mapRenderer.preparedPages?.gpuRasterPass) this.mapRenderer.attachMutationStore(mapGrid)
    // A backing-store reset can discard the transform before the canvas
    // restoration event. Terrain, entities and the HUD all use logical pixels.
    gameCtx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
    gameCtx.clearRect(0, 0, logicalCanvasWidth, logicalCanvasHeight)

    // Check for game over first
    if (this.uiRenderer.renderGameOver(gameCtx, gameCanvas, gameState)) {
      return // Stop rendering if game is over
    }

    const monitorTiming = performanceMonitor.recording
    framePhases.begin(FRAME_PHASE.terrain)
    let entitiesMs = 0
    let effectsMs = 0
    let uiMs = 0
    // Render all game elements in order
    let gpuRendered = false
    const integratedMode = this.textureManager.integratedSpriteSheetMode
    const hasIntegratedWaterTiles = Boolean(
      integratedMode &&
      this.textureManager.integratedTagBuckets?.water?.length
    )
    const needsCpuTerrainComposite = !integratedMode
    const hasGpuStreetAtlas = Boolean(
      needsCpuTerrainComposite &&
      this.textureManager.defaultStreetTagBuckets?.street?.some(tile => tile?.image && tile?.rect)
    )
    // Keep animated procedural water isolated from static terrain. Mixing the
    // secondary street atlas into the procedural-water draw makes WebKit run
    // the water shader across a heterogeneous batch every frame, which causes
    // a severe physical-iPhone slowdown as soon as street/SOT tiles enter the
    // viewport. Static land and street art already lives in the bounded,
    // prewarmed 2D chunk cache, so only water and its SOT wedges belong here.
    const gpuWaterOnly = Boolean(
      (integratedMode && !hasIntegratedWaterTiles) ||
      needsCpuTerrainComposite
    )
    const shouldUseGpuTerrain = Boolean(
      USE_PROCEDURAL_WATER_RENDERING &&
      ((gpuContext && gpuCanvas) || (webgpuCanvas && typeof navigator !== 'undefined' && navigator.gpu)) &&
      (!integratedMode || gpuWaterOnly)
    )

    let gpuBackend = 'cpu'
    let frameDrawCalls = 0
    const wantsWebGPU = RENDERER_BACKEND === 'webgpu' && Boolean(webgpuCanvas) && typeof navigator !== 'undefined' && Boolean(navigator.gpu)
    if (shouldUseGpuTerrain && wantsWebGPU) {
      if (!this.webgpuRenderer) {
        this.webgpuRenderer = new GameWebGPURenderer(this.textureManager, this.mapRenderer)
      } else {
        this.webgpuRenderer.setMapRenderer(this.mapRenderer)
      }
      const drawsBefore = this.webgpuRenderer.stats?.drawCalls || 0
      gpuRendered = this.webgpuRenderer.render(mapGrid, scrollOffset, webgpuCanvas, { waterOnly: gpuWaterOnly })
      if (gpuRendered) {
        gpuBackend = 'webgpu'
        frameDrawCalls = (this.webgpuRenderer.stats?.drawCalls || 0) - drawsBefore
      }
    }

    if (shouldUseGpuTerrain && !gpuRendered) {
      if (!this.gpuRenderer) {
        this.gpuRenderer = new GameWebGLRenderer(gpuContext, this.textureManager, this.mapRenderer)
      } else {
        this.gpuRenderer.setContext(gpuContext)
        this.gpuRenderer.setMapRenderer(this.mapRenderer)
      }
      const drawsBefore = this.gpuRenderer.stats?.drawCalls || 0
      gpuRendered = this.gpuRenderer.render(mapGrid, scrollOffset, gpuCanvas, { waterOnly: gpuWaterOnly })
      if (gpuRendered) {
        gpuBackend = 'webgl'
        frameDrawCalls = (this.gpuRenderer.stats?.drawCalls || 0) - drawsBefore
      }
    } else if (!gpuRendered && gpuContext && gpuCanvas) {
      // Only clear the WebGL canvas when the CPU draws terrain over it.
      // The standby WebGL surface is hidden while WebGPU owns the frame.
      gpuContext.viewport(0, 0, gpuCanvas.width, gpuCanvas.height)
      gpuContext.clearColor(0, 0, 0, 0)
      gpuContext.clear(gpuContext.COLOR_BUFFER_BIT)
    }

    const groundPass = this.mapRenderer.preparedPages?.grid === mapGrid ? this.mapRenderer.preparedPages.gpuRasterPass : null
    if (groundPass && gpuRendered) {
      try {
        if (gpuBackend === 'webgpu' && groundPass.gpuState?.device !== this.webgpuRenderer.device && groundPass.failedDevice !== this.webgpuRenderer.device) {
          try { groundPass.prepareGpu(this.webgpuRenderer) } catch (error) { groundPass.failedDevice = this.webgpuRenderer.device; throw error }
        }
        if (gpuBackend === 'webgl' && !groundPass.glState && !groundPass.failedGl) {
          try { groundPass.prepareGl(this.gpuRenderer.gl) } catch (error) { groundPass.failedGl = true; throw error }
        }
      } catch (error) { window.logger?.warn?.('Retained terrain recovery failed; using CPU pages', error) }
    }
    const gpuStaticGround = Boolean(groundPass && gpuRendered && groundPass.render(gpuBackend,
      gpuBackend === 'webgpu' ? this.webgpuRenderer : this.gpuRenderer,
      gpuBackend === 'webgpu' ? webgpuCanvas : gpuCanvas, scrollOffset,
      logicalCanvasWidth, logicalCanvasHeight, this.mapRenderer, mapGrid))
    if (gpuStaticGround) frameDrawCalls += groundPass.stats.drawCalls
    if (groundPass) groundPass.stats.active = gpuStaticGround
    const showWebGPUCanvas = gpuBackend === 'webgpu' || (
      wantsWebGPU &&
      this.webgpuRenderer &&
      this.webgpuRenderer.status !== 'failed' &&
      this.webgpuRenderer.status !== 'idle'
    )
    if (webgpuCanvas?.style) webgpuCanvas.style.display = showWebGPUCanvas ? 'block' : 'none'
    if (gpuCanvas?.style) gpuCanvas.style.display = gpuBackend === 'webgpu' ? 'none' : 'block'
    if (gpuBackend === 'webgpu') {
      this.publishTerrainFrame('webgpu', 'active')
    } else if (wantsWebGPU) {
      const reasonCode = this.webgpuRenderer?.frameFallbackReason || 'not-ready'
      const failureSummary = reasonCode === 'failed'
        ? summarizeWebGPUFailure(this.webgpuRenderer?.failureReason)
        : null
      this.publishTerrainFrame(
        gpuBackend === 'cpu' ? 'cpu' : 'webgl',
        reasonCode === 'not-ready' ? 'starting' : 'fallback',
        reasonCode,
        failureSummary
      )
    } else {
      this.publishTerrainFrame(gpuBackend === 'cpu' ? 'cpu' : 'webgl', 'chosen')
    }
    this.publishGpuOverlay(gpuBackend, frameDrawCalls, webgpuCanvas, gpuCanvas)

    // Build occupancy map for visualization if needed
    let occupancyMap = null
    if (gameState.occupancyVisible) {
      occupancyMap = gameState.occupancyMap
    }

    this.mapRenderer.render(
      gameCtx,
      mapGrid,
      scrollOffset,
      gameCanvas,
      gameState,
      occupancyMap,
      {
        units,
        gpuStaticGround,
        skipBaseLayer: gpuRendered && !gpuWaterOnly,
        skipWaterSot: gpuRendered && (gpuBackend === 'webgpu' ? this.webgpuRenderer?.rendersWaterSot : this.gpuRenderer?.rendersWaterSot),
        skipWaterBase: gpuRendered && gpuWaterOnly,
        gpuRenderedResources: gpuRendered && !gpuWaterOnly,
        separateWaterLayer: needsCpuTerrainComposite && !gpuRendered,
        gpuRenderedStreetTerrain: gpuRendered && !gpuWaterOnly && hasGpuStreetAtlas
      }
    )
    const terrainMs = framePhases.end(FRAME_PHASE.terrain)
    framePhases.noteDrawCalls(frameDrawCalls)

    const activeGpuRenderer = gpuBackend === 'webgpu' ? this.webgpuRenderer : this.gpuRenderer
    gameState.renderStats = {
      ...(gameState.renderStats || {}),
      mapChunks: this.mapRenderer.getLastFrameChunkStats?.() || null,
      gpuTiming: activeGpuRenderer?.gpuTiming || null,
      gpuOverlay: this.gpuOverlay,
      gpuStaticGround: groundPass?.stats || null,
      gpuTerrain: {
        rendered: gpuRendered,
        backend: gpuBackend,
        requestedBackend: RENDERER_BACKEND,
        rendererBackendChoice: getRendererBackendChoice(),
        webgpuStatus: this.webgpuRenderer?.getStatus?.() || null,
        waterOnly: gpuWaterOnly,
        streetAtlas: gpuRendered && !gpuWaterOnly && hasGpuStreetAtlas
      }
    }
    const showMapHud = !isZenModeEnabled()
    if (showMapHud && gameState.dzmOverlayIndex !== -1) {
      const ids = Object.keys(gameState.dangerZoneMaps || {})
      const pid = ids[gameState.dzmOverlayIndex]
      if (gameState.dzmOverlayLayer === 'dynamic') {
        const dynamic = pid ? gameState.dynamicDangerMaps?.[pid] : null
        if (dynamic) this.dangerZoneRenderer.renderDynamic(gameCtx, dynamic, scrollOffset, pid)
      } else {
        const dzm = pid ? gameState.dangerZoneMaps[pid] : null
        if (dzm) this.dangerZoneRenderer.render(gameCtx, dzm, scrollOffset, pid)
      }
    }
    const opacityLevel = Number.isFinite(gameState.entityImageOpacityLevel)
      ? gameState.entityImageOpacityLevel
      : 0
    const entityImageAlpha = opacityLevel === 1 ? 0.5 : (opacityLevel === 2 ? 0 : 1)

    const {
      groundedUnits,
      airborneUnits,
      descendingUnits,
      visibleGroundedUnits,
      visibleAirborneUnits,
      visibleDescendingUnits,
      visibleBuildings,
      visibleFactories,
      exitingUnits,
      visibleExitingUnits
    } = this.partitionUnitsByRenderLayer(units)
    const frameEntityIndex = this.prepareFrameEntityIndex(
      units,
      buildings,
      factories,
      gameState.unitWrecks,
      gameState
    )
    this.unitRenderer.collectVisibleUnits(gameCtx, exitingUnits, scrollOffset, visibleExitingUnits)
    this.unitRenderer.collectVisibleUnits(gameCtx, groundedUnits, scrollOffset, visibleGroundedUnits)
    this.unitRenderer.collectVisibleUnits(gameCtx, airborneUnits, scrollOffset, visibleAirborneUnits)
    this.unitRenderer.collectVisibleUnits(gameCtx, descendingUnits, scrollOffset, visibleDescendingUnits)
    prepareQuadcopterDisplaySpacing(visibleAirborneUnits, visibleDescendingUnits, visibleGroundedUnits)
    this.buildingRenderer.collectVisibleBuildings(gameCtx, buildings, scrollOffset, visibleBuildings)
    this.buildingRenderer.collectVisibleBuildings(gameCtx, factories, scrollOffset, visibleFactories)

    framePhases.begin(FRAME_PHASE.entities)
    const entityBasesSpan = renderProfiler.startSpan(PROFILER_SPAN_IDS.ENTITY_BASES)
    gameCtx.save()
    // Dark oil is masked by existing decoration/crystal art; its flames
    // remain in their normal ground-decal layer beneath entity shadows.
    renderOilTrails(gameCtx, gameState, scrollOffset, mapGrid, visibleGroundedUnits,
      maskCtx => this.mapRenderer.maskOilForeground?.(maskCtx, mapGrid, scrollOffset, gameCanvas, gameState))
    const landingMarkerAlpha = gameCtx.globalAlpha
    gameCtx.globalAlpha *= entityImageAlpha
    const exitRegistry = this.buildingRenderer.preparedSpriteRegistry
    if (UNIT_SHADOWS_ENABLED && entityImageAlpha > 0 && (visibleGroundedUnits.length || visibleExitingUnits.length)) {
      const compositeShadows = gameCtx.canvas && gameCtx.getTransform && gameCtx.canvas.width * gameCtx.canvas.height * 4 <= 64 * 1024 * 1024
      let shadowCtx = gameCtx
      if (compositeShadows) {
        if (!this.unitShadowLayer) this.unitShadowLayer = document.createElement('canvas')
        const layer = this.unitShadowLayer
        if (layer.width !== gameCtx.canvas.width || layer.height !== gameCtx.canvas.height) {
          layer.width = gameCtx.canvas.width
          layer.height = gameCtx.canvas.height
        }
        shadowCtx = layer.getContext('2d')
        shadowCtx.resetTransform()
        shadowCtx.clearRect(0, 0, layer.width, layer.height)
        shadowCtx.setTransform(gameCtx.getTransform())
      }
      const shadowAlpha = gameCtx.globalAlpha
      for (const unit of visibleExitingUnits) {
        if (unit.factoryExit.planeFactory) continue
        const visibility = factoryExitVisibility(unit)
        if (visibility <= 0) continue
        shadowCtx.globalAlpha = shadowAlpha * visibility
        this.unitRenderer.renderUnitShadow(shadowCtx, unit, scrollOffset)
      }
      for (const unit of visibleGroundedUnits) {
        shadowCtx.globalAlpha = shadowAlpha
        this.unitRenderer.renderUnitShadow(shadowCtx, unit, scrollOffset)
      }
      gameCtx.globalAlpha = shadowAlpha
      if (compositeShadows) {
        gameCtx.globalAlpha = 1
        gameCtx.drawImage(this.unitShadowLayer, 0, 0, logicalCanvasWidth, logicalCanvasHeight)
        gameCtx.globalAlpha = shadowAlpha
      }
    }
    for (const unit of visibleExitingUnits) {
      const visibility = factoryExitVisibility(unit)
      if (visibility <= 0) continue
      gameCtx.save()
      gameCtx.globalAlpha *= visibility
      this.singleExitingUnit[0] = unit
      this.unitRenderer.renderBases(gameCtx, this.singleExitingUnit, scrollOffset, true)
      gameCtx.restore()
    }
    this.buildingRenderer.beginOverhangs()
    this.buildingRenderer.renderBases(gameCtx, visibleBuildings, mapGrid, scrollOffset, true)
    if (showMapHud && entityImageAlpha > 0) {
      renderCulledOrdinaryServiceCircles(gameCtx, buildings, visibleBuildings, scrollOffset,
        gameState.humanPlayer, logicalCanvasWidth, logicalCanvasHeight)
    }
    // Render initial construction yards using the same renderer
    this.buildingRenderer.renderBases(gameCtx, visibleFactories, mapGrid, scrollOffset, true)
    // BUG-afc6d88f387a4cc2b68d289e38006fd8: airfield markers belong above buildings but below unit artwork.
    // Carrier markers remain in the HUD pass above the deck, below its aircraft.
    if (showMapHud) {
      this.movementTargetRenderer.refreshLandingSpots(units)
      this.movementTargetRenderer.renderLandingSpots(gameCtx, scrollOffset, false, landingMarkerAlpha)
    }
    // Redraw exiting units over the factory's dirt apron, still hidden behind its walls.
    for (const unit of visibleExitingUnits) {
      gameCtx.save()
      const visibility = factoryExitVisibility(unit)
      if (visibility > 0 && clipOutsideFactoryBody(gameCtx, unit, scrollOffset)) {
        gameCtx.globalAlpha *= visibility
        this.singleExitingUnit[0] = unit
        this.unitRenderer.renderBases(gameCtx, this.singleExitingUnit, scrollOffset, true)
        renderFactoryExitEffects(gameCtx, unit, scrollOffset, exitRegistry)
      }
      gameCtx.restore()
    }
    // Naval wakes belong to the water layer beneath ships and fade after movement stops.
    this.effectsRenderer.renderShipWakes?.(gameCtx, gameState, scrollOffset, mapGrid)
    this.effectsRenderer.renderDepthCharges?.(gameCtx, gameState, scrollOffset)
    this.wreckRenderer.render(gameCtx, gameState.unitWrecks || [], scrollOffset, frameEntityIndex)
    this.unitRenderer.renderBases(gameCtx, visibleGroundedUnits, scrollOffset, true)
    this.buildingRenderer.renderOverhangs(gameCtx)
    if (this.textureManager.integratedSpriteSheetMode) {
      renderCityOverhangs(gameCtx, mapGrid, scrollOffset, logicalCanvasWidth, logicalCanvasHeight, gameState)
    }
    gameCtx.restore()
    renderProfiler.endSpan(entityBasesSpan)
    entitiesMs += framePhases.end(FRAME_PHASE.entities)

    framePhases.begin(FRAME_PHASE.effects)
    this.effectsRenderer.render(gameCtx, bullets, gameState, units, scrollOffset)
    renderFires(gameCtx, gameState, mapGrid, units, scrollOffset)
    renderNavalFireArtwork(gameCtx, gameState, visibleGroundedUnits, scrollOffset, frameEntityIndex)

    // Render mine indicators (skull overlays)
    if (showMapHud) renderMineIndicators(gameCtx, scrollOffset)

    // Render mine deployment and sweep previews
    if (showMapHud && gameState.mineDeploymentPreview) {
      renderMineDeploymentPreview(gameCtx, gameState.mineDeploymentPreview, scrollOffset)
    }
    if (showMapHud && gameState.sweepAreaPreview) {
      renderSweepAreaPreview(gameCtx, gameState.sweepAreaPreview, scrollOffset)
    }
    if (showMapHud && gameState.mineFreeformPaint) {
      renderFreeformSweepPreview(gameCtx, gameState.mineFreeformPaint, scrollOffset)
    }
    effectsMs = framePhases.end(FRAME_PHASE.effects)

    framePhases.begin(FRAME_PHASE.ui)
    const hudSpan = renderProfiler.startSpan(PROFILER_SPAN_IDS.HUD)
    if (showMapHud) {
      // Render movement target indicators (green triangles)
      this.movementTargetRenderer.render(gameCtx, units, scrollOffset)
      this.pathPlanningRenderer.render(gameCtx, units, scrollOffset, frameEntityIndex, logicalCanvasWidth, logicalCanvasHeight)

      // Render retreat target indicators (orange circles)
      this.retreatTargetRenderer.renderRetreatTargets(gameCtx, units, scrollOffset)

      // Render guard mode indicators
      this.guardRenderer.render(gameCtx, units, scrollOffset)
      this.coverRenderer.render(gameCtx, units, scrollOffset)

      // Render queued attack chains (AGF ordering)
      this.renderQueuedAttackLines(gameCtx, scrollOffset)

      // Render harvester HUD overlay (if enabled)
      this.harvesterHUD.render(gameCtx, units, gameState, scrollOffset, frameEntityIndex)
    }

    uiMs += framePhases.end(FRAME_PHASE.ui)
    framePhases.begin(FRAME_PHASE.entities)
    const entityOverlaysSpan = renderProfiler.startSpan(PROFILER_SPAN_IDS.ENTITY_OVERLAYS)
    if (showMapHud) {
      renderCityHealthBars(gameCtx, mapGrid, scrollOffset)
      this.buildingRenderer.renderOverlays(gameCtx, visibleBuildings, scrollOffset, true, frameEntityIndex)
      this.buildingRenderer.renderOverlays(gameCtx, visibleFactories, scrollOffset, true, frameEntityIndex)
    }
    // A cleared index means there are no targets. Pass it to avoid scanning the selection for each unit.
    this.unitRenderer.renderOverlays(gameCtx, visibleGroundedUnits, scrollOffset, this.frameEntityIndex, units, true)
    gameCtx.save()
    gameCtx.globalAlpha *= entityImageAlpha
    // FEAT-9477cb920f3d4ce88a415cbda99849ca: decorative contrails sample the
    // rendered jet poses into a bounded presentation history and paint beneath
    // the aircraft artwork. Presentation-only; no gameplay state changes.
    const contrailTime = getSimulationTime(gameState)
    updateContrailTrails(entityImageAlpha > 0 ? visibleAirborneUnits : null, contrailTime, gameState.humanPlayer)
    if (entityImageAlpha > 0) {
      renderContrailTrails(gameCtx, scrollOffset, logicalCanvasWidth, logicalCanvasHeight, contrailTime)
    }
    // Cargo and canopies paint before the aircraft, so a release at the tail stays behind the fuselage.
    this.unitRenderer.renderBases(gameCtx, visibleDescendingUnits, scrollOffset, true)
    this.unitRenderer.renderC5Canopies(gameCtx, visibleDescendingUnits, scrollOffset)
    this.unitRenderer.renderBases(gameCtx, visibleAirborneUnits, scrollOffset, true)
    // Late ordinary world art must not expose uncharted terrain or objects.
    this.mapRenderer.paintFinalShadowOfWar?.(gameCtx, scrollOffset, logicalCanvasWidth, logicalCanvasHeight, gameState)
    // The decorative launch artwork flies over ordinary map assets; its front
    // catch arm is drawn last within this pass, while interface layers remain above.
    drawCivilianLaunchForeground(gameCtx, gameState)
    gameCtx.restore()
    this.unitRenderer.renderOverlays(gameCtx, visibleDescendingUnits, scrollOffset, this.frameEntityIndex, units, true)
    this.unitRenderer.renderOverlays(gameCtx, visibleAirborneUnits, scrollOffset, this.frameEntityIndex, units, true)
    renderProfiler.endSpan(entityOverlaysSpan)
    entitiesMs += framePhases.end(FRAME_PHASE.entities)
    framePhases.begin(FRAME_PHASE.ui)
    if (showMapHud) this.buildingRenderer.renderHudHoverTooltip(gameCtx, buildings, scrollOffset, factories)

    this.uiRenderer.render(gameCtx, gameCanvas, gameState, selectionActive, selectionStart, selectionEnd, scrollOffset, factories, buildings, mapGrid, units)
    renderProfiler.endSpan(hudSpan)
    uiMs += framePhases.end(FRAME_PHASE.ui)
    if (monitorTiming) {
      performanceMonitor.recordRendererPhases({ terrainMs, entitiesMs, effectsMs, uiMs })
    }
    updatePreparedSpriteDemand({
      moving: Boolean(gameState.isRightDragging || gameState.keyboardCameraX || gameState.keyboardCameraY || gameState.dragVelocity?.x || gameState.dragVelocity?.y),
      capturedAt: typeof performance !== 'undefined' ? performance.now() : 0,
      camera: { x: scrollOffset?.x, y: scrollOffset?.y, width: gameCanvas?.width, height: gameCanvas?.height }
    })
  }

  renderMinimap(minimapCtx, minimapCanvas, mapGrid, scrollOffset, gameCanvas, units, buildings, gameState) {
    if (!minimapCtx) {
      return
    }
    this.minimapRenderer.render(minimapCtx, minimapCanvas, mapGrid, scrollOffset, gameCanvas, units, buildings, gameState)
  }

  // Expose texture manager methods for compatibility
  getOrLoadImage(baseName, extensions, callback) {
    return this.textureManager.getOrLoadImage(baseName, extensions, callback)
  }

  get allTexturesLoaded() {
    return this.textureManager.allTexturesLoaded
  }
}

// canvasManager.js
// Handle canvas setup, resizing, and management
import { MOBILE_CANVAS_PIXEL_RATIO_CAP, RENDER_PIXEL_DENSITY } from '../config.js'
import { publishCanvasViewport } from './prepared/canvasViewportRegistry.js'
import { IOS_MAX_CANVAS_PIXEL_RATIO, iosOverlayPixelRatio, isIosWebKit } from './iosCanvasBudget.js'

export class CanvasManager {
  constructor() {
    this.gameCanvas = document.getElementById('gameCanvas')
    this.gameCtx = this.gameCanvas ? this.gameCanvas.getContext('2d') : null
    this.gameGpuCanvas = document.getElementById('gameCanvasGPU')
    this.gameGlCanvas = document.getElementById('gameCanvasGL')
    this.gameGl = this.initializeGlContext()
    this.minimapCanvas = document.getElementById('minimap')
    this.minimapCtx = this.minimapCanvas ? this.minimapCanvas.getContext('2d') : null
    this.adaptivePixelRatioCap = MOBILE_CANVAS_PIXEL_RATIO_CAP
    this.graphicsPixelRatioCap = Infinity
    this.platformPixelRatioCap = isIosWebKit() ? IOS_MAX_CANVAS_PIXEL_RATIO : Infinity
    // Explicit, session-only visual experiment; preserve the iOS DPR2 default.
    this.experimentalIosOverlayDpr3 = new URLSearchParams(window.location.search).get('iosOverlayDpr3') === '1'
    this.automaticDensityAdjustmentEnabled = false
    this.pixelRatio = this.resolvePixelRatio()
    this.overlayPixelRatio = this.resolveOverlayPixelRatio()
    this.densityGeneration = 0
    this.layoutGeneration = 0
    this.lastPublishedTerrainPixelRatio = null
    this.lastPublishedOverlayPixelRatio = null
    this.lastAdaptivePixelRatioCheck = 0
    this.lastAdaptivePixelRatioChange = 0
    this.stableCameraSince = 0
    this.resetTerrainDensityGovernor()
    this.handleLayoutChange = () => this.resizeCanvases()
    this.handleContextRestored = () => {
      this.gameCtx = this.gameCanvas.getContext('2d')
      this.resizeCanvases()
    }
    this.resizeObserver = null

    this.setupEventListeners()
  }

  isTouchLayout() {
    const body = typeof document !== 'undefined' ? document.body : null
    return Boolean(
      body?.classList.contains('is-touch') ||
      body?.classList.contains('mobile-landscape') ||
      body?.classList.contains('mobile-portrait')
    )
  }

  resolvePixelRatio(rawPixelRatio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1) {
    if (RENDER_PIXEL_DENSITY !== null) return RENDER_PIXEL_DENSITY
    const touchLayout = this.isTouchLayout()
    const configuredCap = touchLayout && Number.isFinite(MOBILE_CANVAS_PIXEL_RATIO_CAP)
      ? MOBILE_CANVAS_PIXEL_RATIO_CAP
      : Infinity
    const adaptiveCap = touchLayout && Number.isFinite(this.adaptivePixelRatioCap)
      ? this.adaptivePixelRatioCap
      : Infinity
    const graphicsCap = Number.isFinite(this.graphicsPixelRatioCap) ? this.graphicsPixelRatioCap : configuredCap
    const platformCap = Number.isFinite(this.platformPixelRatioCap) ? this.platformPixelRatioCap : Infinity
    const cap = Math.min(configuredCap, adaptiveCap, graphicsCap, platformCap)
    return Math.max(1, Math.min(rawPixelRatio || 1, cap))
  }

  resolveOverlayPixelRatio(rawPixelRatio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1, cssWidth, cssHeight, terrainRatio) {
    const ratio = RENDER_PIXEL_DENSITY ?? Math.max(1, rawPixelRatio || 1)
    const platformCap = Number.isFinite(this.platformPixelRatioCap) ? this.platformPixelRatioCap : Infinity
    if (platformCap === IOS_MAX_CANVAS_PIXEL_RATIO && this.experimentalIosOverlayDpr3) {
      return iosOverlayPixelRatio(ratio, cssWidth, cssHeight, terrainRatio)
    }
    return Math.max(1, Math.min(ratio, platformCap))
  }

  resetAdaptivePixelRatioCap() {
    this.adaptivePixelRatioCap = MOBILE_CANVAS_PIXEL_RATIO_CAP
    this.stableCameraSince = 0
    this.resetTerrainDensityGovernor()
    this.resizeCanvases()
  }

  setGraphicsPixelRatioCap(cap) {
    const nextCap = Number.isFinite(cap) ? Math.max(1, cap) : Infinity
    if (nextCap === this.graphicsPixelRatioCap) return false
    this.graphicsPixelRatioCap = nextCap
    this.resizeCanvases()
    return true
  }

  setAutomaticDensityAdjustmentEnabled(enabled) {
    this.automaticDensityAdjustmentEnabled = Boolean(enabled)
  }

  updateAdaptivePixelRatio(fps, now = performance.now(), cameraMoving = false) {
    const rawPixelRatio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1
    if (
      !this.automaticDensityAdjustmentEnabled ||
      RENDER_PIXEL_DENSITY !== null ||
      !this.isTouchLayout() ||
      rawPixelRatio <= 1 ||
      !Number.isFinite(fps) ||
      fps <= 0
    ) {
      return false
    }

    if (cameraMoving) {
      this.stableCameraSince = 0
      if (this.adaptivePixelRatioCap > 1 && now - this.lastAdaptivePixelRatioChange >= 750) {
        this.adaptivePixelRatioCap = 1
        this.lastAdaptivePixelRatioChange = now
        this.resizeCanvases()
        return true
      }
      return false
    }

    if (!this.stableCameraSince) this.stableCameraSince = now
    if (now - this.lastAdaptivePixelRatioCheck < 1500) {
      return false
    }
    this.lastAdaptivePixelRatioCheck = now

    let nextCap = this.adaptivePixelRatioCap
    if (fps < 55) {
      nextCap = Math.max(1, this.adaptivePixelRatioCap - 0.5)
    } else if (
      fps >= 59 &&
      now - this.stableCameraSince >= 4000 &&
      now - this.lastAdaptivePixelRatioChange >= 5000
    ) {
      nextCap = Math.min(MOBILE_CANVAS_PIXEL_RATIO_CAP, this.adaptivePixelRatioCap + 0.25)
    }

    if (Math.abs(nextCap - this.adaptivePixelRatioCap) < 0.01) {
      return false
    }

    this.adaptivePixelRatioCap = nextCap
    this.lastAdaptivePixelRatioChange = now
    this.resizeCanvases()
    return true
  }

  resetTerrainDensityGovernor() {
    this.terrainGovernor = {
      lastSample: 0,
      lowSamples: 0,
      refreshEstimate: 60,
      lastStepDown: 0
    }
  }

  /**
   * Step-down-only governor for the mobile terrain DPR (default cap 2x).
   * The frame target is the 75 FPS gate, limited by what the display can present
   * (estimated from the highest FPS observed, e.g. 60 Hz iPhones). When the measured
   * FPS stays more than 3 FPS below that target for 3 consecutive one-second samples,
   * the terrain cap drops by 0.5 (never below 1x). It never raises automatically during
   * a session, so the terrain is not re-prepared back and forth while scrolling.
   * Units, buildings and UI always stay at native DPR.
   */
  updateTerrainDensityGovernor(fps, now = performance.now()) {
    const rawPixelRatio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1
    if (!this.terrainGovernor) this.resetTerrainDensityGovernor()
    const governor = this.terrainGovernor
    if (
      this.automaticDensityAdjustmentEnabled ||
      RENDER_PIXEL_DENSITY !== null ||
      !this.isTouchLayout() ||
      rawPixelRatio <= 1 ||
      this.adaptivePixelRatioCap <= 1 ||
      !Number.isFinite(fps) ||
      fps <= 0
    ) {
      return false
    }
    if (now - governor.lastSample < 1000) return false
    governor.lastSample = now
    governor.refreshEstimate = Math.max(governor.refreshEstimate, Math.min(fps, 240))
    const target = Math.min(75, governor.refreshEstimate)
    if (fps >= target - 3) {
      governor.lowSamples = 0
      return false
    }
    governor.lowSamples += 1
    if (governor.lowSamples < 3 || now - governor.lastStepDown < 3000) return false
    governor.lowSamples = 0
    governor.lastStepDown = now
    this.adaptivePixelRatioCap = Math.max(1, this.adaptivePixelRatioCap - 0.5)
    this.resizeCanvases()
    return true
  }

  initializeGlContext() {
    if (!this.gameGlCanvas || typeof this.gameGlCanvas.getContext !== 'function') return null

    const attributes = {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false
    }

    let gl = this.gameGlCanvas.getContext('webgl2', attributes)
    if (!gl) {
      gl = this.gameGlCanvas.getContext('webgl', attributes)
    }
    return gl
  }

  setupEventListeners() {
    this.gameCanvas?.addEventListener('contextrestored', this.handleContextRestored)
    window.addEventListener('resize', this.handleLayoutChange)
    window.addEventListener('orientationchange', this.handleLayoutChange)
    window.visualViewport?.addEventListener('resize', this.handleLayoutChange)
    document.addEventListener('canvas-layout-invalidated', this.handleLayoutChange)
    if (typeof globalThis.ResizeObserver === 'function') {
      const sidebar = document.getElementById('sidebar')
      if (sidebar) {
        this.resizeObserver = new globalThis.ResizeObserver(this.handleLayoutChange)
        this.resizeObserver.observe(sidebar)
      }
    }
    this.resizeCanvases()
  }

  dispose() {
    this.gameCanvas?.removeEventListener('contextrestored', this.handleContextRestored)
    window.removeEventListener('resize', this.handleLayoutChange)
    window.removeEventListener('orientationchange', this.handleLayoutChange)
    window.visualViewport?.removeEventListener('resize', this.handleLayoutChange)
    document.removeEventListener('canvas-layout-invalidated', this.handleLayoutChange)
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
  }

  resizeCanvases({ notifyDensity = true } = {}) {
    const rawPixelRatio = window.devicePixelRatio || 1
    const terrainPixelRatio = this.resolvePixelRatio(rawPixelRatio)
    const body = document.body
    const bodyStyle = body ? window.getComputedStyle(body) : null
    const parseSafeInset = (value) => {
      if (!value) return 0
      const parsed = parseFloat(value)
      return Number.isFinite(parsed) ? parsed : 0
    }

    let safeLeft = bodyStyle ? parseSafeInset(bodyStyle.getPropertyValue('--safe-area-left')) : 0
    let safeRight = bodyStyle ? parseSafeInset(bodyStyle.getPropertyValue('--safe-area-right')) : 0
    let safeTop = bodyStyle ? parseSafeInset(bodyStyle.getPropertyValue('--safe-area-top')) : 0
    let safeBottom = bodyStyle ? parseSafeInset(bodyStyle.getPropertyValue('--safe-area-bottom')) : 0

    const isTouchLayout = body ? body.classList.contains('is-touch') : false

    const viewport = window.visualViewport

    const layoutWidthCandidates = []
    layoutWidthCandidates.push(window.innerWidth)
    if (viewport && viewport.width) {
      layoutWidthCandidates.push(viewport.width)
    }
    if (document.documentElement && document.documentElement.clientWidth) {
      layoutWidthCandidates.push(document.documentElement.clientWidth)
    }

    const validLayoutWidths = layoutWidthCandidates.filter(v => Number.isFinite(v) && v > 0)
    const layoutViewportWidth = validLayoutWidths.length
      ? Math.max(...validLayoutWidths)
      : this.gameCanvas.clientWidth || 0

    const layoutHeightCandidates = []
    layoutHeightCandidates.push(window.innerHeight)
    if (viewport && viewport.height) {
      layoutHeightCandidates.push(viewport.height)
    }
    if (document.documentElement && document.documentElement.clientHeight) {
      layoutHeightCandidates.push(document.documentElement.clientHeight)
    }

    const validLayoutHeights = layoutHeightCandidates.filter(v => Number.isFinite(v) && v > 0)
    const layoutViewportHeight = validLayoutHeights.length
      ? Math.max(...validLayoutHeights)
      : this.gameCanvas.clientHeight || 0

    const screenWidth = isTouchLayout && window.screen && window.screen.width
      ? window.screen.width / rawPixelRatio
      : 0
    const screenHeight = isTouchLayout && window.screen && window.screen.height
      ? window.screen.height / rawPixelRatio
      : 0

    if (viewport) {
      const totalWidth = Math.max(layoutViewportWidth, screenWidth)
      const totalHeight = Math.max(layoutViewportHeight, screenHeight)

      const viewportOffsetLeft = Number.isFinite(viewport.offsetLeft) ? viewport.offsetLeft : 0
      const viewportOffsetTop = Number.isFinite(viewport.offsetTop) ? viewport.offsetTop : 0
      const viewportWidth = Number.isFinite(viewport.width) ? viewport.width : 0
      const viewportHeight = Number.isFinite(viewport.height) ? viewport.height : 0

      const fallbackRight = Math.max(0, totalWidth - viewportWidth - viewportOffsetLeft)
      const fallbackBottom = Math.max(0, totalHeight - viewportHeight - viewportOffsetTop)

      safeLeft = Math.max(safeLeft, viewportOffsetLeft)
      safeRight = Math.max(safeRight, fallbackRight)
      safeTop = Math.max(safeTop, viewportOffsetTop)
      safeBottom = Math.max(safeBottom, fallbackBottom)
    }
    const sidebar = document.getElementById('sidebar')
    const rawSidebarWidth = sidebar ? sidebar.getBoundingClientRect().width : 250
    const mobileLandscape = body ? body.classList.contains('mobile-landscape') : false
    const mobilePortrait = body ? body.classList.contains('mobile-portrait') : false
    const sidebarCollapsed = body
      ? body.classList.contains('sidebar-collapsed') || body.classList.contains('sidebar-condensed')
      : false
    const reserveSidebarSpace = !mobileLandscape && !(mobilePortrait && sidebarCollapsed)
    const safeAdjustment = mobileLandscape ? safeLeft : 0
    const sidebarBaseWidth = Math.max(0, rawSidebarWidth - safeAdjustment)

    if (document.documentElement) {
      document.documentElement.style.setProperty('--sidebar-width', `${sidebarBaseWidth}px`)
    }

    const baseCanvasWidth = mobileLandscape
      ? Math.max(layoutViewportWidth + safeLeft + safeRight, screenWidth, 0)
      : layoutViewportWidth
    const baseCanvasHeight = mobileLandscape
      ? Math.max(layoutViewportHeight + safeTop + safeBottom, screenHeight, 0)
      : layoutViewportHeight

    // Set canvas display size (CSS)
    const effectiveSidebarWidth = reserveSidebarSpace ? rawSidebarWidth : 0
    const canvasCssWidth = mobileLandscape
      ? Math.max(0, baseCanvasWidth)
      : Math.max(0, layoutViewportWidth - effectiveSidebarWidth)
    const canvasCssHeight = Math.max(0, baseCanvasHeight)
    const overlayPixelRatio = this.resolveOverlayPixelRatio(rawPixelRatio, canvasCssWidth, canvasCssHeight, terrainPixelRatio)
    const densityChanged = terrainPixelRatio !== this.lastPublishedTerrainPixelRatio ||
      overlayPixelRatio !== this.lastPublishedOverlayPixelRatio
    if (densityChanged) {
      this.densityGeneration++
      this.lastPublishedTerrainPixelRatio = terrainPixelRatio
      this.lastPublishedOverlayPixelRatio = overlayPixelRatio
    }
    this.layoutGeneration++
    this.pixelRatio = terrainPixelRatio
    this.overlayPixelRatio = overlayPixelRatio
    const rightUi = mobileLandscape
      ? document.getElementById('mobileBuildMenuContainer')
      : null
    const rightUiVisible = rightUi && rightUi.getAttribute('aria-hidden') !== 'true'
    const measuredRightUiWidth = rightUiVisible && typeof rightUi.getBoundingClientRect === 'function'
      ? rightUi.getBoundingClientRect().width
      : 0
    const rightUiWidth = Number.isFinite(measuredRightUiWidth) ? measuredRightUiWidth : 0
    const playableCanvasWidth = Math.max(
      0,
      canvasCssWidth - safeLeft - Math.max(safeRight, rightUiWidth)
    )
    const playableCanvasHeight = Math.max(0, canvasCssHeight - safeTop - safeBottom)

    const applyCanvasLayout = (canvas) => {
      if (!canvas) return
      canvas.style.position = mobileLandscape ? 'fixed' : 'absolute'
      if (mobileLandscape) {
        canvas.style.left = `${-safeLeft}px`
        canvas.style.right = `${-safeRight}px`
      } else {
        canvas.style.left = `${effectiveSidebarWidth}px`
        canvas.style.right = 'auto'
      }
      canvas.style.width = `${canvasCssWidth}px`
      canvas.style.height = `${canvasCssHeight}px`
      canvas.style.top = mobileLandscape ? `${-safeTop}px` : '0px'
      canvas.style.bottom = mobileLandscape ? `${-safeBottom}px` : 'auto'
    }

    applyCanvasLayout(this.gameGlCanvas)
    applyCanvasLayout(this.gameGpuCanvas)
    applyCanvasLayout(this.gameCanvas)

    // Keep the expensive terrain layers on the adaptive DPR budget. The
    // transparent 2D canvas contains units, buildings, labels, and gameplay UI,
    // so it must remain at the device's native DPR for maximum clarity.
    const terrainTargetWidth = Math.max(1, Math.round(canvasCssWidth * terrainPixelRatio))
    const terrainTargetHeight = Math.max(1, Math.round(canvasCssHeight * terrainPixelRatio))
    const overlayTargetWidth = Math.max(1, Math.round(canvasCssWidth * overlayPixelRatio))
    const overlayTargetHeight = Math.max(1, Math.round(canvasCssHeight * overlayPixelRatio))

    if (this.gameGlCanvas) {
      if (this.gameGlCanvas.width !== terrainTargetWidth) this.gameGlCanvas.width = terrainTargetWidth
      if (this.gameGlCanvas.height !== terrainTargetHeight) this.gameGlCanvas.height = terrainTargetHeight
      if (this.gameGl) {
        this.gameGl.viewport(0, 0, terrainTargetWidth, terrainTargetHeight)
      }
    }
    if (this.gameGpuCanvas) {
      if (this.gameGpuCanvas.width !== terrainTargetWidth) this.gameGpuCanvas.width = terrainTargetWidth
      if (this.gameGpuCanvas.height !== terrainTargetHeight) this.gameGpuCanvas.height = terrainTargetHeight
    }

    if (this.gameCanvas.width !== overlayTargetWidth) this.gameCanvas.width = overlayTargetWidth
    if (this.gameCanvas.height !== overlayTargetHeight) this.gameCanvas.height = overlayTargetHeight

    publishCanvasViewport(this.gameGlCanvas, {
      logicalWidth: canvasCssWidth,
      logicalHeight: canvasCssHeight,
      backingWidth: terrainTargetWidth,
      backingHeight: terrainTargetHeight,
      density: terrainPixelRatio,
      playableWidth: playableCanvasWidth,
      playableHeight: playableCanvasHeight,
      densityGeneration: this.densityGeneration
    })
    publishCanvasViewport(this.gameGpuCanvas, {
      logicalWidth: canvasCssWidth,
      logicalHeight: canvasCssHeight,
      backingWidth: terrainTargetWidth,
      backingHeight: terrainTargetHeight,
      density: terrainPixelRatio,
      playableWidth: playableCanvasWidth,
      playableHeight: playableCanvasHeight,
      densityGeneration: this.densityGeneration
    })
    publishCanvasViewport(this.gameCanvas, {
      logicalWidth: canvasCssWidth,
      logicalHeight: canvasCssHeight,
      backingWidth: overlayTargetWidth,
      backingHeight: overlayTargetHeight,
      density: overlayPixelRatio,
      playableWidth: playableCanvasWidth,
      playableHeight: playableCanvasHeight,
      densityGeneration: this.densityGeneration
    })

    // Scale the drawing context to counter the device pixel ratio
    if (this.gameCtx) {
      this.gameCtx.setTransform(1, 0, 0, 1, 0, 0)
      this.gameCtx.scale(overlayPixelRatio, overlayPixelRatio)

      // Maintain high-quality rendering
      this.gameCtx.imageSmoothingEnabled = true
      this.gameCtx.imageSmoothingQuality = 'high'
    }

    // Set minimap size - make it fit entirely in the sidebar
    const minimapWidth = Math.max(140, Math.round(rawSidebarWidth - 20))
    const minimapHeight = Math.round(minimapWidth * 0.6)
    this.minimapCanvas.style.width = `${minimapWidth}px`
    this.minimapCanvas.style.height = `${minimapHeight}px`
    const minimapTargetWidth = Math.max(1, Math.round(minimapWidth * terrainPixelRatio))
    const minimapTargetHeight = Math.max(1, Math.round(minimapHeight * terrainPixelRatio))
    if (this.minimapCanvas.width !== minimapTargetWidth) this.minimapCanvas.width = minimapTargetWidth
    if (this.minimapCanvas.height !== minimapTargetHeight) this.minimapCanvas.height = minimapTargetHeight
    publishCanvasViewport(this.minimapCanvas, {
      logicalWidth: minimapWidth,
      logicalHeight: minimapHeight,
      backingWidth: minimapTargetWidth,
      backingHeight: minimapTargetHeight,
      density: terrainPixelRatio,
      densityGeneration: this.densityGeneration
    })

    // Scale minimap context
    if (this.minimapCtx) {
      this.minimapCtx.setTransform(1, 0, 0, 1, 0, 0)
      this.minimapCtx.scale(terrainPixelRatio, terrainPixelRatio)
      this.minimapCtx.imageSmoothingEnabled = true
      this.minimapCtx.imageSmoothingQuality = 'high'
    }

    if (typeof document !== 'undefined') {
      if (window.gameState) {
        window.gameState.canvasPixelRatio = terrainPixelRatio
        window.gameState.overlayCanvasPixelRatio = overlayPixelRatio
        window.gameState.rawCanvasPixelRatio = rawPixelRatio
      }
      document.dispatchEvent(new CustomEvent('canvas-resized', {
        detail: {
          width: canvasCssWidth,
          height: canvasCssHeight,
          pixelRatio: terrainPixelRatio,
          overlayPixelRatio,
          densityGeneration: this.densityGeneration,
          layoutGeneration: this.layoutGeneration
        }
      }))
      if (densityChanged && notifyDensity) {
        document.dispatchEvent(new CustomEvent('canvas-density-changed', {
          detail: {
            generation: this.densityGeneration,
            pixelRatio: terrainPixelRatio,
            overlayPixelRatio,
            rawPixelRatio
          }
        }))
      }
    }
  }

  getGameCanvas() {
    return this.gameCanvas
  }

  getGameContext() {
    return this.gameCtx
  }

  getGameGlContext() {
    return this.gameGl
  }

  getGameGlCanvas() {
    return this.gameGlCanvas
  }

  getGameGpuCanvas() {
    return this.gameGpuCanvas
  }

  getMinimapCanvas() {
    return this.minimapCanvas
  }

  getMinimapContext() {
    return this.minimapCtx
  }
}

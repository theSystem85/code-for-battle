import { RenderBudget } from './renderBudget.js'
import { evaluateMusicDirector } from '../audio/musicDirector.js'
import { updateDirectedMusic } from '../sound.js'
import { TILE_SIZE, UNIT_COSTS } from '../config.js'
// gameLoop.js
// Handle game loop and animation management

import { gameState } from '../gameState.js'
import { synchronizeAiaSessionView } from '../aia/aiaController.js'
import { updateGame } from '../updateGame.js'
import { renderGame, renderMinimap } from '../rendering.js'
import { updateBuildingsUnderRepair, updateBuildingsAwaitingRepair } from '../buildings.js'
import { updateEnergyBar } from '../ui/energyBar.js'
import { updateMoneyBar } from '../ui/moneyBar.js'
import { milestoneSystem } from './milestoneSystem.js'
import { FPSDisplay } from '../ui/fpsDisplay.js'
import { logPerformance } from '../performanceUtils.js'
import { syncBattlefieldAmbience } from '../audio/ambienceManager.js'
import { pauseAllSounds, resumeAllSounds } from '../sound.js'
import { updateMapScrolling } from './gameStateManager.js'
import { isLockstepEnabled, processLockstepTick } from '../network/gameCommandSync.js'
import { LOCKSTEP_CONFIG, MS_PER_TICK } from '../network/lockstepManager.js'
import { advanceSimulationTime, getFixedSimulationStepMs, getSimulationTime } from './time.js'
import { runOrbitalAuthorityStep } from './orbitalPurchaseIntegration.js'
import { syncDedicatedOrbitalButtons } from '../ui/orbitalOrderControls.js'
import { performanceMonitor } from '../performance/performanceMonitor.js'
import { FRAME_PHASE, framePhases } from '../performance/framePhases.js'
import { PROFILER_SPAN_IDS } from '../performance/profilerIds.js'
import { getCanvasLogicalSize } from '../rendering/renderingUtils.js'
import { initGamepadSupport, pollGamepads } from '../input/gamepad/gamepadRuntime.js'
import { bootMark } from '../ui/bootTiming.js'
import { finishBootFrame } from '../ui/bootProgress.js'
import { applyLiveSwapAtSafePoint } from '../pwa/liveSwapScheduler.js'

const MOBILE_FRAME_WATCHDOG_MS = 250
const MAX_FOREGROUND_SIMULATION_DELTA_MS = 100

export class GameLoop {
  constructor(canvasManager, productionController, mapGrid, factories, units, bullets, productionQueue, moneyEl, gameTimeEl) {
    this.renderBudget = new URLSearchParams(globalThis.location?.search).get('renderFirst') === '1'
      ? new RenderBudget() : null
    this.canvasManager = canvasManager
    this.productionController = productionController
    this.mapGrid = mapGrid
    this.factories = factories
    this.units = units
    this.bullets = bullets
    this.productionQueue = productionQueue
    this.moneyEl = moneyEl
    this.moneyDisplays = new Set()
    if (moneyEl) {
      this.moneyDisplays.add(moneyEl)
    }
    this.gameTimeEl = gameTimeEl

    this.lastFrameTime = null
    this.gameInitialized = false
    this.allAssetsLoaded = false
    this.running = false
    this.animationId = null
    this.frameTimeoutId = null
    this.scheduledFrameToken = 0
    this.lastSchedulerSource = 'none'
    this.lastSchedulerDelayMs = 0
    this.fpsDisplay = new FPSDisplay()
    this.forceRender = false
    this.battlefieldCovered = false
    this.lastMinimapRenderTime = 0

    // Track last UI update values to avoid unnecessary DOM writes
    this.lastMoneyDisplayed = null
    this.lastMoneyUpdate = 0
    this.lastGameTimeUpdate = 0
    this.lastEnergyUpdate = 0
    this.lastMoneyBarUpdate = 0

    // Set the production controller reference in milestone system
    milestoneSystem.setProductionController(productionController)

    // Set the production controller reference in production queue
    productionQueue.setProductionController(productionController)

    // Track pause state to manage audio playback
    this.wasPaused = gameState.gamePaused

    this.refreshMobileDisplays()
    initGamepadSupport()
  }

  refreshMobileDisplays() {
    if (this.moneyEl && !this.moneyDisplays.has(this.moneyEl)) {
      this.moneyDisplays.add(this.moneyEl)
    }

    const mobileMoneyValue = document.getElementById('mobileMoneyValue')
    if (mobileMoneyValue) {
      this.moneyDisplays.add(mobileMoneyValue)
    }
  }

  setAssetsLoaded(loaded) {
    if (!loaded) this.fpsDisplay.breakMicrostutterContinuity()
    this.allAssetsLoaded = loaded
  }

  start() {
    this.fpsDisplay.resetMicrostutters()
    this.running = true
    this.lastFrameTime = null
    this.forceRender = true
    this.scheduleNextFrame()
  }

  stop() {
    this.fpsDisplay.breakMicrostutterContinuity()
    this.running = false
    this.cancelScheduledFrame()
  }

  cancelScheduledFrame() {
    this.scheduledFrameToken++
    if (this.animationId !== null) {
      cancelAnimationFrame(this.animationId)
      this.animationId = null
    }

    if (this.frameTimeoutId !== null) {
      clearTimeout(this.frameTimeoutId)
      this.frameTimeoutId = null
    }
  }

  // BUG-ac28a12bf055480299e1106408a86e2a — the opaque archive covers every game canvas.
  setBattlefieldCovered(covered) {
    if (this.battlefieldCovered === covered) return
    this.battlefieldCovered = covered
    this.fpsDisplay.breakMicrostutterContinuity()
    if (!covered) {
      this.lastMinimapRenderTime = -Infinity
      this.requestRender()
    }
  }

  requestRender() {
    if (!this.running) {
      return
    }
    // Set forceRender to ensure paused frames render (needed for map editor)
    this.forceRender = true
    this.scheduleNextFrame()
  }

  resumeFromPause() {
    if (!this.running) {
      return
    }

    this.fpsDisplay.breakMicrostutterContinuity()
    this.forceRender = true
    this.lastFrameTime = null
    this.scheduleNextFrame()
  }

  scheduleNextFrame() {
    if (!this.running || this.animationId !== null || this.frameTimeoutId !== null) {
      return
    }

    if (gameState.frameLimiterEnabled !== false) {
      const token = ++this.scheduledFrameToken
      const scheduledAt = performance.now()
      const runFrame = (timestamp, source) => {
        if (!this.running || token !== this.scheduledFrameToken) return
        this.scheduledFrameToken++
        if (source === 'raf' && this.frameTimeoutId !== null) {
          clearTimeout(this.frameTimeoutId)
        } else if (source === 'watchdog' && this.animationId !== null) {
          cancelAnimationFrame(this.animationId)
        }
        this.animationId = null
        this.frameTimeoutId = null
        this.lastSchedulerSource = source
        this.lastSchedulerDelayMs = Math.max(0, performance.now() - scheduledAt)
        this.animate(timestamp)
      }
      this.animationId = requestAnimationFrame((timestamp) => runFrame(timestamp, 'raf'))
      if (this.shouldScheduleMobileFrameWatchdog()) {
        this.frameTimeoutId = setTimeout(() => runFrame(performance.now(), 'watchdog'), MOBILE_FRAME_WATCHDOG_MS)
      }
      return
    }

    this.frameTimeoutId = setTimeout(() => {
      this.frameTimeoutId = null
      this.lastSchedulerSource = 'timeout'
      this.lastSchedulerDelayMs = 0
      this.animate(performance.now())
    }, 0)
  }

  hasActiveScrollActivity() {
    const velocityThreshold = 0.02
    const velocityX = Math.abs(gameState.dragVelocity.x)
    const velocityY = Math.abs(gameState.dragVelocity.y)
    const keyScrollActive = gameState.keyScroll.up || gameState.keyScroll.down || gameState.keyScroll.left || gameState.keyScroll.right
    const velocityActive = velocityX > velocityThreshold || velocityY > velocityThreshold || gameState.keyboardCameraX === true || gameState.keyboardCameraY === true

    return gameState.isRightDragging || keyScrollActive || velocityActive
  }

  isMobileRenderProfile() {
    const body = typeof document !== 'undefined' ? document.body : null
    return Boolean(
      body?.classList.contains('is-touch') ||
      body?.classList.contains('mobile-landscape') ||
      body?.classList.contains('mobile-portrait') ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
    )
  }

  hasVisibleCombatEffects() {
    return (gameState.explosions?.length || 0) > 0 || (this.bullets?.length || 0) > 0
  }

  shouldScheduleMobileFrameWatchdog() {
    return this.isMobileRenderProfile() && !this.hasActiveScrollActivity() && !this.hasVisibleCombatEffects()
  }

  getMinimapRenderIntervalMs() {
    return this.isMobileRenderProfile() ? 250 : 0
  }

  shouldRenderMinimap(now, force = false) {
    const interval = this.getMinimapRenderIntervalMs()
    if (force || interval <= 0 || now - this.lastMinimapRenderTime >= interval) {
      this.lastMinimapRenderTime = now
      return true
    }
    return false
  }

  renderMinimapIfDue(now, minimapCtx, minimapCanvas, gameCanvas, force = false) {
    if (!this.shouldRenderMinimap(now, force)) {
      return 0
    }

    const minimapStart = performance.now()
    renderMinimap(
      minimapCtx,
      minimapCanvas,
      this.mapGrid,
      gameState.scrollOffset,
      gameCanvas,
      this.units,
      gameState.buildings,
      gameState
    )
    return Math.max(0, performance.now() - minimapStart)
  }

  // One synchronous render used only by the update handoff, without starting
  // another animation loop or advancing simulation/camera state.
  renderUpdateSnapshot() {
    const manager = this.canvasManager
    renderGame(manager.getGameContext(), manager.getGameCanvas(), this.mapGrid,
      this.factories, this.units, this.bullets, gameState.buildings,
      gameState.scrollOffset, gameState.selectionActive, gameState.selectionStart,
      gameState.selectionEnd, gameState, manager.getGameGlContext(),
      manager.getGameGlCanvas(), manager.getGameGpuCanvas?.())
  }

  handlePausedFrame(now, gameCtx, gameCanvas, pauseStateChanged) {
    const frameStart = performance.now()
    this.lastFrameTime = null

    updateGame(0, this.mapGrid, this.factories, this.units, this.bullets, gameState)
    syncDedicatedOrbitalButtons(this.productionController, gameState)

    const gameGl = this.canvasManager.getGameGlContext()
    const gameGlCanvas = this.canvasManager.getGameGlCanvas()
    const gameGpuCanvas = this.canvasManager.getGameGpuCanvas?.()

    const minimapCtx = this.canvasManager.getMinimapContext()
    const minimapCanvas = this.canvasManager.getMinimapCanvas()

    const prevOffsetX = gameState.scrollOffset.x
    const prevOffsetY = gameState.scrollOffset.y

    if (!gameState.isRightDragging) {
      const cameraDelta = this.lastFrameTimestampForMonitor ? now - this.lastFrameTimestampForMonitor : 1000 / 60
      updateMapScrolling(gameState, this.mapGrid, cameraDelta)

      const velocitySnapThreshold = 0.02
      if (!gameState.keyboardCameraX && Math.abs(gameState.dragVelocity.x) < velocitySnapThreshold) {
        gameState.dragVelocity.x = 0
      }
      if (!gameState.keyboardCameraY && Math.abs(gameState.dragVelocity.y) < velocitySnapThreshold) {
        gameState.dragVelocity.y = 0
      }
    }

    const offsetChanged = prevOffsetX !== gameState.scrollOffset.x || prevOffsetY !== gameState.scrollOffset.y
    const shouldRenderFrame = this.forceRender || pauseStateChanged || offsetChanged || gameState.isRightDragging
    const updateEnd = performance.now()
    let minimapMs = 0

    if (shouldRenderFrame && !this.battlefieldCovered) {
      renderGame(
        gameCtx,
        gameCanvas,
        this.mapGrid,
        this.factories,
        this.units,
        this.bullets,
        gameState.buildings,
        gameState.scrollOffset,
        gameState.selectionActive,
        gameState.selectionStart,
        gameState.selectionEnd,
        gameState,
        gameGl,
        gameGlCanvas,
        gameGpuCanvas
      )

      finishBootFrame()
      framePhases.begin(FRAME_PHASE.minimap)
      minimapMs = this.renderMinimapIfDue(now, minimapCtx, minimapCanvas, gameCanvas, this.forceRender || pauseStateChanged)
      framePhases.end(FRAME_PHASE.minimap)
    }

    const renderEnd = performance.now()
    if (!this.battlefieldCovered) this.fpsDisplay.render(gameCtx, gameCanvas)
    const frameEnd = performance.now()
    const totalPausedFrameMs = frameEnd - frameStart
    globalThis.__cfbFrameHeadroomMs = Math.max(0, (1000 / 75) - totalPausedFrameMs)
    const updateMs = Math.max(0, updateEnd - frameStart)
    const renderMs = Math.max(0, renderEnd - updateEnd)
    this.fpsDisplay.reportFrameBreakdown({
      updateMs,
      renderMs,
      idleMs: 0
    })
    const frameInterval = now - (this.lastFrameTimestampForMonitor || now)
    performanceMonitor.recordFrame({
      frameInterval,
      updateMs,
      renderMs,
      minimapMs,
      frameWorkMs: totalPausedFrameMs,
      unattributedWaitMs: Math.max(0, frameInterval - totalPausedFrameMs),
      schedulerSource: this.lastSchedulerSource,
      schedulerDelayMs: this.lastSchedulerDelayMs
    })
    this.lastFrameTimestampForMonitor = now
    framePhases.finishFrame(frameInterval)

    this.forceRender = false

    // Always schedule next frame when paused to handle external unpause events
    this.scheduleNextFrame()
  }

  animate = logPerformance((timestamp) => {
    // Stop if the loop has been stopped
    if (!this.running) {
      return
    }

    this.animationId = null
    this.frameTimeoutId = null

    const budget = this.renderBudget
    const callbackStart = budget ? performance.now() : 0
    if (budget) budget.active = false

    // B-008 safe point: downloaded compatible modules take
    // effect between frames, before this frame can advance simulation state.
    applyLiveSwapAtSafePoint(gameState)

    // Get current time and canvas contexts (used throughout the function)
    const now = timestamp || performance.now()
    const gameCtx = this.canvasManager.getGameContext()
    const gameCanvas = this.canvasManager.getGameCanvas()
    const gameGl = this.canvasManager.getGameGlContext()
    const gameGlCanvas = this.canvasManager.getGameGlCanvas()
    const gameGpuCanvas = this.canvasManager.getGameGpuCanvas?.()

    // Always update FPS tracking
    this.fpsDisplay.updateFPS(now, this.allAssetsLoaded && this.bootFrameEnded === true &&
      gameState.gameStarted && !gameState.gamePaused && !gameState.gameOver && !this.battlefieldCovered)

    pollGamepads(now)
    const pauseStateChanged = gameState.gamePaused !== this.wasPaused
    // Pause or resume sounds when game pause state changes
    if (pauseStateChanged) {
      this.wasPaused = gameState.gamePaused
      synchronizeAiaSessionView(gameState)
      if (gameState.gamePaused) {
        pauseAllSounds()
      } else {
        resumeAllSounds()
        this.lastFrameTime = now
      }
    }
    syncBattlefieldAmbience(gameState)

    if (!gameState.gameStarted) {
      this.fpsDisplay.reportFrameBreakdown({ updateMs: 0, renderMs: 0, idleMs: 0 })
      if (!this.battlefieldCovered) this.fpsDisplay.render(gameCtx, gameCanvas)
      this.scheduleNextFrame()
      return
    }

    if (gameState.gamePaused) {
      this.handlePausedFrame(now, gameCtx, gameCanvas, pauseStateChanged)
      return
    }

    // Calculate delta time with a maximum to avoid spiral of doom on slow frames
    if (!this.lastFrameTime) this.lastFrameTime = now
    const frameInterval = Math.max(0, now - this.lastFrameTime)
    const delta = Math.min(frameInterval, MAX_FOREGROUND_SIMULATION_DELTA_MS)
    this.lastFrameTime = now
    const frameStart = performance.now()

    // Check if game is over
    if (gameState.gameOver) {
      gameState.gamePaused = true
    }

    // Update production progress
    const simulationTime = getSimulationTime(gameState)
    this.productionQueue.updateProgress(simulationTime)
    syncDedicatedOrbitalButtons(this.productionController, gameState)
    const musicState = evaluateMusicDirector(gameState, this.units, gameState.buildings, this.factories, this.productionQueue, TILE_SIZE, UNIT_COSTS)
    if (musicState) updateDirectedMusic(musicState)

    // Update buildings under repair
    updateBuildingsUnderRepair(gameState, simulationTime)

    // Update buildings awaiting repair (countdown for buildings under attack)
    updateBuildingsAwaitingRepair(gameState, simulationTime)

    // Update energy bar display at most once per second
    if (now - this.lastEnergyUpdate >= 1000) {
      updateEnergyBar()
      this.lastEnergyUpdate = now
    }

    // Update money bar display at most once per second
    if (now - this.lastMoneyBarUpdate >= 1000) {
      if (typeof updateMoneyBar === 'function') {
        updateMoneyBar()
      }
      this.lastMoneyBarUpdate = now
    }

    // Increment frame counter
    gameState.frameCount++

    // Check for milestones periodically (every 60 frames)
    if (gameState.frameCount % 60 === 0) {
      milestoneSystem.checkMilestones(gameState)
    }

    // Update game elements - use lockstep or variable timestep
    let tailStart = 0
    let clipped = 0
    let budgetStep = 0
    if (isLockstepEnabled()) {
      // Lockstep mode: Fixed timestep tick-based simulation
      // Accumulate time and process ticks
      gameState.lockstep.tickAccumulator += delta

      // Process up to MAX_TICKS_PER_FRAME ticks to prevent spiral of death
      let ticksProcessed = 0
      while (gameState.lockstep.tickAccumulator >= MS_PER_TICK &&
             ticksProcessed < LOCKSTEP_CONFIG.MAX_TICKS_PER_FRAME) {
        // Process one tick with the fixed timestep
        processLockstepTick((fixedDelta) => {
          advanceSimulationTime(fixedDelta, gameState)
          updateGame(fixedDelta, this.mapGrid, this.factories, this.units, this.bullets, gameState)
          runOrbitalAuthorityStep(gameState, this.factories, this.productionQueue, fixedDelta)
        })

        gameState.lockstep.tickAccumulator -= MS_PER_TICK
        ticksProcessed++
      }

      // Cap accumulator to prevent massive catch-up after lag
      if (gameState.lockstep.tickAccumulator > MS_PER_TICK * LOCKSTEP_CONFIG.MAX_TICKS_PER_FRAME) {
        gameState.lockstep.tickAccumulator = MS_PER_TICK * LOCKSTEP_CONFIG.MAX_TICKS_PER_FRAME
      }
    } else {
      const fixedStepMs = getFixedSimulationStepMs(gameState)
      const speedMultiplier = Number.isFinite(gameState.speedMultiplier) ? Math.max(gameState.speedMultiplier, 0.5) : 1
      gameState.simulationAccumulator += delta * speedMultiplier
      // PERF-a34bca27775f4d589354ab2168a28843 — never defer the first tick or increase legacy clipping.
      if (budget && budget.eligible(gameState)) {
        budget.active = true
        budgetStep = fixedStepMs
        clipped = (frameInterval - delta) * speedMultiplier
      }

      let ticksProcessed = 0
      while (gameState.simulationAccumulator >= fixedStepMs &&
             ticksProcessed < LOCKSTEP_CONFIG.MAX_TICKS_PER_FRAME) {
        const tickStart = budgetStep ? performance.now() : 0
        if (budgetStep && ticksProcessed > 0 &&
            gameState.simulationAccumulator <= fixedStepMs * LOCKSTEP_CONFIG.MAX_TICKS_PER_FRAME &&
            !budget.canFit(tickStart - callbackStart)) {
          budget.deferredFrames++
          break
        }
        advanceSimulationTime(fixedStepMs, gameState)
        updateGame(fixedStepMs, this.mapGrid, this.factories, this.units, this.bullets, gameState)
        runOrbitalAuthorityStep(gameState, this.factories, this.productionQueue, fixedStepMs)
        if (budgetStep) budget.sampleTick(performance.now() - tickStart)
        gameState.simulationAccumulator -= fixedStepMs
        ticksProcessed++
      }

      if (gameState.simulationAccumulator > fixedStepMs * LOCKSTEP_CONFIG.MAX_TICKS_PER_FRAME) {
        if (budgetStep) clipped += gameState.simulationAccumulator - fixedStepMs * LOCKSTEP_CONFIG.MAX_TICKS_PER_FRAME
        gameState.simulationAccumulator = fixedStepMs * LOCKSTEP_CONFIG.MAX_TICKS_PER_FRAME
      }
    }

    if (budgetStep) tailStart = performance.now()
    updateMapScrolling(gameState, this.mapGrid, delta)
    const updateEnd = performance.now()
    if (!this.bootFrameMarked) {
      this.bootFrameMarked = true
      bootMark('first-frame:start')
    }

    // Refresh production buttons if a building was destroyed
    if (gameState.pendingButtonUpdate) {
      if (this.productionController) {
        this.productionController.updateVehicleButtonStates()
        this.productionController.updateBuildingButtonStates()
        this.productionController.updateTabStates()
      }
      gameState.pendingButtonUpdate = false
    }

    let minimapMs = 0
    const renderBattlefield = !this.battlefieldCovered || !this.bootFrameEnded
    if (renderBattlefield) {
      renderGame(gameCtx, gameCanvas, this.mapGrid, this.factories, this.units, this.bullets, gameState.buildings,
        gameState.scrollOffset, gameState.selectionActive,
        gameState.selectionStart, gameState.selectionEnd, gameState, gameGl, gameGlCanvas, gameGpuCanvas)
      if (this.bootFrameMarked && !this.bootFrameEnded) {
        this.bootFrameEnded = true
        bootMark('first-frame:end')
        finishBootFrame()
      }

      framePhases.begin(FRAME_PHASE.minimap)
      minimapMs = this.renderMinimapIfDue(now, this.canvasManager.getMinimapContext(), this.canvasManager.getMinimapCanvas(), gameCanvas)
      framePhases.end(FRAME_PHASE.minimap)
    }
    const renderEnd = performance.now()

    if (renderBattlefield) this.fpsDisplay.render(gameCtx, gameCanvas)
    const frameEnd = performance.now()
    const updateMs = Math.max(0, updateEnd - frameStart)
    const renderMs = Math.max(0, renderEnd - updateEnd)
    const idleMs = Math.max(0, frameEnd - frameStart - updateMs - renderMs)
    globalThis.__cfbFrameHeadroomMs = Math.max(0, (1000 / 75) - (frameEnd - frameStart))
    this.fpsDisplay.reportFrameBreakdown({ updateMs, renderMs, idleMs })
    performanceMonitor.recordFrame({
      frameInterval: now - (this.lastFrameTimestampForMonitor || now),
      updateMs,
      renderMs,
      minimapMs,
      frameWorkMs: frameEnd - frameStart,
      unattributedWaitMs: Math.max(0, frameInterval - (frameEnd - frameStart)),
      schedulerSource: this.lastSchedulerSource,
      schedulerDelayMs: this.lastSchedulerDelayMs
    })
    this.lastFrameTimestampForMonitor = now
    framePhases.finishFrame(frameInterval)
    if (!this.battlefieldCovered) {
      this.canvasManager.updateAdaptivePixelRatio?.(this.fpsDisplay.fps, now, this.hasActiveScrollActivity())
      this.canvasManager.updateTerrainDensityGovernor?.(this.fpsDisplay.fps, now)
    }

    this.forceRender = false

    // Update money display at most every 333ms and only when the value changes
    const currentMoney = Math.floor(gameState.money)
    if (
      currentMoney !== this.lastMoneyDisplayed &&
      now - this.lastMoneyUpdate >= 333
    ) {
      this.refreshMobileDisplays()
      this.moneyDisplays.forEach((display) => {
        display.textContent = `$${currentMoney}`
      })
      const mobileMoneyDisplay = document.getElementById('mobileMoneyDisplay')
      const mobileMoneyBar = document.getElementById('mobileMoneyBar')
      if (mobileMoneyBar) {
        const maxMoney = 100000
        const moneyPercentage = Math.min(100, (currentMoney / maxMoney) * 100)
        const isPortraitCondensed = document?.body?.classList.contains('mobile-portrait')
          && document.body.classList.contains('sidebar-condensed')
        const horizontalStatus = document?.body?.classList.contains('pwa-standalone')
          || document?.body?.classList.contains('native-shell')

        if (isPortraitCondensed && !horizontalStatus) {
          // Vertical bar - fill from bottom to top
          mobileMoneyBar.style.height = `${moneyPercentage}%`
          mobileMoneyBar.style.width = '100%'
        } else {
          // Horizontal bar - fill from left to right
          mobileMoneyBar.style.width = `${moneyPercentage}%`
          mobileMoneyBar.style.height = '100%'
        }
      }
      // Fallback for old CSS-based approach
      if (mobileMoneyDisplay && !mobileMoneyBar) {
        const maxMoney = 100000
        const moneyPercentage = Math.min(100, (currentMoney / maxMoney) * 100)
        mobileMoneyDisplay.style.setProperty('--mobile-money-fill', `${moneyPercentage}%`)
      }
      this.lastMoneyDisplayed = currentMoney
      this.lastMoneyUpdate = now
    }

    // Update game time display at most once per second
    if (now - this.lastGameTimeUpdate >= 1000) {
      const gameTimeSeconds = Math.floor(gameState.gameTime)
      const minutes = Math.floor(gameTimeSeconds / 60)
      const seconds = gameTimeSeconds % 60
      this.gameTimeEl.textContent = `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`
      this.lastGameTimeUpdate = now
    }

    this.scheduleNextFrame()
    if (budgetStep) {
      const end = performance.now()
      budget.finish(end, end - tailStart, gameState.simulationAccumulator, budgetStep, clipped)
    }
  }, false, 'GameLoop.animate', PROFILER_SPAN_IDS.FRAME)

  // Legacy game loop for compatibility (if needed)
  legacyGameLoop(timestamp) {
    // Stop if the loop has been stopped
    if (!this.running) {
      return
    }

    // Update FPS tracking in legacy loop too
    this.fpsDisplay.updateFPS(timestamp || performance.now(), this.allAssetsLoaded && this.gameInitialized &&
      gameState.gameStarted && !gameState.gamePaused && !gameState.gameOver && !this.battlefieldCovered)

    if (!this.gameInitialized) {
      // Wait for assets to be loaded before initializing and starting the game loop
      if (!this.allAssetsLoaded) {
        // Display a loading message or spinner
        const gameCtx = this.canvasManager.getGameContext()
        const gameCanvas = this.canvasManager.getGameCanvas()
        const { width: canvasWidth, height: canvasHeight } = getCanvasLogicalSize(gameCanvas)
        gameCtx.fillStyle = '#000'
        gameCtx.fillRect(0, 0, canvasWidth, canvasHeight)
        gameCtx.font = '20px "Rajdhani", "Arial Narrow", sans-serif'
        gameCtx.fillStyle = '#fff'
        gameCtx.textAlign = 'center'
        gameCtx.fillText('Loading assets, please wait...', canvasWidth / 2, canvasHeight / 2)
        if (this.running) {
          this.animationId = requestAnimationFrame((timestamp) => this.legacyGameLoop(timestamp))
        }
        return
      }
      // Assets are loaded, perform one-time initializations
      this.gameInitialized = true
      this.lastTime = timestamp // Initialize lastTime
      // Call initial button state updates
      this.productionController.updateVehicleButtonStates()
      this.productionController.updateBuildingButtonStates()
    }

    const deltaTime = (timestamp - this.lastTime) * gameState.speedMultiplier
    this.lastTime = timestamp

    if (!gameState.gameOver) {
      if (!gameState.gamePaused) {
        updateGame(deltaTime, gameState, this.units, this.factories, this.bullets, this.mapGrid, this.productionQueue, this.moneyEl, this.gameTimeEl)
        updateBuildingsUnderRepair(gameState, performance.now())

        if (gameState.pendingButtonUpdate) {
          this.productionController.updateVehicleButtonStates()
          this.productionController.updateBuildingButtonStates()
          gameState.pendingButtonUpdate = false
        }
      }
    }

    const gameCtx = this.canvasManager.getGameContext()
    const gameCanvas = this.canvasManager.getGameCanvas()
    const gameGl = this.canvasManager.getGameGlContext()
    const gameGlCanvas = this.canvasManager.getGameGlCanvas()
    const gameGpuCanvas = this.canvasManager.getGameGpuCanvas?.()
    const minimapCtx = this.canvasManager.getMinimapContext()
    const minimapCanvas = this.canvasManager.getMinimapCanvas()

    renderGame(gameCtx, gameCanvas, this.mapGrid, this.factories, this.units, this.bullets, gameState.buildings, gameState.scrollOffset, gameState.selectionActive, gameState.selectionStart, gameState.selectionEnd, gameState, gameGl, gameGlCanvas, gameGpuCanvas)
    this.renderMinimapIfDue(timestamp || performance.now(), minimapCtx, minimapCanvas, gameCanvas)

    // Render FPS overlay on top of everything in legacy loop too
    this.fpsDisplay.render(gameCtx, gameCanvas)

    // Update money and time less frequently in legacy loop
    const legacyMoney = Math.floor(gameState.money)
    if (
      legacyMoney !== this.lastMoneyDisplayed &&
      timestamp - this.lastMoneyUpdate >= 333
    ) {
      this.refreshMobileDisplays()
      this.moneyDisplays.forEach((display) => {
        display.textContent = `$${legacyMoney}`
      })
      this.lastMoneyDisplayed = legacyMoney
      this.lastMoneyUpdate = timestamp
    }

    if (timestamp - this.lastGameTimeUpdate >= 1000) {
      this.gameTimeEl.textContent = Math.floor(gameState.gameTime)
      this.lastGameTimeUpdate = timestamp
    }

    if (this.running) {
      if (gameState.frameLimiterEnabled !== false) {
        this.animationId = requestAnimationFrame((nextTimestamp) => this.legacyGameLoop(nextTimestamp))
      } else {
        this.frameTimeoutId = setTimeout(() => {
          this.frameTimeoutId = null
          this.legacyGameLoop(performance.now())
        }, 0)
      }
    }
  }
}

// fpsDisplay.js - FPS overlay system using DOM element
import { gameState } from '../gameState.js'
import { notifyBenchmarkFrame } from '../benchmark/benchmarkTracker.js'
import { getNetworkStats, isLockstepEnabled } from '../network/gameCommandSync.js'
import { getLlmSettings } from '../ai/llmSettings.js'
import { formatVramInUse, formatVramLabel, VRAM_LIMIT_TITLE } from '../rendering/gpuMemory.js'
import { formatRendererOverlayBackend, getRendererFrameReport } from '../rendering/rendererBackendSelection.js'
import { framePhases } from '../performance/framePhases.js'
import { resolveUiLocale } from './uiText.js'
import { MicrostutterCounter } from '../performance/microstutterCounter.js'
import { LOADING_SCREEN_DIAGNOSTIC_EVENT } from '../pwa/sessionErrors.js'

// These lifecycle transitions may happen while RAF is suspended, so observing
// only the next callback's visibility would incorrectly count the hidden gap.
let activityEpoch = 0
let loadingScreenActive = typeof document !== 'undefined' && (document.body?.classList.contains('game-loading') ?? true)
let pageVisible = typeof document === 'undefined' || !document.hidden
if (typeof document !== 'undefined') {
  const syncVisibility = () => {
    pageVisible = !document.hidden
    activityEpoch++
  }
  document.addEventListener('visibilitychange', syncVisibility)
  window.addEventListener('pagehide', () => {
    pageVisible = false
    activityEpoch++
  })
  window.addEventListener('pageshow', syncVisibility)
  window.addEventListener(LOADING_SCREEN_DIAGNOSTIC_EVENT, event => {
    loadingScreenActive = event.detail?.action !== 'hidden'
    activityEpoch++
  })
}

export class FPSDisplay {
  constructor() {
    this.frameCount = 0
    this.lastTime = performance.now()
    this.fps = 0
    this.frameTimes = []
    this.maxFrameTimes = 60 // Store last 60 frame times for smooth averaging

    // Frame time tracking
    this.lastFrameTimestamp = performance.now()
    this.frameTimeSamples = []
    this.updatePhaseSamples = []
    this.renderPhaseSamples = []
    this.idlePhaseSamples = []
    this.lastFrameTimeUpdate = performance.now()
    this.avgFrameTime = 0
    this.minFrameTime = 0
    this.maxFrameTime = 0
    this.lastDomUpdate = performance.now()
    this.microstutterCounter = new MicrostutterCounter()
    this.microstutterActivityEpoch = activityEpoch

    // Network stats tracking
    this.lastNetworkUpdate = performance.now()
    this.lastBytesSent = 0
    this.lastBytesReceived = 0

    // Get the DOM element
    this.fpsElement = document.getElementById('fpsDisplay')
    if (!this.fpsElement) {
      console.error('FPS display element not found!')
    }

    this.fpsValueEl = document.getElementById('fpsValue')
    this.frameTimeEl = document.getElementById('frameTimeValue')
    this.frameTimeMinEl = document.getElementById('frameTimeMin')
    this.frameTimeMaxEl = document.getElementById('frameTimeMax')
    this.frameMicrostuttersEl = document.getElementById('frameMicrostutters')
    this.fpsLlmTokensEl = document.getElementById('fpsLlmTokens')
    this.fpsLlmSpendEl = document.getElementById('fpsLlmSpend')
    this.frameBottleneckEl = document.getElementById('frameBottleneck')
    this.frameCpuUpdateEl = document.getElementById('frameCpuUpdate')
    this.frameCpuRenderEl = document.getElementById('frameCpuRender')
    this.framePhaseSimEl = document.getElementById('framePhaseSim')
    this.framePhaseMoveEl = document.getElementById('framePhaseMove')
    this.framePhaseCombatEl = document.getElementById('framePhaseCombat')
    this.framePhasePathEl = document.getElementById('framePhasePath')
    this.framePhaseAiEl = document.getElementById('framePhaseAi')
    this.framePhaseFogEl = document.getElementById('framePhaseFog')
    this.framePhaseTerrainEl = document.getElementById('framePhaseTerrain')
    this.framePhaseEntitiesEl = document.getElementById('framePhaseEntities')
    this.framePhaseEffectsEl = document.getElementById('framePhaseEffects')
    this.framePhaseUiEl = document.getElementById('framePhaseUi')
    this.framePhaseMinimapEl = document.getElementById('framePhaseMinimap')
    this.frameRendererEl = document.getElementById('frameRenderer')
    this.frameGpuAdapterEl = document.getElementById('frameGpuAdapter')
    this.frameResolutionEl = document.getElementById('frameResolution')
    this.frameDrawCallsEl = document.getElementById('frameDrawCalls')
    this.frameVramEl = document.getElementById('frameVram')
    this.frameVramInUseEl = document.getElementById('frameVramInUse')
    this.frameGpuEstimateEl = document.getElementById('frameGpuEstimate')
    this.frameUnattributedWaitEl = document.getElementById('frameUnattributedWait')
    this.frameJsHeapEl = document.getElementById('frameJsHeap')

    // Network stats elements
    this.networkStatsContainer = document.getElementById('networkStatsContainer')
    this.networkSendRateEl = document.getElementById('networkSendRate')
    this.networkRecvRateEl = document.getElementById('networkRecvRate')
    this.networkTotalSentEl = document.getElementById('networkTotalSent')
    this.networkTotalRecvEl = document.getElementById('networkTotalRecv')

    // Lockstep stats elements
    this.lockstepStatsContainer = document.getElementById('lockstepStatsContainer')
    this.lockstepStatusEl = document.getElementById('lockstepStatus')
    this.lockstepTickEl = document.getElementById('lockstepTick')
    this.lockstepDesyncEl = document.getElementById('lockstepDesync')
  }

  resetMicrostutters() {
    this.microstutterCounter.reset()
  }

  breakMicrostutterContinuity() {
    this.microstutterCounter.interrupt()
  }

  updateFPS(currentTime, activeGameplay = false) {
    if (this.microstutterActivityEpoch !== activityEpoch) {
      this.breakMicrostutterContinuity()
      this.microstutterActivityEpoch = activityEpoch
    }
    this.microstutterCounter.record(currentTime, activeGameplay && !loadingScreenActive && pageVisible)
    this.frameCount++

    // Add current frame time to array
    this.frameTimes.push(currentTime)

    // Track frame time for display
    const frameTime = currentTime - this.lastFrameTimestamp
    this.lastFrameTimestamp = currentTime
    this.frameTimeSamples.push(frameTime)

    notifyBenchmarkFrame({ timestamp: currentTime, frameTime })

    // Keep only the last 60 frame times
    if (this.frameTimes.length > this.maxFrameTimes) {
      this.frameTimes.shift()
    }

    // Calculate FPS every 10 frames for better performance
    if (this.frameCount % 10 === 0 && this.frameTimes.length >= 2) {
      const timeDiff = this.frameTimes[this.frameTimes.length - 1] - this.frameTimes[0]
      const frameCount = this.frameTimes.length - 1

      if (timeDiff > 0) {
        this.fps = Math.round((frameCount * 1000) / timeDiff)
      }

      // Update gameState for consistency
      gameState.fpsCounter.fps = this.fps
      gameState.fpsCounter.frameCount = this.frameCount
      gameState.fpsCounter.lastTime = currentTime
      gameState.fpsCounter.frameTimes = [...this.frameTimes]

      // Throttle DOM updates to once per second
      if (currentTime - this.lastDomUpdate >= 1000) {
        this.updateDisplay(currentTime)
      }
    }

    // Update frame time display every second
    if (currentTime - this.lastFrameTimeUpdate >= 1000) {
      const len = this.frameTimeSamples.length
      if (len > 0) {
        const sum = this.frameTimeSamples.reduce((a, b) => a + b, 0)
        this.avgFrameTime = sum / len
        this.minFrameTime = Math.min(...this.frameTimeSamples)
        this.maxFrameTime = Math.max(...this.frameTimeSamples)

        // Update gameState for consistency
        gameState.fpsCounter.avgFrameTime = this.avgFrameTime
        gameState.fpsCounter.minFrameTime = this.minFrameTime
        gameState.fpsCounter.maxFrameTime = this.maxFrameTime
      }

      this.frameTimeSamples = []
      this.updatePhaseSamples = []
      this.renderPhaseSamples = []
      this.idlePhaseSamples = []
      this.lastFrameTimeUpdate = currentTime
      if (currentTime - this.lastDomUpdate >= 1000) {
        this.updateDisplay(currentTime)
      }
    }
  }

  reportFrameBreakdown(breakdown = {}) {
    const updateMs = Number.isFinite(breakdown.updateMs) ? Math.max(0, breakdown.updateMs) : 0
    const renderMs = Number.isFinite(breakdown.renderMs) ? Math.max(0, breakdown.renderMs) : 0
    const idleMs = Number.isFinite(breakdown.idleMs) ? Math.max(0, breakdown.idleMs) : 0
    this.updatePhaseSamples.push(updateMs)
    this.renderPhaseSamples.push(renderMs)
    this.idlePhaseSamples.push(idleMs)
  }

  formatPhase(phase) {
    if (!phase?.samples) return '--'
    return `${phase.averageMs.toFixed(1)}/${phase.p95Ms.toFixed(1)}`
  }

  updateFramePhaseRows() {
    const snapshot = framePhases.snapshot()
    const phases = snapshot.phases || {}
    const row = (element, label, phase) => {
      if (element) element.textContent = `${label}: ${this.formatPhase(phase)} ms`
    }
    row(this.framePhaseSimEl, 'Sim', phases.sim)
    row(this.framePhaseMoveEl, 'Move', phases.movement)
    row(this.framePhaseCombatEl, 'Combat', phases.combat)
    row(this.framePhasePathEl, 'Path', phases.pathfinding)
    row(this.framePhaseAiEl, 'AI', phases.ai)
    row(this.framePhaseFogEl, 'Fog', phases.fog)
    row(this.framePhaseTerrainEl, 'Terrain', phases.terrain)
    row(this.framePhaseEntitiesEl, 'Units', phases.entities)
    row(this.framePhaseEffectsEl, 'Effects', phases.effects)
    row(this.framePhaseUiEl, 'UI', phases.ui)
    row(this.framePhaseMinimapEl, 'Minimap', phases.minimap)
  }

  setRowVisible(element, visible) {
    if (!element) return
    element.hidden = !visible
  }

  updateRendererRows(overlay = null) {
    const frame = getRendererFrameReport()
    const backend = frame.phase
      ? frame.drawing
      : overlay?.backend
    const backendLabel = backend === 'webgpu' ? 'WebGPU' : backend === 'webgl' ? 'WebGL' : 'CPU'
    if (this.frameRendererEl) {
      this.frameRendererEl.textContent = frame.phase
        ? formatRendererOverlayBackend(frame, resolveUiLocale())
        : (overlay?.fallbackReason
          ? `Renderer: ${backendLabel} (${overlay.fallbackReason})`
          : `Renderer: ${backendLabel}`)
    }
    if (this.frameGpuAdapterEl) {
      const label = [overlay?.vendor, overlay?.architecture].filter(Boolean).join(' / ')
      this.setRowVisible(this.frameGpuAdapterEl, Boolean(label))
      if (label) this.frameGpuAdapterEl.textContent = `GPU: ${label}`
    }
    if (this.frameResolutionEl) {
      const width = overlay?.canvasWidth || 0
      const height = overlay?.canvasHeight || 0
      const ratio = Number.isFinite(overlay?.devicePixelRatio) ? overlay.devicePixelRatio : 1
      this.frameResolutionEl.textContent = width && height
        ? `Canvas: ${width}×${height} @ ${ratio.toFixed(1)}x`
        : 'Canvas: n/a'
    }
    if (this.frameDrawCallsEl) {
      const draws = Number.isFinite(overlay?.drawCalls) ? overlay.drawCalls : 0
      this.frameDrawCallsEl.textContent = `Draws: ${draws}`
    }
    if (this.frameVramEl) {
      this.frameVramEl.textContent = formatVramLabel(overlay?.maxBufferSize)
      this.frameVramEl.title = VRAM_LIMIT_TITLE
    }
    if (this.frameVramInUseEl) {
      this.frameVramInUseEl.textContent = formatVramInUse(
        overlay?.backend === 'webgpu' ? overlay.bytesInUse : null,
        overlay?.backend === 'webgpu' ? overlay.maxBufferSize : null
      )
    }
    if (this.frameGpuEstimateEl) {
      const milliseconds = overlay?.gpuMilliseconds
      const showGpuTime = Number.isFinite(milliseconds)
      this.setRowVisible(this.frameGpuEstimateEl, showGpuTime)
      if (showGpuTime) this.frameGpuEstimateEl.textContent = `GPU: ${milliseconds.toFixed(2)} ms`
    }
  }

  getAverage(samples) {
    if (!Array.isArray(samples) || !samples.length) return 0
    const sum = samples.reduce((acc, value) => acc + value, 0)
    return sum / samples.length
  }

  getBottleneckLabel(updateAvg, renderAvg, idleAvg) {
    const dominant = Math.max(updateAvg, renderAvg, idleAvg)
    if (dominant <= 0.01) return 'Unknown'
    if (dominant === updateAvg) return 'CPU (simulation/update)'
    if (dominant === renderAvg) return 'CPU render / draw submission'
    return 'Scheduler / unattributed wait'
  }

  updateDisplay(currentTime = performance.now()) {
    if (currentTime - this.lastDomUpdate < 1000) {
      return
    }
    this.lastDomUpdate = currentTime
    if (!this.fpsElement) return

    if (gameState.fpsVisible) {
      if (this.fpsValueEl) {
        const modeLabel = gameState.frameLimiterEnabled !== false ? 'capped' : 'uncapped'
        this.fpsValueEl.textContent = `FPS: ${this.fps} (${modeLabel})`
      } else {
        const modeLabel = gameState.frameLimiterEnabled !== false ? 'capped' : 'uncapped'
        this.fpsElement.textContent = `FPS: ${this.fps} (${modeLabel})`
      }

      if (this.frameTimeEl) {
        this.frameTimeEl.textContent = `Frame: ${this.avgFrameTime.toFixed(1)} ms`
      }
      if (this.frameTimeMinEl) {
        this.frameTimeMinEl.textContent = `Min: ${this.minFrameTime.toFixed(1)} ms`
      }
      if (this.frameTimeMaxEl) {
        this.frameTimeMaxEl.textContent = `Max: ${this.maxFrameTime.toFixed(1)} ms`
      }
      if (this.frameMicrostuttersEl) {
        this.frameMicrostuttersEl.textContent = `Microstutters (10s): ${this.microstutterCounter.count(currentTime)}`
      }

      const updateAvg = this.getAverage(this.updatePhaseSamples)
      const renderAvg = this.getAverage(this.renderPhaseSamples)
      const idleAvg = this.getAverage(this.idlePhaseSamples)
      if (this.frameBottleneckEl) {
        this.frameBottleneckEl.textContent = `Bottleneck: ${this.getBottleneckLabel(updateAvg, renderAvg, idleAvg)}`
      }
      if (this.frameCpuUpdateEl) {
        this.frameCpuUpdateEl.textContent = `CPU Update: ${updateAvg.toFixed(1)} ms`
      }
      if (this.frameCpuRenderEl) {
        this.frameCpuRenderEl.textContent = `CPU Render: ${renderAvg.toFixed(1)} ms`
      }
      this.updateFramePhaseRows()
      this.updateRendererRows(gameState.renderStats?.gpuOverlay)
      if (this.frameUnattributedWaitEl) {
        this.frameUnattributedWaitEl.textContent = `Unattributed wait: ${idleAvg.toFixed(1)} ms`
      }
      if (this.frameJsHeapEl) {
        const heapBytes = typeof performance !== 'undefined' && performance.memory
          ? performance.memory.usedJSHeapSize
          : null
        this.frameJsHeapEl.textContent = Number.isFinite(heapBytes)
          ? `JS Heap: ${(heapBytes / (1024 * 1024)).toFixed(1)} MB`
          : 'JS Heap: unavailable (browser API)'
      }

      const llmSettings = getLlmSettings()
      const llmEnabled = Boolean(llmSettings?.strategic?.enabled || llmSettings?.commentary?.enabled)
      if (this.fpsLlmTokensEl) {
        this.fpsLlmTokensEl.style.display = llmEnabled ? 'block' : 'none'
      }
      if (this.fpsLlmSpendEl) {
        this.fpsLlmSpendEl.style.display = llmEnabled ? 'block' : 'none'
      }
      if (llmEnabled) {
        const llmUsage = gameState.llmUsage || { totalTokens: 0, totalCostUsd: 0 }
        if (this.fpsLlmTokensEl) {
          this.fpsLlmTokensEl.textContent = `Tokens: ${Math.round(llmUsage.totalTokens || 0)}`
        }
        if (this.fpsLlmSpendEl) {
          this.fpsLlmSpendEl.textContent = `Spend: $${(llmUsage.totalCostUsd || 0).toFixed(4)}`
        }
      }

      // Update network stats if multiplayer is active
      this.updateNetworkStats(currentTime)

      // Update lockstep stats if lockstep is enabled
      this.updateLockstepStats()

      this.fpsElement.classList.add('visible')

      // Remove old color classes
      this.fpsElement.classList.remove('fps-good', 'fps-ok', 'fps-poor', 'fps-bad')

      // Add appropriate color class based on FPS
      const colorClass = this.getFPSColorClass(this.fps)
      this.fpsElement.classList.add(colorClass)
    } else {
      this.fpsElement.classList.remove('visible')
    }
  }

  updateNetworkStats(_currentTime) {
    // Get current network stats
    const stats = getNetworkStats()

    // Only show network stats if there's any network activity
    const hasNetworkActivity = stats.bytesSent > 0 || stats.bytesReceived > 0

    if (!hasNetworkActivity || !this.networkStatsContainer) {
      if (this.networkStatsContainer) {
        this.networkStatsContainer.style.display = 'none'
      }
      return
    }

    this.networkStatsContainer.style.display = 'block'

    // Format rates (already calculated by gameCommandSync)
    if (this.networkSendRateEl) {
      this.networkSendRateEl.textContent = `↑ ${this.formatBytes(stats.sendRate)}/s`
    }
    if (this.networkRecvRateEl) {
      this.networkRecvRateEl.textContent = `↓ ${this.formatBytes(stats.receiveRate)}/s`
    }
    if (this.networkTotalSentEl) {
      this.networkTotalSentEl.textContent = `Sent: ${this.formatBytes(stats.bytesSent)}`
    }
    if (this.networkTotalRecvEl) {
      this.networkTotalRecvEl.textContent = `Recv: ${this.formatBytes(stats.bytesReceived)}`
    }
  }

  formatBytes(bytes) {
    if (bytes < 1024) {
      return `${Math.round(bytes)} B`
    } else if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`
    } else {
      return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
    }
  }

  updateLockstepStats() {
    const lockstepEnabled = isLockstepEnabled()

    if (!lockstepEnabled || !this.lockstepStatsContainer) {
      if (this.lockstepStatsContainer) {
        this.lockstepStatsContainer.style.display = 'none'
      }
      return
    }

    this.lockstepStatsContainer.style.display = 'block'

    // Get lockstep state from gameState
    const lockstep = gameState.lockstep || {}

    // Update status
    if (this.lockstepStatusEl) {
      const role = gameState.multiplayerSession?.localRole === 'host' ? 'Host' : 'Client'
      this.lockstepStatusEl.textContent = `⚙ Lockstep: ${role}`
      this.lockstepStatusEl.style.color = lockstep.desyncDetected ? '#ff6b6b' : '#4ade80'
    }

    // Update tick counter
    if (this.lockstepTickEl) {
      this.lockstepTickEl.textContent = `Tick: ${lockstep.currentTick || 0}`
    }

    // Show/hide desync warning
    if (this.lockstepDesyncEl) {
      if (lockstep.desyncDetected) {
        this.lockstepDesyncEl.style.display = 'block'
        this.lockstepDesyncEl.textContent = `⚠ Desync at tick ${lockstep.desyncTick || '?'}!`
      } else {
        this.lockstepDesyncEl.style.display = 'none'
      }
    }
  }

  getFPSColorClass(fps) {
    // Return CSS class based on FPS performance
    if (fps >= 75) {
      return 'fps-good' // Green when the 75 FPS gate is met
    } else if (fps >= 60) {
      return 'fps-ok'
    } else if (fps >= 30) {
      return 'fps-poor'
    } else {
      return 'fps-bad' // Red for very poor performance
    }
  }

  // Legacy render method for compatibility (now just updates display)
  render(_ctx, _canvas) {
    this.updateDisplay()
  }

  toggleVisibility() {
    gameState.fpsVisible = !gameState.fpsVisible
    this.updateDisplay()
  }

  isVisible() {
    return gameState.fpsVisible
  }
}

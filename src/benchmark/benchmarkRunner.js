import { suspendTutorialForBenchmark } from './tutorialGuard.js'
import { setupBenchmarkScenario, teardownBenchmarkScenario } from './benchmarkScenario.js'
import { setupHeavyBattleScenario, stepHeavyBattleCamera, clampHeavyBattleUnitCount } from './heavyBattleScenario.js'
import { uiText } from '../ui/uiText.js'
import { framePhases } from '../performance/framePhases.js'
import { startBenchmarkSession, isBenchmarkRunning } from './benchmarkTracker.js'
import {
  hideBenchmarkCountdown,
  initializeBenchmarkModal,
  openBenchmarkModal,
  setBenchmarkRunningState,
  showBenchmarkCountdownMessage,
  showBenchmarkResults,
  showHeavyBattleResults,
  showBenchmarkStatus,
  startBenchmarkCountdown
} from '../ui/benchmarkModal.js'
import { gameState } from '../gameState.js'
import { loadGraphicsTunerReport, storeGraphicsTunerReport } from './graphicsTunerReportStore.js'

const BENCHMARK_DURATION_MS = 60_000
const AUTO_IOS_BENCHMARK_PARAM = 'e2eIosBenchmark'
const AUTO_IOS_BENCHMARK_REPORT_URL_PARAM = 'benchmarkReportUrl'
const AUTO_IOS_BENCHMARK_DURATION_PARAM = 'benchmarkDurationMs'
const AUTO_IOS_BENCHMARK_HEARTBEAT_PARAM = 'benchmarkHeartbeatMs'
const AUTO_IOS_BENCHMARK_SCROLL_PARAM = 'benchmarkScroll'
const AUTO_IOS_BENCHMARK_SCROLL_PIXELS_PARAM = 'benchmarkScrollPixelsPerFrame'

let buttonInitialized = false
let autoBenchmarkStarted = false
let heavyBattleStarted = false
let heavyBattleRunning = false
let graphicsTunerRunning = false
let lastBenchmarkKind = 'standard'

const SETTINGS_HEAVY_BATTLE = Object.freeze({
  seed: '11',
  unitCount: 320,
  warmupMs: 3000,
  durationMs: 8000
})

const HEAVY_BATTLE_PARAM = 'heavyBattle'
const HEAVY_BATTLE_UNITS_PARAM = 'battleUnits'
const HEAVY_BATTLE_WARMUP_PARAM = 'heavyBattleWarmupMs'

function waitForAnimationFrames(count = 1) {
  return new Promise(resolve => {
    const step = (remaining) => {
      if (remaining <= 0) {
        resolve()
        return
      }
      requestAnimationFrame(() => step(remaining - 1))
    }
    step(count)
  })
}

function getBenchmarkDuration(durationMs = BENCHMARK_DURATION_MS) {
  const numericDuration = Number(durationMs)
  return Number.isFinite(numericDuration) && numericDuration > 0
    ? numericDuration
    : BENCHMARK_DURATION_MS
}

async function reportAutoBenchmarkResult(reportUrl, payload) {
  if (!reportUrl) {
    return
  }

  try {
    await fetch(reportUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload),
      keepalive: true
    })
  } catch (err) {
    console.error('Failed to report iOS benchmark result:', err)
  }
}

function getAutoBenchmarkCanvasSample() {
  const canvas = document.getElementById('gameCanvas')
  const ctx = canvas?.getContext?.('2d')
  const map = window.gameInstance?.mapGrid || gameState?.mapGrid
  if (!canvas || !ctx || !Array.isArray(map) || !map.length) {
    return { sampled: false, reason: 'missing-runtime' }
  }

  const tileSize = 32
  const pixelRatio = canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : (window.devicePixelRatio || 1)
  const startX = Math.max(0, Math.floor((gameState.scrollOffset?.x || 0) / tileSize))
  const startY = Math.max(0, Math.floor((gameState.scrollOffset?.y || 0) / tileSize))
  const endX = Math.min(map[0]?.length || 0, startX + Math.ceil((canvas.clientWidth || 800) / tileSize))
  const endY = Math.min(map.length, startY + Math.ceil((canvas.clientHeight || 600) / tileSize))
  const stepX = Math.max(1, Math.ceil((endX - startX) / 8))
  const stepY = Math.max(1, Math.ceil((endY - startY) / 8))
  let sampledCount = 0
  let blackCount = 0
  let whiteTerrainCount = 0
  let streetSampleCount = 0
  let whiteStreetCount = 0

  for (let y = startY; y < endY; y += stepY) {
    for (let x = startX; x < endX; x += stepX) {
      const tile = map[y]?.[x]
      if (!tile) continue
      const screenX = Math.round((x * tileSize - (gameState.scrollOffset?.x || 0) + tileSize / 2) * pixelRatio)
      const screenY = Math.round((y * tileSize - (gameState.scrollOffset?.y || 0) + tileSize / 2) * pixelRatio)
      if (screenX < 0 || screenY < 0 || screenX >= canvas.width || screenY >= canvas.height) continue

      const [r, g, b, a] = ctx.getImageData(screenX, screenY, 1, 1).data
      if (a <= 16) continue
      sampledCount += 1
      const isBlack = r + g + b < 24
      const isWhite = r > 235 && g > 235 && b > 235
      if (isBlack) blackCount += 1
      if (isWhite) whiteTerrainCount += 1
      if (tile.type === 'street') {
        streetSampleCount += 1
        if (isWhite) whiteStreetCount += 1
      }
    }
  }

  return {
    sampled: sampledCount > 0,
    sampledCount,
    blackCount,
    whiteTerrainCount,
    streetSampleCount,
    whiteStreetCount,
    blackRatio: sampledCount ? blackCount / sampledCount : 0,
    whiteTerrainRatio: sampledCount ? whiteTerrainCount / sampledCount : 0,
    whiteStreetRatio: streetSampleCount ? whiteStreetCount / streetSampleCount : 0,
    scrollOffset: {
      x: gameState.scrollOffset?.x || 0,
      y: gameState.scrollOffset?.y || 0
    },
    canvas: {
      width: canvas.width,
      height: canvas.height,
      clientWidth: canvas.clientWidth,
      clientHeight: canvas.clientHeight,
      pixelRatio
    }
  }
}

function getAutoBenchmarkDiagnostics(startedAt, runId = null) {
  return {
    runId,
    elapsedMs: performance.now() - startedAt,
    visualSample: getAutoBenchmarkCanvasSample(),
    renderStats: gameState.renderStats || null,
    canvasPixelRatio: gameState.canvasPixelRatio || null,
    overlayCanvasPixelRatio: gameState.overlayCanvasPixelRatio || null,
    rawCanvasPixelRatio: gameState.rawCanvasPixelRatio || null,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1
    },
    map: {
      width: gameState.mapTilesX || gameState.mapGrid?.[0]?.length || 0,
      height: gameState.mapTilesY || gameState.mapGrid?.length || 0
    }
  }
}

function startAutoBenchmarkHeartbeats(config, startedAt, runId) {
  if (!config.reportUrl || !Number.isFinite(config.heartbeatMs) || config.heartbeatMs <= 0) {
    return () => {}
  }

  const sendHeartbeat = () => {
    void reportAutoBenchmarkResult(config.reportUrl, {
      event: 'heartbeat',
      ok: true,
      ...getAutoBenchmarkDiagnostics(startedAt, runId)
    })
  }
  sendHeartbeat()
  const intervalId = window.setInterval(sendHeartbeat, config.heartbeatMs)
  return () => window.clearInterval(intervalId)
}

function startAutoBenchmarkScroll(pixelsPerFrame = 48) {
  const canvas = document.getElementById('gameCanvas')
  const map = window.gameInstance?.mapGrid || gameState?.mapGrid
  if (!canvas || !Array.isArray(map) || !map.length) {
    return () => {}
  }

  const tileSize = 32
  const mapWidthPx = (map[0]?.length || 0) * tileSize
  const mapHeightPx = map.length * tileSize
  const maxScrollX = Math.max(0, mapWidthPx - (canvas.clientWidth || 800))
  const maxScrollY = Math.max(0, mapHeightPx - (canvas.clientHeight || 600))
  const bandStep = Math.max(1, Math.floor((canvas.clientHeight || 600) * 0.75))
  const route = [{ x: 0, y: 0 }]
  let y = 0
  let rightward = true
  while (y < maxScrollY) {
    route.push({ x: rightward ? maxScrollX : 0, y })
    y = Math.min(maxScrollY, y + bandStep)
    route.push({ x: rightward ? maxScrollX : 0, y })
    rightward = !rightward
  }
  route.push({ x: rightward ? maxScrollX : 0, y: maxScrollY })

  let routeIndex = 1
  let cancelled = false
  const speed = Math.max(1, Number(pixelsPerFrame) || 48)
  gameState.scrollOffset.x = route[0].x
  gameState.scrollOffset.y = route[0].y

  function step() {
    if (cancelled) return
    const target = route[routeIndex]
    if (!target) {
      routeIndex = 1
      requestAnimationFrame(step)
      return
    }

    const dx = target.x - gameState.scrollOffset.x
    const dy = target.y - gameState.scrollOffset.y
    const distance = Math.hypot(dx, dy)
    if (distance <= speed) {
      gameState.scrollOffset.x = target.x
      gameState.scrollOffset.y = target.y
      routeIndex += 1
    } else {
      const ratio = speed / distance
      gameState.scrollOffset.x += dx * ratio
      gameState.scrollOffset.y += dy * ratio
    }
    window.gameInstance?.gameLoop?.requestRender?.()
    requestAnimationFrame(step)
  }

  requestAnimationFrame(step)
  return () => {
    cancelled = true
  }
}

function readAutoBenchmarkConfig() {
  const params = new URLSearchParams(window.location.search)
  if (params.get(AUTO_IOS_BENCHMARK_PARAM) !== '1') {
    return null
  }

  return {
    reportUrl: params.get(AUTO_IOS_BENCHMARK_REPORT_URL_PARAM),
    durationMs: getBenchmarkDuration(params.get(AUTO_IOS_BENCHMARK_DURATION_PARAM)),
    heartbeatMs: Number.parseInt(params.get(AUTO_IOS_BENCHMARK_HEARTBEAT_PARAM) || '0', 10),
    autoScroll: params.get(AUTO_IOS_BENCHMARK_SCROLL_PARAM) === '1',
    scrollPixelsPerFrame: Number.parseFloat(params.get(AUTO_IOS_BENCHMARK_SCROLL_PIXELS_PARAM) || '48')
  }
}

async function maybeRunAutoIosBenchmark() {
  if (autoBenchmarkStarted) {
    return
  }

  const config = readAutoBenchmarkConfig()
  if (!config) {
    return
  }

  autoBenchmarkStarted = true
  const startedAt = performance.now()
  const runId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.floor(Math.random() * 1e9)}`
  const stopHeartbeats = startAutoBenchmarkHeartbeats(config, startedAt, runId)
  let stopScroll = null

  try {
    const result = await runBenchmarkInternal(config.durationMs, {
      onScenarioReady: () => {
        if (config.autoScroll) {
          stopScroll = startAutoBenchmarkScroll(config.scrollPixelsPerFrame)
        }
      }
    })
    window.__iosBenchmarkResult = result
    await reportAutoBenchmarkResult(config.reportUrl, {
      event: 'result',
      ok: Boolean(result),
      result,
      elapsedMs: performance.now() - startedAt,
      ...getAutoBenchmarkDiagnostics(startedAt, runId),
      userAgent: navigator.userAgent,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio || 1
      }
    })
  } catch (err) {
    window.__iosBenchmarkError = err?.message || String(err)
    await reportAutoBenchmarkResult(config.reportUrl, {
      event: 'result',
      ok: false,
      error: window.__iosBenchmarkError,
      elapsedMs: performance.now() - startedAt,
      ...getAutoBenchmarkDiagnostics(startedAt, runId)
    })
  } finally {
    stopScroll?.()
    stopHeartbeats()
  }
}

async function runBenchmarkInternal(durationMs = BENCHMARK_DURATION_MS, options = {}) {
  if (isBenchmarkRunning() || graphicsTunerRunning || heavyBattleRunning) {
    return null
  }

  const benchmarkDurationMs = getBenchmarkDuration(durationMs)

  const button = document.getElementById('settingsBenchmarkSelect')
  if (button) {
    button.disabled = true
  }

  let scenarioInitialized = false
  let stopCountdown = null

  const fireBenchmark = options.fireBenchmark === true
  lastBenchmarkKind = fireBenchmark ? 'fire' : 'standard'
  let stopScroll

  const releaseTutorial = suspendTutorialForBenchmark()
  try {
    setBenchmarkRunningState(true)
    const scenarioName = fireBenchmark ? uiText('settings.benchmark.fire') : 'Benchmark'
    showBenchmarkStatus(`Preparing ${scenarioName.toLowerCase()} scenario…`)
    showBenchmarkCountdownMessage(`${scenarioName}: preparing scenario…`)

    if (fireBenchmark) {
      const { seedBenchmarkFires } = await import('./fireBenchmarkScenario.js')
      setupBenchmarkScenario({ seedFires: seedBenchmarkFires })
    } else setupBenchmarkScenario()
    scenarioInitialized = true
    await waitForAnimationFrames(2)
    if (fireBenchmark) stopScroll = startAutoBenchmarkScroll()
    options.onScenarioReady?.()

    showBenchmarkStatus(`Running benchmark (${Math.round(benchmarkDurationMs / 1000)}s)…`)
    stopCountdown = startBenchmarkCountdown(benchmarkDurationMs)

    const resultPromise = fireBenchmark
      ? startBenchmarkSession(benchmarkDurationMs, 1000, { autoFocus: false })
      : startBenchmarkSession(benchmarkDurationMs)
    if (!resultPromise) {
      throw new Error('Benchmark session already running')
    }

    const result = await resultPromise

    if (stopCountdown) {
      stopCountdown()
      stopCountdown = null
    }
    hideBenchmarkCountdown()
    showBenchmarkResults(result)
    setBenchmarkRunningState(false)
    openBenchmarkModal()

    return result
  } catch (err) {
    console.error('Benchmark run failed:', err)
    if (stopCountdown) {
      stopCountdown()
      stopCountdown = null
    } else {
      hideBenchmarkCountdown()
    }
    showBenchmarkStatus('Benchmark failed. Check console for details.')
    setBenchmarkRunningState(false)
    openBenchmarkModal()
    return null
  } finally {
    releaseTutorial()
    stopScroll?.()
    if (scenarioInitialized) {
      teardownBenchmarkScenario()
    }
    if (button) {
      button.disabled = false
    }
    gameState.benchmarkActive = false
    hideBenchmarkCountdown()
  }
}

function waitForGameReady(timeoutMs = 60000) {
  const started = performance.now()
  return new Promise((resolve, reject) => {
    const step = () => {
      const map = window.gameInstance?.mapGrid || gameState.mapGrid
      if (gameState.gameStarted && Array.isArray(map) && map.length > 0 && window.gameInstance?.gameLoop) {
        resolve()
        return
      }
      if (performance.now() - started > timeoutMs) {
        reject(new Error('Heavy battle benchmark timed out waiting for the game'))
        return
      }
      requestAnimationFrame(step)
    }
    step()
  })
}

function startHeavyBattleCameraLoop() {
  let cancelled = false
  const step = (timestamp) => {
    if (cancelled || !gameState.heavyBattleBenchmark) return
    const canvas = document.getElementById('gameCanvas')
    stepHeavyBattleCamera(timestamp, canvas?.clientWidth || 800, canvas?.clientHeight || 600)
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
  return () => {
    cancelled = true
  }
}

function readHeavyBattleConfig() {
  const params = new URLSearchParams(window.location.search)
  if (params.get(HEAVY_BATTLE_PARAM) !== '1') return null
  return {
    unitCount: clampHeavyBattleUnitCount(params.get(HEAVY_BATTLE_UNITS_PARAM)),
    durationMs: getBenchmarkDuration(params.get(AUTO_IOS_BENCHMARK_DURATION_PARAM)),
    paced: params.get('battlePacing') === 'paced',
    warmupMs: Math.max(0, Number.parseInt(params.get(HEAVY_BATTLE_WARMUP_PARAM) || '2000', 10) || 0),
    seed: params.get('seed') || gameState.mapSeed || '11'
  }
}

async function runHeavyBattleMeasurement(config) {
  const fpsElement = document.getElementById('fpsDisplay')
  fpsElement?.classList.add('visible')
  const summary = setupHeavyBattleScenario({
    unitCount: config.unitCount,
    seed: config.seed,
    uncapped: !config.paced
  })
  const stopCamera = startHeavyBattleCameraLoop()
  let phases
  try {
    await waitForAnimationFrames(2)
    if (config.warmupMs > 0) {
      await new Promise(resolve => setTimeout(resolve, config.warmupMs))
    }
    showBenchmarkCountdownMessage(uiText('settings.benchmark.heavy'))
    const stopCountdown = startBenchmarkCountdown(config.durationMs)
    framePhases.reset()
    const started = performance.now()
    await new Promise(resolve => {
      const step = () => {
        if (performance.now() - started >= config.durationMs) {
          resolve()
          return
        }
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
    if (stopCountdown) stopCountdown()
    phases = framePhases.snapshot()
  } finally {
    stopCamera()
    hideBenchmarkCountdown()
  }
  const overlay = gameState.renderStats?.gpuOverlay || null
  const terrain = gameState.renderStats?.gpuTerrain || null
  const result = {
    ok: true,
    kind: 'heavy-battle-frame-profile',
    recordedAt: new Date().toISOString(),
    seed: config.seed,
    requestedUnits: config.unitCount,
    durationMs: config.durationMs,
    warmupMs: config.warmupMs,
    scenario: summary,
    counts: {
      units: window.gameInstance?.units?.length || 0,
      bullets: window.gameInstance?.gameLoop?.bullets?.length || 0,
      smoke: gameState.smokeParticles?.length || 0,
      dust: gameState.dustParticles?.length || 0,
      explosions: gameState.explosions?.length || 0,
      buildings: gameState.buildings?.length || 0
    },
    phases,
    gpuOverlay: overlay,
    gpuTerrain: terrain,
    userAgent: navigator.userAgent,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1
    }
  }
  window.__heavyBattleResult = result
  return result
}

async function maybeRunHeavyBattle() {
  if (heavyBattleStarted) return
  const config = readHeavyBattleConfig()
  if (!config) return
  heavyBattleStarted = true
  const releaseTutorial = suspendTutorialForBenchmark()
  try {
    await waitForGameReady()
    await runHeavyBattleMeasurement(config)
  } catch (error) {
    window.__heavyBattleError = error?.message || String(error)
    console.error('Heavy battle benchmark failed:', error)
  } finally {
    releaseTutorial()
  }
}

function applyBenchmarkSelectLabels(select) {
  const label = document.getElementById('settingsBenchmarkLabel')
  if (label) label.textContent = uiText('settings.benchmark.label')
  const options = select?.options
  if (!options) return
  if (options[0]) options[0].textContent = uiText('settings.benchmark.placeholder')
  if (options[1]) options[1].textContent = uiText('settings.benchmark.standard')
  if (options[2]) options[2].textContent = uiText('settings.benchmark.heavy')
  const fireOption = select.querySelector?.('[value="fire"]')
  if (fireOption) fireOption.textContent = uiText('settings.benchmark.fire')
}

async function runHeavyBattleFromSettings() {
  if (heavyBattleRunning || isBenchmarkRunning() || graphicsTunerRunning) return null
  heavyBattleRunning = true
  lastBenchmarkKind = 'heavy'
  const select = document.getElementById('settingsBenchmarkSelect')
  if (select) select.disabled = true
  const releaseTutorial = suspendTutorialForBenchmark()
  try {
    setBenchmarkRunningState(true)
    showBenchmarkStatus(uiText('settings.benchmark.heavy'))
    await waitForGameReady()
    const summary = await runHeavyBattleMeasurement({ ...SETTINGS_HEAVY_BATTLE })
    showHeavyBattleResults(summary)
    setBenchmarkRunningState(false)
    openBenchmarkModal()
    return summary
  } catch (error) {
    console.error('Heavy battle benchmark failed:', error)
    showBenchmarkStatus(uiText('settings.benchmark.heavyFailed'))
    setBenchmarkRunningState(false)
    openBenchmarkModal()
    return null
  } finally {
    releaseTutorial()
    heavyBattleRunning = false
    if (select) select.disabled = false
    hideBenchmarkCountdown()
  }
}

async function runGraphicsFromSettings() {
  if (graphicsTunerRunning || heavyBattleRunning || isBenchmarkRunning()) return
  graphicsTunerRunning = true
  lastBenchmarkKind = 'graphics'
  const select = document.getElementById('settingsBenchmarkSelect')
  if (select) select.disabled = true
  const releaseTutorial = suspendTutorialForBenchmark()
  try {
    const { runDeviceGraphicsTuner } = await import('./graphicsTunerRunner.js')
    const report = await runDeviceGraphicsTuner()
    if (!report) return
    storeGraphicsTunerReport(report)
    const { refreshGraphicsTunerControls } = await import('../ui/graphicsTunerSettings.js')
    refreshGraphicsTunerControls(report)
    const { showGraphicsTunerReport } = await import('../ui/graphicsTunerReport.js')
    showGraphicsTunerReport(report)
  } catch (error) {
    if (error.name !== 'GraphicsTunerCancelled') {
      console.error('Graphics tuner failed:', error)
      showBenchmarkStatus(error.message || 'Graphics tuner failed.')
      openBenchmarkModal()
    }
  } finally {
    releaseTutorial()
    graphicsTunerRunning = false
    if (select) select.disabled = false
  }
}

export function attachBenchmarkButton() {
  if (buttonInitialized) {
    maybeRunAutoIosBenchmark()
    void maybeRunHeavyBattle()
    return
  }

  const select = document.getElementById('settingsBenchmarkSelect')
  if (!select) {
    return
  }

  applyBenchmarkSelectLabels(select)

  initializeBenchmarkModal({
    onRunAgain: () => {
      if (lastBenchmarkKind === 'graphics') {
        void runGraphicsFromSettings()
        return
      }
      if (lastBenchmarkKind === 'heavy') {
        void runHeavyBattleFromSettings()
        return
      }
      if (lastBenchmarkKind === 'fire') void runBenchmarkInternal(20000, { fireBenchmark: true })
      else void runBenchmarkInternal()
    },
    onClose: () => {
      select.disabled = false
    }
  })

  select.addEventListener('change', () => {
    const kind = select.value
    if (kind !== 'standard' && kind !== 'heavy' && kind !== 'graphics' && kind !== 'fire') return
    select.value = ''
    if (kind === 'graphics') {
      void runGraphicsFromSettings()
      return
    }
    if (kind === 'heavy') {
      void runHeavyBattleFromSettings()
      return
    }
    if (kind === 'fire') void runBenchmarkInternal(20000, { fireBenchmark: true })
    else void runBenchmarkInternal()
  })

  document.getElementById('settingsRunGraphicsTuner')?.addEventListener('click', () => { void runGraphicsFromSettings() })
  document.getElementById('settingsGraphicsTunerReport')?.addEventListener('click', async() => {
    if (graphicsTunerRunning || heavyBattleRunning || isBenchmarkRunning()) return
    const report = loadGraphicsTunerReport()
    if (!report) return
    lastBenchmarkKind = 'graphics'
    const { showGraphicsTunerReport } = await import('../ui/graphicsTunerReport.js')
    showGraphicsTunerReport(report)
  })

  buttonInitialized = true
  maybeRunAutoIosBenchmark()
  void maybeRunHeavyBattle()
}

export async function runBenchmark(durationMs = BENCHMARK_DURATION_MS) {
  return runBenchmarkInternal(durationMs)
}

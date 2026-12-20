import { completeBoot, createReleaseDigest, getBootReleaseDigest, getHighlightIndex, getLoadingHighlights, LAST_DURATION_KEY, readBootStorage } from './releaseDigest.js'
import { APP_VERSION } from '../version.js'
import { getBootProgress } from './bootProgress.js'
import { LOADING_SCREEN_DIAGNOSTIC_EVENT } from '../pwa/sessionErrors.js'

const state = {
  visible: true,
  phase: 'boot',
  kicker: 'Patrick Beyer Software',
  detail: 'Establishing uplink',
  progress: 0.04
}

let bootStartedAt = performance.now()
let bootDigest = getBootReleaseDigest()
let digestComponent = null
let bootCompleted = false
let digestTimer = null
const estimatedBootDuration = Math.max(1, Number(readBootStorage(LAST_DURATION_KEY)) || 10000)

function paintDigest() {
  if (!digestComponent || !bootDigest) return
  digestComponent.update(getHighlightIndex(performance.now() - bootStartedAt, estimatedBootDuration, getLoadingHighlights(bootDigest).length))
}

let activeSession = 0
let taskQueue = Promise.resolve()
const MIN_RELOAD_VISIBLE_MS = 500

function wait(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function clampProgress(progress) {
  if (progress == null || progress === '') return null
  const value = Number(progress)
  if (!Number.isFinite(value)) return null
  return Math.max(0, Math.min(1, value))
}

function ensureRoot() {
  const existing = document.getElementById('loadingScreen')
  if (existing) return existing

  const root = document.createElement('div')
  root.id = 'loadingScreen'
  root.className = 'loading-screen'
  root.setAttribute('role', 'status')
  root.setAttribute('aria-live', 'off')
  root.setAttribute('aria-busy', 'true')
  root.setAttribute('aria-label', 'Loading Code for Battle')
  root.innerHTML = `
    <div class="loading-screen__backdrop" aria-hidden="true">
      <picture>
        <source media="(max-width: 700px)" srcset="/images/docs/GamePlayBackdropMobile.webp" type="image/webp">
        <img src="/images/docs/GamePlayBackdrop.webp" alt="" width="1920" height="1080" decoding="async" fetchpriority="low">
      </picture>
    </div>
    <div class="loading-screen__panel">
      <p class="loading-screen__kicker" id="loadingScreenKicker"></p>
      <h1 class="loading-screen__title" id="loadingScreenTitle">Code for Battle</h1>
      <p class="loading-screen__detail" id="loadingScreenDetail" aria-live="polite"></p>
      <div class="loading-screen__track" id="loadingScreenTrack" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Loading progress">
        <div class="loading-screen__bar" id="loadingScreenBar"></div>
      </div>
      <div class="loading-screen__meta">
        <p class="loading-screen__percent" id="loadingScreenPercent"></p>
        <p class="loading-screen__version" id="loadingScreenVersion"></p>
      </div>
    </div>
  `
  document.body.appendChild(root)
  return root
}

function render() {
  const root = ensureRoot()
  const updateBar = document.getElementById('liveUpdateProgress')
  if (updateBar && state.progress != null) updateBar.value = clampProgress(state.progress)
  const kicker = document.getElementById('loadingScreenKicker')
  const detail = document.getElementById('loadingScreenDetail')
  const track = document.getElementById('loadingScreenTrack')
  const bar = document.getElementById('loadingScreenBar')
  const percent = document.getElementById('loadingScreenPercent')
  const version = document.getElementById('loadingScreenVersion')

  root.classList.toggle('loading-screen--hidden', !state.visible)
  root.setAttribute('aria-hidden', state.visible ? 'false' : 'true')
  root.setAttribute('aria-busy', state.visible ? 'true' : 'false')
  root.dataset.phase = state.phase || 'loading'
  if (state.visible) {
    root.removeAttribute('inert')
    document.body.classList.add('game-loading')
  } else {
    root.setAttribute('inert', '')
    document.body.classList.remove('game-loading')
  }

  if (kicker) kicker.textContent = state.kicker || 'Patrick Beyer Software'
  if (detail) detail.textContent = state.detail || 'Preparing the battlefield'
  if (version) version.textContent = bootDigest && !bootCompleted ? `Loading update v${bootDigest.fromVersion} → v${APP_VERSION}` : `v${APP_VERSION}`
  if (bootDigest && !bootCompleted && state.visible) {
    if (!digestComponent || !root.contains(digestComponent.root)) {
      digestComponent = createReleaseDigest(bootDigest, { compact: true })
      root.querySelector('.loading-screen__panel').appendChild(digestComponent.root)
    }
    paintDigest()
    if (!digestTimer && state.visible) digestTimer = setInterval(paintDigest, 100)
  }

  const progress = clampProgress(state.progress)
  const indeterminate = progress == null
  if (bar) {
    bar.classList.toggle('is-indeterminate', indeterminate)
    bar.style.width = indeterminate ? '' : `${Math.round(progress * 1000) / 10}%`
  }
  if (track) {
    if (indeterminate) {
      track.removeAttribute('aria-valuenow')
      track.setAttribute('aria-valuetext', 'Loading')
    } else {
      const percentValue = Math.round(progress * 100)
      track.setAttribute('aria-valuenow', String(percentValue))
      track.setAttribute('aria-valuetext', `${percentValue} percent`)
    }
  }
  if (percent) {
    percent.textContent = indeterminate ? 'STANDBY' : `${Math.round(progress * 100)}%`
  }
}

export function getLoadingScreenState() {
  return {
    visible: state.visible,
    phase: state.phase,
    kicker: state.kicker,
    detail: state.detail,
    progress: state.progress,
    session: activeSession
  }
}

// IMP-d696109c78d142f1a15a7b5c23a8f295: track loading-screen transitions
// independently of document navigation, without recording progress frames.
function reportTransition(action) {
  window.dispatchEvent(new CustomEvent(LOADING_SCREEN_DIAGNOSTIC_EVENT, {
    detail: { action, session: activeSession, phase: state.phase, message: state.detail }
  }))
}

export function showLoadingScreen(options = {}) {
  if (!bootCompleted && options.phase === 'update-check') {
    bootStartedAt = performance.now()
    bootDigest = getBootReleaseDigest()
  }
  // Preflight may discover the predecessor after the first render.
  if (!bootCompleted) bootDigest = getBootReleaseDigest()
  activeSession += 1
  state.visible = true
  state.phase = options.phase || 'loading'
  state.kicker = options.kicker || 'Patrick Beyer Software'
  state.detail = options.detail || 'Preparing the battlefield'
  state.progress = Object.prototype.hasOwnProperty.call(options, 'progress') ? options.progress : null
  render()
  reportTransition('shown')
  return activeSession
}

export function updateLoadingScreen(patch = {}, sessionId = null) {
  if (sessionId != null && sessionId !== activeSession) return
  const showingError = state.visible && state.phase !== 'error' && patch.phase === 'error'
  if (patch.phase != null) state.phase = patch.phase
  if (patch.kicker != null) state.kicker = patch.kicker
  if (patch.detail != null) state.detail = patch.detail
  if (Object.prototype.hasOwnProperty.call(patch, 'progress')) state.progress = patch.progress
  if (state.visible) render()
  if (showingError) reportTransition('failed')
}

export function hideLoadingScreen(sessionId = null) {
  if (sessionId != null && sessionId !== activeSession) return
  const wasVisible = state.visible
  if (state.visible && !bootCompleted && state.phase === 'ready') {
    completeBoot(performance.now() - bootStartedAt, bootDigest)
    bootCompleted = true
  }
  if (digestTimer) clearInterval(digestTimer)
  digestTimer = null
  digestComponent?.root.remove()
  digestComponent = null
  state.visible = false
  render()
  if (wasVisible) reportTransition('hidden')
}

export function waitForLoadingPaint() {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 100)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        clearTimeout(timer)
        resolve()
      })
    })
  })
}

async function performLoadingTask(task, options) {
  const session = showLoadingScreen(options)
  const startedAt = performance.now()
  try {
    await waitForLoadingPaint()
    return await task((patch) => updateLoadingScreen(patch, session))
  } finally {
    const elapsed = performance.now() - startedAt
    const remaining = MIN_RELOAD_VISIBLE_MS - elapsed
    if (remaining > 0) {
      await wait(remaining)
    }
    hideLoadingScreen(session)
  }
}

let stopBootPaint = null

export function trackBootProgress(sessionId = null) {
  stopBootPaint?.()
  let frame = 0
  let stopped = false
  const tick = (now) => {
    if (stopped) return
    const boot = getBootProgress()
    if (!boot || boot.isComplete()) return
    updateLoadingScreen({
      phase: boot.phaseId,
      detail: boot.detail,
      progress: boot.sample(now)
    }, sessionId)
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  const stop = () => {
    stopped = true
    if (frame) cancelAnimationFrame(frame)
    if (stopBootPaint === stop) stopBootPaint = null
  }
  stopBootPaint = stop
  return stop
}

export function stopBootProgressPaint() {
  stopBootPaint?.()
  stopBootPaint = null
}

export function runWithLoadingScreen(task, options = {}) {
  const run = taskQueue.then(() => performLoadingTask(task, options))
  taskQueue = run.then(() => {}, () => {})
  return run
}

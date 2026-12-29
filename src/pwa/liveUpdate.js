import { activateWaitingServiceWorker } from './updateWorker.js'
import { isSeamlessUpdateEnabled } from './seamlessUpdateSettings.js'
import { showLoadingScreen, hideLoadingScreen, waitForLoadingPaint } from '../ui/loadingScreen.js'
// Live updates for the dev branch deploy (and `npm run dev`).
//
// The page polls /build-info.json (written by scripts/liveUpdateBuildInfo.mjs).
// - Same jsSignature, different commit: only stylesheets (or release-note data)
//   changed. Swap the changed <link> stylesheets in place, no reload.
// - Different jsSignature: save the running game into the lastGame checkpoint,
//   mark it for auto-resume, activate the new service worker and reload. The
//   boot path (maybeResumeLastPausedGame) restores the save.
// Enabled only when the build sets __LIVE_UPDATE__ (dev branch deploy or
// CFB_LIVE_UPDATE=1); production builds never start it. See AGENTS.md, Deployment.
import { stageGameUpdate, clearUpdateFrame, prepareRunningGameUpdate, UPDATE_QUERY } from './updateHandoff.js'
import { APP_VERSION } from '../version.js'
import versionInfo from '../version.json' with { type: 'json' }
import { GAME_STATE_SCHEMA_VERSION } from '../gameStateSchema.js'
import { compareUpdateBuilds, RUNNING_BUILD, UPDATE_RELOAD_GUARD } from './startupUpdate.js'
import { createLiveSwapScheduler, setActiveLiveSwapScheduler } from './liveSwapScheduler.js'
import { getLiveModule } from './liveModuleRegistry.js'
import { createReleaseDigest, getReleaseDelta, releaseEntries, RELEASE_CATEGORIES } from '../ui/releaseDigest.js'

export const BUILD_INFO_URL = '/build-info.json'
export const LIVE_UPDATE_INTERVAL_MS = 20000
export const LIVE_UPDATE_APPLIED_KEY = 'cfb-live-update-applied'
export const LIVE_UPDATE_ATTEMPT_KEY = 'cfb-live-update-attempt'

function assetPath(href, base) {
  try {
    return new URL(href, base).pathname
  } catch {
    return String(href || '')
  }
}

// Old stylesheet path -> new path, for every stylesheet whose key changed.
export function planStylesheetSwaps(previous, next) {
  const swaps = new Map()
  const before = previous?.css || {}
  const after = next?.css || {}
  for (const [key, oldPath] of Object.entries(before)) {
    const newPath = after[key]
    if (!newPath || newPath === oldPath || swaps.has(oldPath)) continue
    swaps.set(oldPath, newPath)
  }
  return swaps
}

// 'safe': only stylesheets or release-note data changed, applied live.
// 'breaking': JS changed, the state schema changed or the deploy's commit
// trailer says "Live-Update: breaking". Needs the player's consent and a reload
// Only explicitly registered, same-core, same-schema modules can hot-swap.
export function classifyBuildChange(previous, next, runningSchema = GAME_STATE_SCHEMA_VERSION) {
  if (!next || !previous) return 'none'
  if (next.commit === previous.commit && next.jsSignature === previous.jsSignature
    && JSON.stringify(next.css) === JSON.stringify(previous.css)) return 'none'
  if (next.manifestVersion && (next.manifestVersion !== 1 || !next.jsSignature ||
    next.stateSchemaVersion !== runningSchema || previous.stateSchemaVersion !== runningSchema)) return 'breaking'
  if (next.update?.kind === 'breaking') return 'breaking'
  if (Number.isFinite(next.stateSchemaVersion) && next.stateSchemaVersion !== runningSchema) return 'breaking'
  if (Object.keys(previous.css || {}).some(key => !(key in (next.css || {}))) ||
      Object.keys(next.css || {}).some(key => !(key in (previous.css || {})))) return 'breaking'
  if (next.jsSignature !== previous.jsSignature) {
    const hasModuleManifest = next.modules && previous.modules
    if (next.update?.kind === 'safe' && hasModuleManifest && typeof previous.coreJsSignature === 'string' &&
      previous.coreJsSignature.length > 0 && next.coreJsSignature === previous.coreJsSignature &&
      Number.isFinite(next.stateSchemaVersion) && next.stateSchemaVersion === previous.stateSchemaVersion) return 'hot'
    return 'breaking'
  }
  return 'safe'
}

// Replace each changed <link rel="stylesheet">: the new link is inserted next to
// the old one and the old one is removed only after the new sheet loaded, so
// the page never renders unstyled.
async function stageStylesheets(doc, swaps, { timeoutMs = 10000, integrity } = {}) {
  const links = [...doc.querySelectorAll('link[rel="stylesheet"]')]
  const staged = []
  const jobs = []
  const discard = () => staged.forEach(({ fresh }) => fresh.remove())
  for (const link of links) {
    const path = assetPath(link.getAttribute('href'), doc.baseURI)
    const target = swaps.get(path)
    if (!target) continue
    const fresh = doc.createElement('link')
    fresh.rel = 'stylesheet'
    fresh.media = 'not all'
    if (link.crossOrigin !== null && link.crossOrigin !== undefined) fresh.crossOrigin = link.crossOrigin
    if (integrity?.[target]) fresh.integrity = integrity[target]
    fresh.href = target
    fresh.dataset.liveUpdate = 'true'
    staged.push({ link, fresh })
    jobs.push(new Promise(resolve => {
      let done = false
      const finish = ok => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve(ok)
      }
      fresh.addEventListener('load', () => finish(true), { once: true })
      fresh.addEventListener('error', () => finish(false), { once: true })
      const timer = setTimeout(() => finish(false), timeoutMs)
    }))
    link.after(fresh)
  }
  const results = await Promise.all(jobs)
  if (results.some(ok => !ok)) {
    discard()
    throw new Error('Could not stage all updated stylesheets')
  }
  return {
    discard,
    commit() {
      for (const { link, fresh } of staged) {
        const media = link.getAttribute('media')
        if (media === null) fresh.removeAttribute('media')
        else fresh.setAttribute('media', media)
        link.remove()
      }
      return staged.length
    }
  }
}

export async function swapStylesheets(doc, swaps, options) {
  const staged = await stageStylesheets(doc, swaps, options)
  return staged.commit()
}

// Live updates are single-player only, where single-player means "no other
// human connected over the network". A local game against any number of AI
// enemies (the HUD shows "You (Host)") is in scope. Skipped only while this
// browser joined someone else's game (isRemote), a WebRTC peer is connected,
// or a remote human controls another party.
export function isMultiplayerActive(state) {
  const session = state?.multiplayerSession
  if (session?.isRemote) return true
  if (session?.status === 'connected') return true
  const parties = Array.isArray(state?.partyStates) ? state.partyStates : []
  return parties.some(party => party && party.partyId !== state.humanPlayer
    && party.aiActive === false && Boolean(party.lastConnectedAt))
}

export function updateVersionLabels(doc, info) {
  if (!info) return
  const version = doc.getElementById('appVersion')
  if (version) version.textContent = `${info.version} (${info.commit})`
  const message = doc.getElementById('appCommitMessage')
  if (message) {
    message.textContent = info.message || ''
    message.style.display = message.textContent ? 'block' : 'none'
  }
  const loading = doc.getElementById('loadingScreenVersion')
  if (loading) loading.textContent = `v${info.version}`
}

function makeButton(doc, label, onClick, className) {
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = className
  button.textContent = label
  button.addEventListener('click', onClick)
  return button
}

// Default notice UI: a small bubble at the top of the screen plus a status
// line under the version in the left sidebar. Every update is announced.
export function createUpdateNoticeUi(doc = document, onApplied = null) {
  let bubble = null
  let hideTimer = null

  function ensureBubble() {
    if (bubble?.isConnected) return bubble
    bubble = doc.createElement('div')
    bubble.id = 'liveUpdateBubble'
    bubble.className = 'live-update-bubble'
    bubble.setAttribute('role', 'status')
    doc.body.appendChild(bubble)
    return bubble
  }

  function sidebarStatus(text, action) {
    const anchor = doc.getElementById('sidebarFooterVersion')
    if (!anchor) return
    let line = doc.getElementById('liveUpdateStatus')
    if (!line) {
      line = doc.createElement('div')
      line.id = 'liveUpdateStatus'
      line.className = 'live-update-status'
      const row = anchor.querySelector('.sidebar-version__row')
      if (row) row.after(line)
      else anchor.prepend(line)
    }
    line.textContent = ''
    if (action) line.appendChild(action)
    const label = doc.createElement('span')
    label.className = 'live-update-status__text'
    label.textContent = text
    line.appendChild(label)
  }

  function render(text, buttons, { kind, digest, autoHideMs = 0 }) {
    const el = ensureBubble()
    clearTimeout(hideTimer)
    el.dataset.kind = kind
    el.textContent = ''
    const label = doc.createElement('span')
    label.className = 'live-update-bubble__text'
    label.textContent = text
    el.appendChild(label)
    if (digest && RELEASE_CATEGORIES.some(category => digest[category].length)) {
      const changes = doc.createElement('div')
      changes.className = 'live-update-bubble__changes'
      changes.tabIndex = 0
      changes.appendChild(createReleaseDigest(digest).root)
      el.appendChild(changes)
    }
    if (buttons.length) {
      const actions = doc.createElement('div')
      actions.className = 'live-update-bubble__actions'
      buttons.forEach(button => actions.appendChild(button))
      el.appendChild(actions)
    }
    el.hidden = false
    if (autoHideMs) {
      let remaining = autoHideMs
      let started = Date.now()
      const stop = () => {
        remaining -= Date.now() - started
        clearTimeout(hideTimer)
      }
      const resume = () => {
        clearTimeout(hideTimer)
        started = Date.now()
        hideTimer = setTimeout(() => { el.hidden = true }, Math.max(0, remaining))
      }
      el.addEventListener('mouseenter', stop, { once: true })
      el.addEventListener('focusin', stop, { once: true })
      el.addEventListener('mouseleave', resume, { once: true })
      el.addEventListener('focusout', resume, { once: true })
      resume()
    }
  }

  return {
    showSafe(info, swapped, modules = 0, digest) {
      doc.getElementById('liveUpdateProgress')?.remove()
      render(getLiveModule('update-notice').safeUpdateText(info, swapped, modules), [], { kind: 'safe', digest, autoHideMs: 12000 })
      sidebarStatus(`Live update ${info.commit} applied, no reload needed`)
      onApplied?.(info, digest)
    },
    showDeferred(info, change, digest) {
      doc.getElementById('liveUpdateProgress')?.remove()
      const reload = change === 'breaking' ? 'It needs a reload.' : 'It loads live, no reload needed.'
      render(`Update v${info.version} (${info.commit}) is available. ${reload} Other players are connected, so it waits until the network match is over.`, [
        makeButton(doc, 'OK', () => { ensureBubble().hidden = true }, 'live-update-bubble__button')
      ], { kind: change, digest })
      sidebarStatus(`Update ${info.commit} waits for the network match to end (${change === 'breaking' ? 'needs a reload' : 'no reload'})`)
    },
    showCompatible(info, { onLoad, digest }) {
      render(`Update v${info.version} (${info.commit}) is ready. Load it in the background without reloading the game.`, [
        makeButton(doc, 'Load', onLoad, 'live-update-bubble__button live-update-bubble__button--primary'),
        makeButton(doc, 'Later', () => { ensureBubble().hidden = true }, 'live-update-bubble__button')
      ], { kind: 'safe', digest })
      sidebarStatus(`Update ${info.commit} ready, no reload needed `, makeButton(doc, 'Load', onLoad, 'live-update-status__button'))
    },
    showBreaking(info, { multiplayer, onReload, digest, reason }) {
      doc.getElementById('liveUpdateProgress')?.remove()
      if (multiplayer) {
        this.showDeferred(info, 'breaking', digest)
        return
      }
      const message = reason
        ? `Live update stopped. ${reason} Your game is still running. Reload to apply the update.`
        : `Update v${info.version} (${info.commit}) is ready. It needs a reload: your game is saved and comes right back.`
      render(message, [
        makeButton(doc, 'Reload now', onReload, 'live-update-bubble__button live-update-bubble__button--primary'),
        makeButton(doc, 'Later', () => { ensureBubble().hidden = true }, 'live-update-bubble__button')
      ], { kind: 'breaking', digest })
      sidebarStatus(`Update ${info.commit} ready, needs a reload `, makeButton(doc, 'Load', onReload, 'live-update-status__button'))
    },
    showReloading() {
      return showLoadingScreen({ phase: 'update-reload', detail: 'Saving game and preparing update', progress: null })
    },
    hideReloading(session) {
      hideLoadingScreen(session)
    },
    showDownloading(info, progress = {}) {
      if (bubble) bubble.hidden = true
      clearTimeout(hideTimer)
      doc.getElementById('liveUpdateStatus')?.remove()
      let bar = doc.getElementById('liveUpdateProgress')
      if (!bar) {
        bar = doc.createElement('progress')
        bar.id = 'liveUpdateProgress'
        bar.max = 1
        bar.setAttribute('aria-label', 'Downloading game update')
        bar.style.cssText = 'position:fixed;top:env(safe-area-inset-top,0px);left:0;width:100%;height:5px;margin:0;z-index:2147483647;accent-color:#e9b44c;'
        doc.body.appendChild(bar)
      }
      if (progress.total > 0) bar.value = progress.done / progress.total
      else bar.removeAttribute('value')
    },
    showError(info, error, onRetry) {
      doc.getElementById('liveUpdateProgress')?.remove()
      render(`Update failed: ${error.message}`, [makeButton(doc, 'Try again', onRetry, 'live-update-bubble__button')], { kind: 'error' })
    },
    showRestoreFailure() {
      render('The update could not restore your previous game. Check your saved games before continuing.', [], { kind: 'error' })
    },
    showApplied(applied, digest) {
      const restored = applied.expectsResume ? ' Your game was restored.' : ''
      render(`Updated to v${applied.version} (${applied.commit}).${restored}`, [], { kind: 'safe', digest, autoHideMs: 12000 })
      if (applied.version === APP_VERSION && applied.commit === versionInfo.commit) onApplied?.(applied, digest)
    }
  }
}

export function createLiveUpdater({
  win = window,
  doc = document,
  fetchImpl = (...args) => win.fetch(...args),
  getGameState = () => null,
  ui = createUpdateNoticeUi(doc),
  demoActive = () => false,
  prepareReload = async() => {},
  seamlessEnabled = isSeamlessUpdateEnabled,
  reload = info => {
    const target = new URL(win.location.href)
    if (seamlessEnabled()) target.searchParams.set(UPDATE_QUERY, info.commit)
    else {
      target.searchParams.delete(UPDATE_QUERY)
      target.searchParams.set('cfb-shell', info.commit)
    }
    win.location.assign(target.href)
  },
  stageUpdate = info => stageGameUpdate(info, { win, fetchImpl, onProgress: progress => ui.showDownloading?.(info, progress) }),
  activateServiceWorker = info => activateWaitingServiceWorker(win, info, undefined, () => !isMultiplayerActive(getGameState())),
  running = { ...RUNNING_BUILD, releases: releaseEntries },
  runningSchema = GAME_STATE_SCHEMA_VERSION,
  swapScheduler = createLiveSwapScheduler()
} = {}) {
  let applying = false
  let baseline = null
  let busy = false
  let announcedBreaking = null
  let pendingBreaking = null
  let pendingCompatible = null
  let deferredNotice = null

  function digestFor(info, previous = baseline || running) {
    return getReleaseDelta(previous?.releases, info?.releases, {
      fromVersion: previous?.version,
      toVersion: info?.version
    })
  }

  // IMP-a47b059d3c7f4de3a9648a7faad01119. Recheck the deploy after all
  // inactive styles and module imports have settled, before the atomic swap.
  async function verifyBuild(info) {
    if (!info.manifestVersion) return
    const current = await fetchInfo()
    for (const key of ['manifestVersion', 'commit', 'builtAt', 'version', 'stateSchemaVersion',
      'jsSignature', 'coreJsSignature', 'css', 'styleIntegrity', 'modules', 'update']) {
      if (!current || JSON.stringify(current[key]) !== JSON.stringify(info[key])) {
        throw new Error('The deploy changed during preparation. Check for updates again.')
      }
    }
  }

  async function fetchInfo() {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)
    try {
      const response = await fetchImpl(`${BUILD_INFO_URL}?t=${Date.now()}`, { cache: 'no-store', signal: controller.signal })
      if (!response?.ok) return null
      return await response.json()
    } finally {
      clearTimeout(timeout)
    }
  }

  // Runs only after the player chose "Reload now" / "Load".
  async function applyBreakingUpdate(info = pendingBreaking) {
    if (applying || demoActive()) return 'busy'
    if (!info || compareUpdateBuilds(info, baseline || running) < 0) return 'none'
    if (isMultiplayerActive(getGameState())) return 'deferred'
    let attempt = null
    try { attempt = win.sessionStorage?.getItem(LIVE_UPDATE_ATTEMPT_KEY) } catch { /* optional */ }
    // A reload for this commit already happened and the old code came back: stop.
    if (attempt === info.commit) return 'stuck'
    applying = true
    const state = getGameState()
    const seamless = seamlessEnabled()
    let pausedForUpdate = false
    let wasPaused
    let loadingSession = null
    try {
      if (seamless) {
        ui.showDownloading?.(info)
        // Let the browser fill its boot cache alongside the isolated download.
        // This is preparation only. Activation still requires a verified snapshot.
        const sw = win.navigator?.serviceWorker
        if (sw?.controller && sw.getRegistration) {
          void sw.getRegistration().then(registration => {
            if (registration && !registration.installing && !registration.waiting) return registration.update()
          }).catch(() => { /* The mandatory activation check handles failures. */ })
        }
        // Activation can retire the old build's lazy chunks. Resolve the
        // narrow accessor while the old worker still serves this page.
        if (prepareReload === prepareRunningGameUpdate) await import('../game/currentGameAccessor.js')
        await stageUpdate(info)
        await verifyBuild(info)
      } else if (ui.showReloading) {
        // BUG-8b95cda726f24643b71c37ff5507bc36: acknowledge the click and paint before any slow worker/save work.
        loadingSession = ui.showReloading()
        await waitForLoadingPaint()
      }
      // A peer may have joined while files were downloading or the overlay painted.
      if (isMultiplayerActive(getGameState())) {
        doc.getElementById('liveUpdateProgress')?.remove()
        if (loadingSession != null) ui.hideReloading?.(loadingSession)
        ui.showDeferred?.(info, 'breaking', digestFor(info))
        return 'deferred'
      }
      if (seamless !== seamlessEnabled()) throw new Error('Update settings changed. Try again.')
      await activateServiceWorker(info)
      if (isMultiplayerActive(getGameState())) {
        doc.getElementById('liveUpdateProgress')?.remove()
        if (loadingSession != null) ui.hideReloading?.(loadingSession)
        ui.showDeferred?.(info, 'breaking', digestFor(info))
        return 'deferred'
      }
      if (state?.gameStarted && !state.gameOver) {
        wasPaused = state.gamePaused
        state.gamePaused = true
        pausedForUpdate = true
      }
      await prepareReload(info)
      if (seamless !== seamlessEnabled()) throw new Error('Update settings changed. Try again.')
      if (isMultiplayerActive(getGameState())) throw new Error('A network match started. Try again after the match.')

      try {
        win.sessionStorage?.setItem(LIVE_UPDATE_ATTEMPT_KEY, info.commit)
        win.sessionStorage?.setItem(LIVE_UPDATE_APPLIED_KEY, JSON.stringify({
          version: info.version,
          commit: info.commit,
          expectsResume: pausedForUpdate,
          wasPaused: Boolean(wasPaused),
          previousVersion: baseline?.version || running.version,
          previousReleases: (baseline || running).releases
        }))
        // The new worker is already active; the startup check must not reload again.
        win.sessionStorage?.setItem(UPDATE_RELOAD_GUARD, '1')
      } catch { /* optional */ }
      reload(info)
      return 'reload'
    } catch (error) {
      try {
        for (const key of [LIVE_UPDATE_APPLIED_KEY, LIVE_UPDATE_ATTEMPT_KEY, UPDATE_RELOAD_GUARD]) win.sessionStorage?.removeItem(key)
      } catch { /* Storage is optional. */ }
      if (pausedForUpdate) state.gamePaused = wasPaused
      if (loadingSession != null) ui.hideReloading?.(loadingSession)
      clearUpdateFrame({ win, doc })
      ui.showError?.(info, error, () => { void applyBreakingUpdate(info) })
      return 'failed'
    } finally {
      applying = false
    }
  }

  function announceBreaking(info, error) {
    pendingCompatible = null
    pendingBreaking = info
    if (announcedBreaking === info.commit) return 'breaking'
    announcedBreaking = info.commit
    ui.showBreaking(info, {
      reason: error?.message,
      multiplayer: isMultiplayerActive(getGameState()),
      onReload: () => { void applyBreakingUpdate(info) },
      digest: digestFor(info)
    })
    return 'breaking'
  }

  swapScheduler.setFallback?.((info, error) => announceBreaking(info, error))

  async function applyCompatibleUpdate(info, change) {
    if (applying || demoActive() || !baseline || pendingBreaking || compareUpdateBuilds(info, baseline) < 0) return 'busy'
    if (isMultiplayerActive(getGameState())) {
      pendingCompatible = null
      ui.showDeferred(info, change, digestFor(info))
      return 'deferred'
    }
    applying = true
    try {
      if (change === 'hot') ui.showDownloading?.(info)
      let changedModules = []
      let stagedStyles
      let swapped = 0
      try {
        stagedStyles = await stageStylesheets(doc, planStylesheetSwaps(baseline, info), { integrity: info.styleIntegrity })
        if (change !== 'hot') await verifyBuild(info)
        const canApply = () => !demoActive() && !isMultiplayerActive(getGameState())
        if (!canApply()) {
          stagedStyles.discard()
          ui.showDeferred(info, change, digestFor(info))
          return 'deferred'
        }
        if (change === 'hot') {
          changedModules = await swapScheduler.stage(baseline, info, {
            canApply,
            verifyBuild: () => verifyBuild(info),
            commitStyles: stagedStyles.commit,
            discardStyles: stagedStyles.discard
          })
          // Imports are not activation. Do not report the new commit until
          // the actual between-frame registry and stylesheet swap succeeds.
          const result = await swapScheduler.waitForApplication()
          if (result.status === 'deferred') {
            pendingCompatible = null
            ui.showDeferred(info, change, digestFor(info))
            return 'deferred'
          }
          if (result.status !== 'applied') return announceBreaking(info)
          swapped = result.swapped || 0
        } else {
          swapped = stagedStyles.commit()
        }
      } catch (error) {
        stagedStyles?.discard()
        return announceBreaking(info, error)
      }
      updateVersionLabels(doc, info)
      const digest = digestFor(info)
      baseline = info
      pendingCompatible = null
      ui.showSafe(info, swapped, changedModules.length, digest)
      return change
    } finally {
      applying = false
    }
  }

  async function check() {
    if (busy || applying) return 'busy'
    busy = true
    try {
      const info = await fetchInfo().catch(() => null)
      if (!info) return 'offline'
      if (compareUpdateBuilds(info, baseline || running) < 0) return 'none'
      if (!baseline) {
        if (info.commit === running.commit) {
          baseline = info
          return 'baseline'
        }
        // A deploy landed before the first poll, so the running build's
        // stylesheet map is unknown: offer it as a reload update.
        return announceBreaking(info)
      }
      const change = classifyBuildChange(baseline, info, runningSchema)
      if (change === 'none') return 'none'
      if (isMultiplayerActive(getGameState())) {
        // Network match: tell the player once per commit, apply nothing.
        // The baseline stays, so the next poll after the match applies it.
        pendingCompatible = null
        if (deferredNotice !== info.commit) {
          deferredNotice = info.commit
          ui.showDeferred(info, change, digestFor(info))
        }
        return 'deferred'
      }
      if ((change === 'safe' || change === 'hot') && !pendingBreaking) {
        if (change === 'hot' && seamlessEnabled() && ui.showCompatible) {
          if (pendingCompatible?.commit !== info.commit) {
            pendingCompatible = info
            ui.showCompatible(info, {
              onLoad: () => {
                if (pendingCompatible?.commit !== info.commit) return
                void applyCompatibleUpdate(info, change)
              },
              digest: digestFor(info)
            })
          }
          return 'hot-ready'
        }
        pendingCompatible = null
        return applyCompatibleUpdate(info, change)
      }
      // Breaking, or a safe deploy on top of a pending breaking one (the
      // running page is already behind, so the reload covers both).
      return announceBreaking(info)
    } finally {
      busy = false
    }
  }

  return { check, applyBreakingUpdate, swapScheduler, getBaseline: () => baseline, getPending: () => pendingBreaking }
}

export function announceAppliedUpdate({ win = window, ui = null, running = { version: APP_VERSION, commit: versionInfo?.commit, releases: releaseEntries } } = {}) {
  let applied = null
  try {
    applied = JSON.parse(win.sessionStorage?.getItem(LIVE_UPDATE_APPLIED_KEY) || 'null')
    win.sessionStorage?.removeItem(LIVE_UPDATE_APPLIED_KEY)
    if (applied?.commit) win.sessionStorage?.removeItem(LIVE_UPDATE_ATTEMPT_KEY)
  } catch { /* optional */ }
  if (applied?.expectsResume && !win.gameInstance?.restoredCheckpoint) {
    ui?.showRestoreFailure?.()
    return false
  }
  if (applied?.commit && applied.commit === running.commit) {
    const digest = getReleaseDelta(applied.previousReleases, running.releases, {
      fromVersion: applied.previousVersion,
      toVersion: running.version
    })
    ui?.showApplied(applied, digest)
    return true
  }
  return false
}

export async function startLiveUpdate({ intervalMs = LIVE_UPDATE_INTERVAL_MS } = {}) {
  const [{ gameState }, { prepareForLiveUpdateReload }] = await Promise.all([
    import('../gameState.js'),
    import('../saveGame.js'),
    import('./liveUpdate.css')
  ])

  if (import.meta.hot) {
    // `npm run dev`: Vite swaps CSS itself; before a full reload for a JS
    // change, keep the running game so the boot restores it.
    import.meta.hot.on('vite:beforeFullReload', () => { void prepareForLiveUpdateReload() })
    return null
  }

  const url = new URL(window.location.href)
  if (url.searchParams.has('cfb-shell')) {
    url.searchParams.delete('cfb-shell')
    window.history.replaceState(window.history.state, '', url.href)
  }
  let demoBusy = false
  let onApplied
  /* global __FEATURE_DEMOS__ */
  if (typeof __FEATURE_DEMOS__ !== 'undefined' && __FEATURE_DEMOS__) {
    const demos = await import('../ui/featureDemos.js').catch(() => null)
    onApplied = (info, digest) => demos?.offerDemos(info, digest, gameState,
      () => isMultiplayerActive(gameState), value => { demoBusy = value })
  }
  const ui = createUpdateNoticeUi(document, onApplied)
  const updater = createLiveUpdater({
    getGameState: () => gameState,
    ui,
    demoActive: () => demoBusy,
    prepareReload: prepareRunningGameUpdate
  })
  setActiveLiveSwapScheduler(updater.swapScheduler)
  const poll = () => { if (!demoBusy) void updater.check() }
  poll()
  setInterval(poll, intervalMs)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') poll()
  })
  // Startup can take longer than a fixed notification timer. Keep the
  // handoff metadata until the checkpoint and first presentation are ready.
  await window.gameInstance?.startupReady
  announceAppliedUpdate({ ui })
  return updater
}

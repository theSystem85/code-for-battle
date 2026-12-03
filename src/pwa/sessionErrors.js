import { APP_VERSION } from '../version.js'
import versionInfo from '../version.json' with { type: 'json' }

const MAX_ERRORS = 80
const MAX_MESSAGE_LENGTH = 3000
const MAX_TIMELINE_EVENTS = 24
export const LOADING_SCREEN_DIAGNOSTIC_EVENT = 'cfb:loading-screen'

function describe(value) {
  try {
    if (typeof value === 'string') return value
    // Safari can supply a stack containing only frames, with no error header.
    if (value && typeof value.message === 'string') {
      const heading = [value.name, value.message].filter(Boolean).join(': ')
      const stack = typeof value.stack === 'string' ? value.stack : ''
      return stack.startsWith(heading) ? stack : [heading, stack].filter(Boolean).join('\n')
    }
    return JSON.stringify(value) ?? String(value)
  } catch {
    return '[Unreadable error detail]'
  }
}

function captureGameContext(win, doc) {
  const game = win.gameState
  const terrainBytes = game?.renderStats?.mapChunks?.terrainResidentBytes
  const loading = doc.getElementById('loadingScreen')
  const phase = !loading || loading.classList.contains('loading-screen--hidden') ? null : loading.dataset.phase
  const detail = phase && doc.getElementById('loadingScreenDetail')?.textContent?.trim().slice(0, 250)
  return [
    doc.visibilityState,
    phase && `loading=${phase}${detail ? ` (${detail})` : ''}`,
    Number.isFinite(game?.frameCount) && `frame=${game.frameCount}`,
    game?.gamePaused && 'game paused',
    game?.renderStats?.gpuOverlay?.backend && `renderer=${game.renderStats.gpuOverlay.backend}`,
    Number.isFinite(terrainBytes) && `terrain resident=${terrainBytes} B`,
    doc.querySelector('.swipe-picker') && 'Swipe to Code open'
  ].filter(Boolean).join(' · ')
}

// FEAT-64a941a2ce224e7b8b02544551ff87ec, IMP-d696109c78d142f1a15a7b5c23a8f295
export function installSessionErrorReport(win = window, doc = document) {
  const started = new Date().toISOString()
  const sessionId = `${started}-${Math.random().toString(36).slice(2)}`
  const errors = []
  const recentEvents = []
  const sessionContext = [
    versionInfo.commit && `Build ${versionInfo.commit}`,
    (win.navigator.standalone || win.matchMedia?.('(display-mode: standalone)').matches) ? 'Home Screen app' : 'Browser tab',
    win.performance.getEntriesByType?.('navigation')[0]?.type,
    `${win.innerWidth}×${win.innerHeight} @ ${win.devicePixelRatio} DPR`,
    win.navigator.userAgent
  ].filter(Boolean).join(' · ')
  let database
  function openDatabase() {
    if (!database) {
      database = new Promise((resolve, reject) => {
        const request = win.indexedDB.open('cfb-session-errors', 1)
        request.onupgradeneeded = () => request.result.createObjectStore('reports')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    }
    return database
  }

  function persistErrors() {
    void openDatabase().then(db => {
      const store = db.transaction('reports', 'readwrite').objectStore('reports')
      const latest = store.get('latest')
      latest.onsuccess = () => {
        if (latest.result && latest.result.sessionId !== sessionId) store.put(latest.result, 'previous')
        store.put({ sessionId, started, version: APP_VERSION, sessionContext, errors }, 'latest')
      }
    }).catch(() => {})
  }

  function record(kind, details, source = '') {
    const time = new Date().toISOString()
    const message = details.map(describe).join(' ').slice(0, MAX_MESSAGE_LENGTH)
    const previous = errors.at(-1)
    if (previous?.message === message && previous.kind === kind && previous.source === source) {
      previous.count++
      previous.lastSeen = time
    } else {
      errors.push({ time, kind, message, source, context: captureGameContext(win, doc), count: 1 })
      if (errors.length > MAX_ERRORS) errors.shift()
    }
    persistErrors()
  }

  function recordTimeline(message, time = new Date().toISOString()) {
    const entry = `[${time}] [session ${started}] ${message}`
    recentEvents.push(entry)
    if (recentEvents.length > MAX_TIMELINE_EVENTS) recentEvents.shift()
    void openDatabase().then(db => {
      const store = db.transaction('reports', 'readwrite').objectStore('reports')
      const timeline = store.get('timeline')
      timeline.onsuccess = () => {
        const events = timeline.result?.events || []
        store.put({ events: [...events.slice(1 - MAX_TIMELINE_EVENTS), entry] }, 'timeline')
      }
    }).catch(() => {})
  }

  recordTimeline(`Document started · v${APP_VERSION} · ${sessionContext}`, started)

  const originalError = win.console.error
  win.console.error = function(...args) {
    originalError.apply(this, args)
    record('console.error', args)
  }
  win.addEventListener('error', event => {
    const resource = event.target?.currentSrc || event.target?.src || event.target?.href
    const address = event.filename || resource
    const source = typeof address === 'string' ? address.split(/[?#]/, 1)[0].slice(0, 400) : ''
    const location = event.lineno ? `${source}:${event.lineno}:${event.colno || 0}` : source
    record('error', [event.error || event.message || 'Resource failed to load'], location)
  }, true)
  win.addEventListener('unhandledrejection', event => record('unhandledrejection', [event.reason]))
  for (const type of ['pagehide', 'pageshow', 'visibilitychange']) {
    win.addEventListener(type, event => {
      const cached = event.persisted ? ' (page cache)' : ''
      recordTimeline(`${event.type}${cached} · ${doc.visibilityState}`)
    }, true)
  }
  win.addEventListener(LOADING_SCREEN_DIAGNOSTIC_EVENT, ({ detail }) => {
    recordTimeline(`Loading screen #${detail.session} ${detail.action} · ${detail.phase} · ${detail.message.slice(0, 250)}`)
  })
  // Capture these non-bubbling events without interfering with browser recovery.
  for (const type of ['webglcontextlost', 'contextlost']) {
    win.addEventListener(type, event => {
      if (event.target?.tagName === 'CANVAS') record(type, [event.statusMessage || 'Canvas rendering context lost'])
    }, true)
  }

  async function getReports() {
    const db = await openDatabase()
    return new Promise((resolve, reject) => {
      const request = db.transaction('reports').objectStore('reports').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  doc.getElementById('sessionErrorsLink')?.addEventListener('click', async() => {
    const panel = doc.createElement('dialog')
    panel.setAttribute('aria-label', 'Browser error report')
    panel.style.cssText = 'width:min(90vw,640px);color:#e8f1fa;background:#17242d;border:1px solid #526b80'
    const report = doc.createElement('textarea')
    report.readOnly = true
    report.rows = 12
    report.setAttribute('aria-label', 'Recorded browser errors')
    report.style.width = '100%'
    const copy = doc.createElement('button')
    copy.textContent = 'Copy report'
    copy.addEventListener('click', async() => {
      try {
        await win.navigator.clipboard.writeText(report.value)
        copy.textContent = 'Copied'
      } catch {
        report.focus()
        report.select()
      }
    })
    const close = doc.createElement('button')
    close.textContent = 'Close'
    close.autofocus = true
    close.addEventListener('click', () => panel.close())
    panel.addEventListener('close', () => panel.remove(), { once: true })
    panel.append(report, copy, close)
    doc.body.append(panel)
    panel.showModal()
    let records
    try {
      records = await getReports()
    } catch {
      records = errors.length ? [{ started, version: APP_VERSION, sessionContext, errors }] : []
    }
    const errorReports = records.filter(entry => Array.isArray(entry.errors)).map(entry => [
      `Game v${entry.version} · ${entry.started}`,
      entry.sessionContext,
      ...entry.errors.map(error => [
        `[${error.time}] ${error.kind}${error.count > 1 ? ` (×${error.count}${error.lastSeen ? `, last ${error.lastSeen}` : ''})` : ''} ${error.message}`,
        error.source && `  Source ${error.source}`,
        error.context && `  Context ${error.context}`
      ].filter(Boolean).join('\n'))
    ].filter(Boolean).join('\n'))
    const timeline = records.find(entry => entry.events)?.events || recentEvents
    report.value = [
      errorReports.join('\n\n') || 'No browser errors recorded.',
      timeline.length && ['Page and loading timeline', ...timeline].join('\n')
    ].filter(Boolean).join('\n\n')
  })
}

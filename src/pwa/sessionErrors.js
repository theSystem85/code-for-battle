import { APP_VERSION } from '../version.js'

const MAX_ERRORS = 80
const MAX_MESSAGE_LENGTH = 3000

function describe(value) {
  try {
    if (value instanceof Error) return value.stack || value.message
    if (typeof value === 'string') return value
    return JSON.stringify(value) ?? String(value)
  } catch {
    return '[Unreadable error detail]'
  }
}

// FEAT-64a941a2ce224e7b8b02544551ff87ec
export function installSessionErrorReport(win = window, doc = document) {
  const started = new Date().toISOString()
  const sessionId = `${started}-${Math.random().toString(36).slice(2)}`
  const errors = []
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

  function record(kind, details) {
    const message = details.map(describe).join(' ').slice(0, MAX_MESSAGE_LENGTH)
    if (errors.at(-1)?.message === message && errors.at(-1)?.kind === kind) {
      errors.at(-1).count++
    } else {
      errors.push({ time: new Date().toISOString(), kind, message, count: 1 })
      if (errors.length > MAX_ERRORS) errors.shift()
    }
    void openDatabase().then(db => {
      const store = db.transaction('reports', 'readwrite').objectStore('reports')
      const latest = store.get('latest')
      latest.onsuccess = () => {
        if (latest.result && latest.result.sessionId !== sessionId) store.put(latest.result, 'previous')
        store.put({ sessionId, started, version: APP_VERSION, errors }, 'latest')
      }
    }).catch(() => {})
  }

  const originalError = win.console.error
  win.console.error = function(...args) {
    originalError.apply(this, args)
    record('console.error', args)
  }
  win.addEventListener('error', event => {
    const source = event.target?.currentSrc || event.target?.src || event.target?.href
    record('error', [event.error || event.message || (source ? `Failed to load ${source}` : 'Resource error')])
  }, true)
  win.addEventListener('unhandledrejection', event => record('unhandledrejection', [event.reason]))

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
    let reports
    try {
      reports = await getReports()
    } catch {
      reports = errors.length ? [{ started, version: APP_VERSION, errors }] : []
    }
    report.value = reports.map(entry => [
      `Game v${entry.version} · ${entry.started}`,
      ...entry.errors.map(error => `[${error.time}] ${error.kind}${error.count > 1 ? ` (×${error.count})` : ''} ${error.message}`)
    ].join('\n')).join('\n\n') || 'No browser errors recorded.'
  })
}

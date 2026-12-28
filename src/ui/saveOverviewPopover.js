import { compressedSaveBytes, formatSaveBytes, saveOverviewRows, summarizeSave } from './saveOverview.js'

let panel
let current
let listenersBound = false
const PANEL_ID = 'save-overview-popover'

function getPanel() {
  if (panel?.isConnected) return panel
  panel = document.createElement('div')
  panel.id = PANEL_ID
  panel.className = 'save-overview-popover'
  panel.setAttribute('role', 'tooltip')
  panel.setAttribute('aria-live', 'polite')
  panel.hidden = true
  document.body.appendChild(panel)
  if (!listenersBound) {
    listenersBound = true
    document.addEventListener('pointerdown', event => {
      if (current && !current.label.contains(event.target) && !current.button.contains(event.target)) hideSaveOverview()
    })
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && current) hideSaveOverview()
    })
    window.addEventListener('resize', positionPanel)
    document.addEventListener('scroll', positionPanel, true)
  }
  return panel
}

function positionPanel() {
  if (!current || !panel || panel.hidden) return
  if (!current.label.isConnected || !current.label.getClientRects().length) {
    hideSaveOverview()
    return
  }
  const rect = current.row.getBoundingClientRect()
  const width = panel.offsetWidth
  const height = panel.offsetHeight
  const margin = 8
  const right = rect.right + margin
  const left = rect.left - width - margin
  const fitsRight = right + width <= window.innerWidth - margin
  const fitsLeft = left >= margin
  const top = fitsRight || fitsLeft
    ? rect.top
    : rect.bottom + height + margin <= window.innerHeight ? rect.bottom + margin : rect.top - height - margin
  panel.style.left = `${Math.max(margin, Math.min(window.innerWidth - width - margin, fitsRight ? right : fitsLeft ? left : rect.left))}px`
  panel.style.top = `${Math.max(margin, Math.min(window.innerHeight - height - margin, top))}px`
}

export function hideSaveOverview() {
  if (current) {
    current.pinned = false
    current.label.removeAttribute('aria-describedby')
    current.button.removeAttribute('aria-describedby')
    current.button.setAttribute('aria-expanded', 'false')
  }
  current = null
  if (panel) panel.hidden = true
}

function showRows(entry, rows) {
  if (current !== entry) return
  panel.replaceChildren()
  const heading = document.createElement('strong')
  heading.className = 'save-overview-popover__title'
  heading.textContent = entry.save.label
  panel.appendChild(heading)
  if (entry.save.description) {
    const description = document.createElement('p')
    description.textContent = entry.save.description
    panel.appendChild(description)
  }
  const list = document.createElement('dl')
  for (const [name, value] of rows) {
    const term = document.createElement('dt')
    term.textContent = name
    const description = document.createElement('dd')
    description.textContent = value
    list.append(term, description)
  }
  panel.appendChild(list)
  positionPanel()
}

function show(entry) {
  if (current !== entry) {
    hideSaveOverview()
    current = entry
  }
  getPanel().hidden = false
  entry.label.setAttribute('aria-describedby', PANEL_ID)
  entry.button.setAttribute('aria-describedby', PANEL_ID)
  entry.button.setAttribute('aria-expanded', 'true')
  if (entry.rows) showRows(entry, entry.rows)
  else {
    panel.textContent = 'Loading save details…'
    positionPanel()
  }
  // One lazily scheduled read per list row, reused by hover, keyboard and touch.
  entry.promise ||= new Promise(resolve => setTimeout(resolve, 0)).then(async() => {
    try {
      const raw = entry.readSnapshot()
      const summary = summarizeSave(raw)
      entry.rows = saveOverviewRows(summary, entry.save.sizeBytes, entry.save.builtin)
      if (entry.readStoredSize) entry.rows[0][1] = 'Calculating…'
      if (!entry.save.builtin) entry.rows.push(['Storage free (estimate)', formatSaveBytes(entry.freeBytes, false)])
      if (!entry.save.builtin && entry.compressed) entry.rows.push(['CFBZ download size', 'Calculating…'])
      showRows(entry, entry.rows)
      const refreshStoredSize = entry.readStoredSize?.().then(size => {
        entry.rows[0][1] = formatSaveBytes(size)
        showRows(entry, entry.rows)
      }).catch(() => {
        entry.rows[0][1] = 'Unavailable'
        showRows(entry, entry.rows)
      })
      const refreshDownloadSize = !entry.save.builtin && entry.compressed
        ? compressedSaveBytes(raw).then(size => {
          entry.rows[entry.rows.length - 1][1] = size === null ? 'Unavailable' : formatSaveBytes(size)
          showRows(entry, entry.rows)
        })
        : null
      await Promise.all([refreshStoredSize, refreshDownloadSize])
    } catch {
      entry.rows = [
        [entry.save.builtin ? 'Bundled file size' : 'Stored snapshot size', formatSaveBytes(entry.save.sizeBytes)],
        ['Details', 'Unavailable for this save']
      ]
      showRows(entry, entry.rows)
    }
  })
}

export function attachSaveOverview({ row, label, button, save, readSnapshot, readStoredSize, compressed, freeBytes }) {
  const entry = { row, label, button, save, readSnapshot, readStoredSize, compressed, freeBytes, pinned: false }
  const hover = event => {
    if (event.pointerType !== 'touch') {
      entry.pinned = false
      show(entry)
    }
  }
  const leave = () => {
    if (current === entry && !entry.pinned && document.activeElement !== label && document.activeElement !== button) hideSaveOverview()
  }
  const blur = event => {
    if (current === entry && !entry.pinned && event.relatedTarget !== label && event.relatedTarget !== button) hideSaveOverview()
  }
  for (const element of [label, button]) {
    element.addEventListener('pointerenter', hover)
    element.addEventListener('pointerleave', leave)
    element.addEventListener('focus', () => show(entry))
    element.addEventListener('blur', blur)
  }
  button.addEventListener('click', event => {
    event.stopPropagation()
    if (current === entry && entry.pinned) {
      entry.pinned = false
      hideSaveOverview()
    } else {
      entry.pinned = true
      show(entry)
    }
  })
}

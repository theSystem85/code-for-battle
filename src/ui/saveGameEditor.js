import { invalidateResumableSaveBinding, resumableFeatureEnabled } from '../network/resumableGameRuntime.js'
import { clearSavedMultiplayerRoster } from '../network/savedMultiplayerRoster.js'
import { buildEditedSave, editableSaveState, exportSaveEditorBlob, parseSaveEditorSource, readSaveEditorFile } from './saveEditorFormat.js'
import { formatSaveBytes } from './saveOverview.js'
import { getStoredEntries, getStoredItem, getStoredItemSize, setStoredItem, verifyStoredItemPersisted } from '../storage/indexedDbStorage.js'

const SAVE_PREFIX = 'rts_save_'

export function initSaveGameEditor({ onSaved } = {}) {
  const modal = document.getElementById('saveGameEditorModal')
  const openButton = document.getElementById('openSaveGameEditorBtn')
  if (!modal || !openButton) return
  const select = modal.querySelector('#saveEditorSaveSelect')
  const labelInput = modal.querySelector('#saveEditorLabel')
  const jsonEditor = modal.querySelector('#saveEditorJson')
  const tableEditor = modal.querySelector('#saveEditorTables')
  const preview = modal.querySelector('#saveEditorPreview')
  const metrics = modal.querySelector('#saveEditorMetrics')
  const saveNewButton = modal.querySelector('#saveEditorSaveNew')
  const overwriteButton = modal.querySelector('#saveEditorOverwrite')
  const importButton = modal.querySelector('#saveEditorImport')
  const fileInput = modal.querySelector('#saveEditorFile')
  const exportJson = modal.querySelector('#saveEditorExportJson')
  const exportCompressed = modal.querySelector('#saveEditorExportCompressed')
  const status = modal.querySelector('#saveEditorStatus')
  let sourceKey = null
  let source = null
  let editableState = null
  let busy = false

  const setStatus = (message = '', error = false) => {
    status.textContent = message
    status.classList.toggle('save-game-editor-modal__status--error', error)
  }

  const syncButtons = () => {
    select.disabled = busy
    importButton.disabled = busy
    saveNewButton.disabled = busy || !source
    overwriteButton.disabled = busy || !sourceKey
    exportJson.disabled = busy || !source
    exportCompressed.disabled = busy || !source
  }

  const populate = () => {
    select.innerHTML = '<option value="">Select a save game</option>'
    for (const [key] of getStoredEntries(SAVE_PREFIX)) {
      if (key === 'rts_save_export_format') continue
      const option = document.createElement('option')
      option.value = key
      option.textContent = key.slice(SAVE_PREFIX.length)
      select.appendChild(option)
    }
  }

  const openSource = (parsed, key, size, sourceName) => {
    // All validation is complete before replacing the current draft.
    const nextEditable = editableSaveState(parsed.state)
    const nextJson = JSON.stringify(nextEditable, null, 2)
    source = parsed
    sourceKey = key
    editableState = nextEditable
    labelInput.value = parsed.document.label || 'Edited Save'
    jsonEditor.value = nextJson
    jsonEditor.setCustomValidity('')
    modal.querySelector('[data-save-editor-tab="json"]')?.click()
    metrics.textContent = `${sourceName} · ${formatSaveBytes(size)}`
    setStatus('')
    syncButtons()
  }

  const loadSelected = () => {
    const key = select.value
    if (!key) return
    try {
      const raw = getStoredItem(key)
      if (!raw) throw new Error('Save not available')
      openSource(parseSaveEditorSource(raw), key, getStoredItemSize(key), 'Browser storage')
    } catch (error) {
      select.value = sourceKey || ''
      setStatus(`Could not open save: ${error.message}`, true)
    }
  }

  importButton.addEventListener('click', () => fileInput.click())
  fileInput.addEventListener('change', async() => {
    const file = fileInput.files?.[0]
    fileInput.value = ''
    if (!file || busy) return
    busy = true
    syncButtons()
    setStatus('Reading save file…')
    try {
      openSource(await readSaveEditorFile(file), null, file.size, file.name)
      select.value = ''
      setStatus('File opened as an editable draft. The original and current game are unchanged.')
    } catch (error) {
      setStatus(`Could not import save: ${error.message}`, true)
    } finally {
      busy = false
      syncButtons()
    }
  })

  const closeEditor = () => {
    modal.classList.remove('config-modal--open')
    modal.setAttribute('aria-hidden', 'true')
    document.body.classList.remove('save-game-editor-open')
  }

  openButton.addEventListener('click', () => {
    populate()
    select.value = sourceKey || ''
    syncButtons()
    modal.classList.add('config-modal--open')
    modal.setAttribute('aria-hidden', 'false')
    document.body.classList.add('save-game-editor-open')
    select.focus()
  })
  select.addEventListener('change', loadSelected)
  modal.querySelector('#saveEditorClose').addEventListener('click', closeEditor)
  modal.addEventListener('click', event => { if (event.target === modal) closeEditor() })
  modal.addEventListener('keydown', event => { if (event.key === 'Escape') closeEditor() })
  modal.querySelectorAll('[data-save-editor-tab]').forEach(button => button.addEventListener('click', () => {
    if (button.dataset.saveEditorTab !== 'json' && (!source || !syncJson())) return
    modal.querySelectorAll('[data-save-editor-tab]').forEach(tab => {
      const active = tab === button
      tab.classList.toggle('config-modal__tab--active', active)
      tab.setAttribute('aria-selected', String(active))
    })
    modal.querySelectorAll('[data-save-editor-panel]').forEach(panel => { panel.hidden = panel.dataset.saveEditorPanel !== button.dataset.saveEditorTab })
    modal.querySelectorAll('[data-save-editor-panel]').forEach(panel => panel.classList.toggle('config-modal__content--active', !panel.hidden))
    if (button.dataset.saveEditorTab === 'tables') renderTables(tableEditor, editableState)
    if (button.dataset.saveEditorTab === 'preview') preview.textContent = buildStrategicPreview(editableState)
  }))
  tableEditor.addEventListener('change', event => applyTableEdit(event.target, editableState, jsonEditor))

  const syncJson = () => {
    try {
      const parsed = JSON.parse(jsonEditor.value)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('JSON must be an object')
      editableState = parsed
      jsonEditor.setCustomValidity('')
      return true
    } catch {
      jsonEditor.setCustomValidity('Invalid JSON')
      jsonEditor.reportValidity()
      setStatus('Invalid JSON. Correct it before saving or exporting.', true)
      return false
    }
  }

  const makeDocument = () => {
    if (!source || !syncJson()) return null
    const label = labelInput.value.trim() || 'Edited Save'
    try {
      return buildEditedSave(source, editableState, label)
    } catch (error) {
      setStatus(`Invalid save state: ${error.message}`, true)
      return null
    }
  }

  const save = async overwrite => {
    if (busy || (overwrite && !sourceKey)) return
    const saveDocument = makeDocument()
    if (!saveDocument) return
    const targetKey = overwrite ? sourceKey : `${SAVE_PREFIX}${saveDocument.label}`
    if (overwrite && !window.confirm(`Override ${sourceKey.slice(SAVE_PREFIX.length)}? This cannot be undone.`)) return
    if (!overwrite && getStoredItem(targetKey) && !window.confirm(`A save named ${saveDocument.label} exists. Override it?`)) return
    busy = true
    syncButtons()
    try {
      clearSavedMultiplayerRoster(targetKey)
      if (resumableFeatureEnabled()) await invalidateResumableSaveBinding(targetKey)
      // The storage adapter compresses the complete JSON without discarding
      // any legacy map fields or opaque data.
      setStoredItem(targetKey, JSON.stringify(saveDocument))
      if (!await verifyStoredItemPersisted(targetKey)) throw new Error('Storage write not confirmed')
      onSaved?.()
      populate()
      select.value = targetKey
      loadSelected()
      setStatus('Edited save stored successfully.')
    } catch (error) {
      setStatus(`Could not store save: ${error.message}`, true)
    } finally {
      busy = false
      syncButtons()
    }
  }

  const download = async format => {
    if (busy) return
    const saveDocument = makeDocument()
    if (!saveDocument) return
    busy = true
    syncButtons()
    try {
      const blob = await exportSaveEditorBlob(saveDocument, format)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${saveDocument.label.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'edited-save'}.${format}`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      setStatus(`Exported ${format.toUpperCase()} · ${formatSaveBytes(blob.size)}`)
    } catch (error) {
      setStatus(`Could not export save: ${error.message}`, true)
    } finally {
      busy = false
      syncButtons()
    }
  }
  syncButtons()
  saveNewButton.addEventListener('click', () => save(false))
  overwriteButton.addEventListener('click', () => save(true))
  exportJson.addEventListener('click', () => download('json'))
  exportCompressed.addEventListener('click', () => download('cfbz'))
}

function renderTables(container, state) {
  container.innerHTML = '<p class="save-game-editor-modal__table-note">Map data is read-only and intentionally excluded.</p>'
  const sections = [['gameState', [state.gameState || {}]]]
  Object.entries(state).forEach(([name, value]) => {
    if (name !== 'gameState' && Array.isArray(value) && value.every(item => item && typeof item === 'object')) sections.push([name, value])
  })
  for (const [name, rows] of sections) {
    const columns = [...new Set(rows.flatMap(row => Object.keys(row)))]
    const heading = document.createElement('h4')
    heading.className = 'config-modal__section-title'
    heading.textContent = name
    container.appendChild(heading)
    const table = document.createElement('table')
    table.innerHTML = `<thead><tr>${columns.map(column => `<th>${escapeHtml(column)}</th>`).join('')}</tr></thead><tbody>${rows.map((row, rowIndex) => `<tr>${columns.map(column => `<td><input data-collection="${escapeHtml(name)}" data-row="${rowIndex}" data-key="${escapeHtml(column)}" value="${escapeHtml(formatEditorValue(row[column]))}"></td>`).join('')}</tr>`).join('')}</tbody>`
    container.appendChild(table)
  }
}

function applyTableEdit(input, state, jsonEditor) {
  if (!input.matches('input[data-collection]')) return
  const collection = input.dataset.collection
  const target = collection === 'gameState' ? state.gameState : state[collection]?.[Number(input.dataset.row)]
  if (!target) return
  target[input.dataset.key] = parseEditorValue(input.value)
  jsonEditor.value = JSON.stringify(state, null, 2)
}

function buildStrategicPreview(state) {
  const game = state.gameState || {}
  const lines = ['STRATEGIC1|time|money|player|players', `R|${game.gameTime || 0}|${game.money || 0}|${game.humanPlayer || ''}|${game.playerCount || 0}`]
  for (const name of ['units', 'buildings', 'unitWrecks', 'mines', 'waterMines']) {
    const rows = state[name] || []
    lines.push(`S|${name}|type|owner|id|x|y|health|target|path`)
    rows.forEach(row => lines.push(`R|${row.type || row.unitType || ''}|${row.owner || ''}|${row.id || ''}|${row.x ?? row.tileX ?? ''}|${row.y ?? row.tileY ?? ''}|${row.health ?? ''}|${row.targetId || row.attackTargetId || ''}|${formatEditorValue(row.path || row.userPath || '')}`))
  }
  return lines.join('\n')
}

function formatEditorValue(value) {
  return value && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')
}

function parseEditorValue(value) {
  if (value === '') return null
  if (value === 'true') return true
  if (value === 'false') return false
  if (!Number.isNaN(Number(value))) return Number(value)
  if (value.startsWith('{') || value.startsWith('[')) {
    try { return JSON.parse(value) } catch { return value }
  }
  return value
}

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

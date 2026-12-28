import { gzip } from 'pako'
import { maxRaw, packFile, readSaveText, wrapGzip } from '../saveEnvelope.js'
import { decodeSaveObject, isCompactSave } from '../saveFormat.js'
import { validateSaveState } from '../saveValidation.js'

export const EDITOR_PROTECTED_MAP_KEYS = ['mapTileState', 'mapGridTypes', 'orePositions']

export function parseSaveEditorSource(raw) {
  const value = typeof raw === 'string' && !isCompactSave(raw) ? JSON.parse(raw) : raw
  // Accept ordinary save wrappers as well as an explicitly exported state JSON.
  const input = value?.gameState && !Object.hasOwn(value, 'state') ? { state: value } : value
  const document = decodeSaveObject(input)
  const state = validateSaveState(document.state)
  return { document, state }
}

export function editableSaveState(state) {
  return Object.fromEntries(Object.entries(state).filter(([key]) => !EDITOR_PROTECTED_MAP_KEYS.includes(key)))
}

export function buildEditedSave(source, editable, label, time = Date.now()) {
  if (!editable || typeof editable !== 'object' || Array.isArray(editable)) throw new Error('JSON must be a save state object')
  const state = editableSaveState(editable)
  // The actual source map (including legacy fields) is retained byte-for-
  // value. An injected map key in the editable text cannot alter it.
  for (const key of EDITOR_PROTECTED_MAP_KEYS) {
    if (Object.hasOwn(source.state, key)) state[key] = source.state[key]
  }
  validateSaveState(state)
  const result = { ...source.document, label, time, state: JSON.stringify(state) }
  if (new Blob([JSON.stringify(result)]).size > maxRaw) throw new RangeError('Save exceeds the size limit')
  return result
}

export async function readSaveEditorFile(file) {
  return parseSaveEditorSource(await readSaveText(file))
}

export async function exportSaveEditorBlob(document, format) {
  const payload = JSON.stringify(document, null, format === 'json' ? 2 : undefined)
  const blob = new Blob([payload], { type: 'application/json' })
  if (!blob.size || blob.size > maxRaw) throw new RangeError('Save exceeds the size limit')
  if (format === 'json') return blob
  if (format !== 'cfbz') throw new Error('Unknown save export format')
  if (typeof globalThis.CompressionStream === 'function' && blob.stream) {
    try {
      return await packFile(blob)
    } catch { /* Older browsers use the same validated envelope with pako. */ }
  }
  const bytes = new TextEncoder().encode(payload)
  return new Blob([wrapGzip(gzip(bytes), bytes.byteLength)], { type: 'application/octet-stream' })
}

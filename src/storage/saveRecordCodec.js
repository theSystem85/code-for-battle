import { gzip } from 'pako'
import { decodeText, maxRaw, packFile, unpackBytes, wrapGzip } from '../saveEnvelope.js'

// A rollback may disable new compressed writes while retaining the reader so
// every existing compressed record remains accessible.
const BROWSER_SAVE_COMPRESSION_ENABLED = true
const fallbackPrefix = 'CFBZ1:'
const minCompressBytes = 1024
const maxEnvelopeTextLength = Math.ceil((maxRaw + 1024 * 1024) * 4 / 3) + fallbackPrefix.length + 4

export function isSaveRecord(key) {
  return typeof key === 'string' && ((key.startsWith('rts_save_') && key !== 'rts_save_export_format') || key.startsWith('rts_replay_'))
}

export function recordPayloadSize(value) {
  if (typeof value === 'string') return new Blob([value]).size
  if (value instanceof Uint8Array) return value.byteLength
  if (value instanceof ArrayBuffer) return value.byteLength
  return 0
}

function rawBytes(key, value) {
  if (!BROWSER_SAVE_COMPRESSION_ENABLED || !isSaveRecord(key) || value.length < minCompressBytes || value.length > maxRaw) return null
  const bytes = new TextEncoder().encode(value)
  // TextEncoder replaces lone UTF-16 surrogates. Leave such legacy records
  // alone rather than changing opaque user data during compression.
  if (bytes.length > maxRaw || decodeText(bytes) !== value) return null
  return bytes
}

function gzipEnvelope(bytes) {
  return wrapGzip(gzip(bytes), bytes.byteLength)
}

export async function encodeIndexedDbRecord(key, value) {
  try {
    const bytes = rawBytes(key, value)
    if (!bytes) return value
    let envelope
    if (typeof globalThis.CompressionStream === 'function') {
      try {
        envelope = new Uint8Array(await (await packFile(new Blob([bytes]))).arrayBuffer())
      } catch {
        envelope = gzipEnvelope(bytes)
      }
    } else {
      envelope = gzipEnvelope(bytes)
    }
    return envelope.byteLength < bytes.byteLength ? envelope : value
  } catch {
    // An encoding failure must never remove or replace a healthy record
    // with invalid bytes. Store the original data instead.
    return value
  }
}

function toBase64(bytes) {
  // Avoid spreading a large payload as a single JS argument list.
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384))
  }
  return globalThis.btoa(binary)
}

export function encodeLegacyRecord(key, value) {
  try {
    const bytes = rawBytes(key, value)
    if (!bytes) return value
    const encoded = fallbackPrefix + toBase64(gzipEnvelope(bytes))
    // localStorage stores strings. Compare encoded overhead too, and only
    // replace a legacy record when the new payload is smaller.
    return encoded.length < value.length ? encoded : value
  } catch {
    return value
  }
}

export function decodeStoredRecord(key, value) {
  if (isSaveRecord(key)) {
    if (value instanceof Uint8Array || value instanceof ArrayBuffer) {
      return decodeText(unpackBytes(value instanceof Uint8Array ? value : new Uint8Array(value)))
    }
    if (typeof value === 'string' && value.startsWith(fallbackPrefix)) {
      if (value.length > maxEnvelopeTextLength) throw new RangeError('Stored envelope exceeds size limit')
      const binary = globalThis.atob(value.slice(fallbackPrefix.length))
      return decodeText(unpackBytes(Uint8Array.from(binary, char => char.charCodeAt(0))))
    }
  }
  // Existing browser stores contain strings. Keep their value unchanged.
  return String(value ?? '')
}

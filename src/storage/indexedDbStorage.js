import { withTimeout } from '../utils/assetLoading.js'
import { isGraphicsTunerFrame } from '../benchmark/graphicsTunerFrame.js'
import { decodeStoredRecord, encodeIndexedDbRecord, encodeLegacyRecord, isSaveRecord, recordPayloadSize } from './saveRecordCodec.js'
const DB_NAME = 'code-for-battle-storage'
const DB_VERSION = 1
const STORE_NAME = 'keyValue'
const LEGACY_MIGRATION_FLAG_KEY = 'rts_indexeddb_migrated_from_local_storage'

const cache = new Map()
const pendingWrites = new Set()
const keyWrites = new Map()
const persistedSizes = new Map()
const unreadableKeys = new Set()
const initializationMutations = new Set()
const temporaryStorage = isGraphicsTunerFrame()

let databasePromise = null
let initialized = false
let initializePromise = null
let hydrationAbandoned = false
let lifecycleFlushListenersAttached = false

function getLogger() {
  return globalThis.window?.logger || console
}

function getLegacyStorage() {
  if (temporaryStorage) return null
  try {
    return globalThis.window?.['local' + 'Storage'] || globalThis['local' + 'Storage'] || null
  } catch {
    return null
  }
}

function getLegacyStorageRawValue(key) {
  const legacyStorage = getLegacyStorage()
  if (!legacyStorage) return null

  try {
    return legacyStorage.getItem(key)
  } catch {
    return null
  }
}

function mirrorFallbackWriteToLegacyStorage(key, value) {
  if (supportsIndexedDb()) return
  const legacyStorage = getLegacyStorage()
  if (!legacyStorage) return

  const encoded = encodeLegacyRecord(key, String(value))
  legacyStorage.setItem(key, encoded)
  persistedSizes.set(key, recordPayloadSize(encoded))
}

function mirrorFallbackRemoveFromLegacyStorage(key) {
  const legacyStorage = getLegacyStorage()
  if (!legacyStorage) return

  // Explicit deletion must remove any migrated legacy copy as well, or a
  // later read would resurrect it after the IndexedDB delete.
  try {
    legacyStorage.removeItem(key)
  } catch (error) {
    // When IndexedDB exists the authoritative deletion can still proceed
    // even if an old fallback store is no longer accessible.
    if (!supportsIndexedDb()) throw error
  }
}

function supportsIndexedDb() {
  return !temporaryStorage && typeof globalThis.indexedDB?.open === 'function'
}

function openDatabase() {
  if (!supportsIndexedDb()) {
    return Promise.resolve(null)
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION)

      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' })
        }
      }

      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
      request.onblocked = () => {
        getLogger().warn?.('IndexedDB storage upgrade is blocked by another open tab.')
      }
    }).catch(error => {
      databasePromise = null
      getLogger().warn?.('Failed to open IndexedDB storage:', error)
      return null
    })
  }

  return databasePromise
}

function runStoreOperation(mode, operation) {
  return openDatabase().then(db => {
    if (!db) return null

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode)
      const store = transaction.objectStore(STORE_NAME)
      const result = operation(store)

      transaction.oncomplete = () => resolve(result)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  })
}

function rememberRecord(key, value) {
  try {
    const decoded = decodeStoredRecord(key, value)
    cache.set(key, decoded)
    persistedSizes.set(key, recordPayloadSize(value))
    unreadableKeys.delete(key)
    return decoded
  } catch (error) {
    // Preserve the damaged durable entry. Do not silently restore a stale
    // legacy copy under the same name or treat bad bytes as valid text.
    unreadableKeys.add(key)
    getLogger().warn?.('Failed to decode browser storage record:', key, error)
    return null
  }
}

async function loadIndexedDbCache() {
  await runStoreOperation('readonly', store => {
    const request = store.getAll()
    request.onsuccess = () => {
      if (hydrationAbandoned) return
      ;(request.result || []).forEach(entry => {
        if (entry?.key && !initializationMutations.has(entry.key)) rememberRecord(entry.key, entry.value)
      })
    }
  })
}

function queueKeyWrite(key, operation) {
  const previous = keyWrites.get(key) || Promise.resolve()
  const write = previous.then(operation).catch(error => {
    getLogger().warn?.('Failed to update IndexedDB storage record:', key, error)
  })
  keyWrites.set(key, write)
  pendingWrites.add(write)
  void write.finally(() => {
    pendingWrites.delete(write)
    if (keyWrites.get(key) === write) keyWrites.delete(key)
  })
  return write
}

function persistValue(key, value) {
  if (!supportsIndexedDb()) return Promise.resolve()
  return queueKeyWrite(key, async() => {
  // Named saves compress asynchronously. Commit the exact text first so an
  // immediate reload still restores the game even if compression is pending.
    if (isSaveRecord(key)) {
      const durablePlain = await runStoreOperation('readwrite', store => {
        store.put({ key, value })
        return true
      })
      if (durablePlain) persistedSizes.set(key, recordPayloadSize(value))
    }

    const encoded = await encodeIndexedDbRecord(key, value)
    if (!isSaveRecord(key) || encoded !== value) {
      // A single readwrite transaction atomically replaces the whole record.
      // If compression or the transaction fails, no partial record is written.
      const committed = await runStoreOperation('readwrite', store => {
        store.put({ key, value: encoded })
        return true
      })
      if (committed) persistedSizes.set(key, recordPayloadSize(encoded))
    }
  })
}

function deleteValue(key) {
  if (!supportsIndexedDb()) return Promise.resolve()
  return queueKeyWrite(key, async() => {
    const committed = await runStoreOperation('readwrite', store => {
      store.delete(key)
      return true
    })
    if (committed) persistedSizes.delete(key)
  })
}

async function migrateLegacyStorage() {
  const legacyStorage = getLegacyStorage()
  if (!legacyStorage || cache.has(LEGACY_MIGRATION_FLAG_KEY)) {
    return
  }

  const migratedEntries = []
  try {
    for (let index = 0; index < legacyStorage.length; index += 1) {
      const key = legacyStorage.key(index)
      if (!key || cache.has(key) || unreadableKeys.has(key) || initializationMutations.has(key)) continue
      const value = legacyStorage.getItem(key)
      if (value === null) continue
      if (rememberRecord(key, value) !== null) migratedEntries.push([key, value])
    }
  } catch (error) {
    getLogger().warn?.('Failed to read legacy browser storage for IndexedDB migration:', error)
  }

  cache.set(LEGACY_MIGRATION_FLAG_KEY, 'true')
  migratedEntries.push([LEGACY_MIGRATION_FLAG_KEY, 'true'])

  if (!supportsIndexedDb()) {
    return
  }

  try {
    await runStoreOperation('readwrite', store => {
      migratedEntries.forEach(([key, value]) => {
        if (!initializationMutations.has(key)) store.put({ key, value })
      })
    })
  } catch (error) {
    getLogger().warn?.('Failed to migrate legacy browser storage to IndexedDB:', error)
  }
}

export function initializeGameStorage() {
  if (initialized) {
    return Promise.resolve()
  }

  if (!initializePromise) {
    initializePromise = (async() => {
      try {
        await withTimeout(loadIndexedDbCache(), 3000, 'Stored settings')
        await withTimeout(migrateLegacyStorage(), 3000, 'Settings migration')
      } catch (error) {
        hydrationAbandoned = true
        getLogger().warn?.('Using default settings because storage is unavailable', error)
      }
      initialized = true
      initializationMutations.clear()
      initBrowserStorageLifecycleFlush()
    })()
  }

  return initializePromise
}

export function isGameStorageReady() {
  return initialized
}

export function isGameStorageAvailable() {
  return supportsIndexedDb() || cache.size >= 0
}

export function persistsToIndexedDb() {
  return supportsIndexedDb()
}

export function getStoredItem(key) {
  if (cache.has(key)) {
    return cache.get(key)
  }

  if (unreadableKeys.has(key)) return null

  const legacyValue = getLegacyStorageRawValue(key)
  if (legacyValue !== null) {
    const decoded = rememberRecord(key, legacyValue)
    if (decoded !== null) void persistValue(key, decoded)
    return decoded
  }

  return null
}

export function hasStoredItem(key) {
  return getStoredItem(key) !== null
}

export function setStoredItem(key, value) {
  const stringValue = String(value)
  // localStorage writes remain synchronous and may throw on quota failure,
  // so do not update the in-memory cache until that write succeeded.
  mirrorFallbackWriteToLegacyStorage(key, stringValue)
  if (!initialized) initializationMutations.add(key)
  unreadableKeys.delete(key)
  cache.set(key, stringValue)
  void persistValue(key, stringValue)
}

export function removeStoredItem(key) {
  mirrorFallbackRemoveFromLegacyStorage(key)
  if (!initialized) initializationMutations.add(key)
  cache.delete(key)
  if (!supportsIndexedDb()) persistedSizes.delete(key)
  unreadableKeys.delete(key)
  void deleteValue(key)
}

export function getStoredKeys(prefix = '') {
  const keys = new Set(cache.keys())
  const legacyStorage = getLegacyStorage()
  if (legacyStorage) {
    try {
      for (let index = 0; index < legacyStorage.length; index += 1) {
        const key = legacyStorage.key(index)
        if (key) keys.add(key)
      }
    } catch {
      // The cache remains authoritative when legacy enumeration fails.
    }
  }
  return Array.from(keys).filter(key => key.startsWith(prefix))
}

// Latest committed serialized payload bytes, excluding IndexedDB implementation overhead.
// If a new key has no committed record yet, report its current raw cache size.
export function getStoredItemSize(key) {
  if (persistedSizes.has(key)) return persistedSizes.get(key)
  // A new synchronous cache value remains immediately visible while its
  // asynchronous durable compression/write is pending.
  return recordPayloadSize(getStoredItem(key))
}

export function getStoredEntries(prefix = '') {
  return getStoredKeys(prefix).map(key => [key, getStoredItem(key)])
}

// Live update reloads must verify durable data rather than only the memory cache.
export async function verifyStoredItemPersisted(key) {
  await flushGameStorageWrites()
  const expected = cache.get(key)
  if (expected == null) return false
  try {
    if (!supportsIndexedDb()) {
      const raw = getLegacyStorageRawValue(key)
      return raw !== null && decodeStoredRecord(key, raw) === expected
    }
    const request = await runStoreOperation('readonly', store => store.get(key))
    return Boolean(request?.result && decodeStoredRecord(key, request.result.value) === expected)
  } catch {
    return false
  }
}

export async function flushGameStorageWrites() {
  await Promise.allSettled(Array.from(pendingWrites))
}

export function waitForStoredItemWrite(key) {
  return keyWrites.get(key) || Promise.resolve()
}

export function hasPendingStorageWrites() {
  return pendingWrites.size > 0
}

export function initBrowserStorageLifecycleFlush() {
  if (lifecycleFlushListenersAttached) return
  lifecycleFlushListenersAttached = true

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flushGameStorageWrites()
    })
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      void flushGameStorageWrites()
    })
    window.addEventListener('beforeunload', () => {
      void flushGameStorageWrites()
    })
  }
}

export function resetGameStorageForTests(entries = {}) {
  hydrationAbandoned = false
  cache.clear()
  persistedSizes.clear()
  unreadableKeys.clear()
  initializationMutations.clear()
  Object.entries(entries).forEach(([key, value]) => {
    cache.set(key, String(value))
  })
  initialized = true
  initializePromise = Promise.resolve()
}

void initializeGameStorage()

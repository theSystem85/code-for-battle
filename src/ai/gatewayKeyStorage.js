// Dedicated browser-origin store. Never part of game settings, saves or exports.
const DATABASE = 'cfb-private-gateway-key'
const STORE = 'credentials'
const RECORD = 'gateway'
const TIMEOUT_MS = 2500

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('IndexedDB unavailable')); return }
    let expired = false
    const timer = setTimeout(() => { expired = true; reject(new Error('IndexedDB unavailable')) }, TIMEOUT_MS)
    const request = globalThis.indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE) }
    request.onerror = () => { clearTimeout(timer); reject(new Error('IndexedDB unavailable')) }
    request.onsuccess = () => {
      clearTimeout(timer)
      if (expired) request.result.close()
      else resolve(request.result)
    }
  })
}

async function transact(mode, operation) {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const request = operation(tx.objectStore(STORE))
      const timer = setTimeout(() => { try { tx.abort() } catch { /* already settled */ } }, TIMEOUT_MS)
      tx.oncomplete = () => { clearTimeout(timer); resolve(request.result) }
      tx.onabort = tx.onerror = () => { clearTimeout(timer); reject(new Error('Gateway key storage unavailable')) }
    })
  } finally { db.close() }
}

export async function readRememberedGatewayKey() {
  const value = await transact('readonly', store => store.get(RECORD))
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : ''
}

export async function writeRememberedGatewayKey(value) {
  if (typeof value !== 'string' || (value !== '' && !/^[a-f0-9]{64}$/.test(value))) throw new Error('Invalid gateway credential')
  await transact('readwrite', store => value ? store.put(value, RECORD) : store.delete(RECORD))
}

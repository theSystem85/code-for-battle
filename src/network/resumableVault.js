// Separate application-origin private credential store for prospective secure
// multiplayer sessions. No credential passes through the save serialization or
// common storage cache. Non-extractable AES-GCM keys protect stored envelopes;
// this is not protection against arbitrary JavaScript from the same origin.
const LOCATOR = /^[a-f0-9]{48}$/
const CAPABILITY = /^[a-f0-9]{64}$/
const PARTY = /^player[1-4]$/
const WORLD = /^[a-f0-9]{64}$/
const valid = (pattern, value) => typeof value === 'string' && pattern.test(value)
const validTime = value => Number.isSafeInteger(value) && value > 0
const encoder = new TextEncoder()
const decoder = new globalThis.TextDecoder()
const DB_NAME = 'cfb-resumable-session-v1'
const STORE_NAME = 'sealed-records'
const KEY_ID = 'key:v1'

function openRecordStore(indexedDB) {
  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Private session storage unavailable'))
    request.onblocked = () => reject(new Error('Private session storage blocked'))
  })
  async function operation(mode, callback) {
    const db = await database
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode)
      const store = tx.objectStore(STORE_NAME)
      let result
      const finish = value => { result = value }
      tx.oncomplete = () => resolve(result)
      tx.onerror = tx.onabort = () => reject(new Error('Private session storage operation failed'))
      try { callback(store, finish) } catch { tx.abort() }
    })
  }
  return {
    ensureKey(candidate) {
      // A single readwrite transaction prevents two first-use tabs from
      // replacing one another's key and losing previously sealed credentials.
      return operation('readwrite', (store, finish) => {
        const existing = store.get(KEY_ID)
        existing.onsuccess = () => {
          if (existing.result) finish(existing.result)
          else { store.add(candidate, KEY_ID); finish(candidate) }
        }
      })
    },
    get(id) { return operation('readonly', (store, finish) => { const request = store.get(id); request.onsuccess = () => finish(request.result) }) },
    put(id, value) { return operation('readwrite', store => { store.put(value, id) }) },
    remove(id) { return operation('readwrite', store => { store.delete(id) }) }
  }
}

export function createResumableVault({ crypto = globalThis.crypto, indexedDB = globalThis.indexedDB, secureContext = globalThis.isSecureContext, records = null, now = Date.now } = {}) {
  if (secureContext !== true || !crypto?.subtle || !crypto.getRandomValues || (!records && !indexedDB)) throw new Error('Secure browser storage is required for resumable multiplayer')
  const store = records || openRecordStore(indexedDB)
  let keyPromise
  async function key() {
    keyPromise ||= crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']).then(candidate => store.ensureKey(candidate))
    const result = await keyPromise
    if (!result || result.extractable !== false || result.algorithm?.name !== 'AES-GCM') throw new Error('Invalid private session storage key')
    return result
  }
  async function seal(id, value) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(id) }, await key(), encoder.encode(JSON.stringify(value)))
    await store.put(id, { version: 1, iv, ciphertext })
  }
  async function read(id) {
    try {
      const envelope = await store.get(id)
      if (!envelope || envelope.version !== 1) return null
      const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: envelope.iv, additionalData: encoder.encode(id) }, await key(), envelope.ciphertext)
      return JSON.parse(decoder.decode(clear))
    } catch { return null }
  }
  function credentialId(locator, role, partyId) {
    if (!valid(LOCATOR, locator) || (role !== 'owner' && role !== 'guest') || !valid(PARTY, partyId)) throw new Error('Invalid private session identity')
    return `${role}:${locator}:${partyId}`
  }
  function validateCredential(value) {
    return value && valid(LOCATOR, value.locator) && ['owner', 'guest'].includes(value.role) && valid(PARTY, value.partyId) && valid(CAPABILITY, value.capability) && validTime(value.expiresAt)
  }
  function bindingId(saveKey) {
    if (typeof saveKey !== 'string' || saveKey.length < 1 || saveKey.length > 256 || !saveKey.startsWith('rts_save_')) throw new Error('Invalid local save binding')
    return `save:${saveKey}`
  }
  return {
    async putCredential(value) {
      if (!validateCredential(value) || value.expiresAt <= now()) throw new Error('Invalid or expired private capability')
      const { locator, role, partyId, capability, expiresAt } = value
      await seal(credentialId(locator, role, partyId), { locator, role, partyId, capability, expiresAt })
    },
    async getCredential(locator, role, partyId) {
      const id = credentialId(locator, role, partyId)
      const result = await read(id)
      if (!validateCredential(result) || result.locator !== locator || result.role !== role || result.partyId !== partyId || result.expiresAt <= now()) return null
      return result
    },
    async removeCredential(locator, role, partyId) { await store.remove(credentialId(locator, role, partyId)) },
    async bindSave(saveKey, binding) {
      if (!binding || !valid(LOCATOR, binding.locator) || !valid(PARTY, binding.hostParty) || !valid(WORLD, binding.world) || !valid(WORLD, binding.saveHash ?? binding.world) || !validTime(binding.saveTime)) throw new Error('Invalid saved session binding')
      const { locator, hostParty, world, saveTime } = binding
      const saveHash = binding.saveHash ?? world
      const owner = await this.getCredential(locator, 'owner', hostParty)
      if (!owner) throw new Error('Authorized host binding required')
      await seal(bindingId(saveKey), { locator, hostParty, world, saveHash, saveTime })
    },
    async readSaveBinding(saveKey, saveTime, saveHash) {
      if (!validTime(saveTime) || !valid(WORLD, saveHash)) return null
      const binding = await read(bindingId(saveKey))
      if (!binding || binding.saveTime !== saveTime || binding.saveHash !== saveHash || !valid(WORLD, binding.world) || !valid(LOCATOR, binding.locator) || !valid(PARTY, binding.hostParty)) return null
      return (await this.getCredential(binding.locator, 'owner', binding.hostParty)) ? binding : null
    },
    async clearSaveBinding(saveKey) { await store.remove(bindingId(saveKey)) }
  }
}

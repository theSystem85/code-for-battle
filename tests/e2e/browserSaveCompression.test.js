import { test, expect } from '@playwright/test'
import { stat } from 'node:fs/promises'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99961] saves, reloads and exports the same compressed browser checkpoint losslessly', async({ page }) => {
  await prepareRegressionScenario(page, 821, 64, 90000)
  await page.evaluate(async() => {
    const { saveGame } = await import('/src/saveGame.js')
    window.gameState.money = 123456
    await saveGame('Synthetic browser compression')
  })
  const before = await page.evaluate(async() => {
    const storage = await import('/src/storage/indexedDbStorage.js')
    const key = 'rts_save_Synthetic browser compression'
    const raw = storage.getStoredItem(key)
    await storage.flushGameStorageWrites()
    const samples = []
    for (let i = 0; i < 5; i++) {
      const t = performance.now()
      storage.setStoredItem('rts_save_storage_benchmark', raw)
      await storage.flushGameStorageWrites()
      samples.push(performance.now() - t)
    }
    storage.removeStoredItem('rts_save_storage_benchmark')
    await storage.flushGameStorageWrites()
    samples.sort((a, b) => a - b)
    const db = await new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open('code-for-battle-storage', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const record = await new Promise((resolve, reject) => {
      const request = db.transaction('keyValue', 'readonly').objectStore('keyValue').get(key)
      request.onsuccess = () => resolve(request.result.value)
      request.onerror = () => reject(request.error)
    })
    db.close()
    const { decodeText, unpackBytes } = await import('/src/saveEnvelope.js')
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
    return { key, digest, medianWriteMs: samples[2], rawBytes: new Blob([raw]).size, storedBytes: record.byteLength,
      reportedBytes: storage.getStoredItemSize(key), exact: decodeText(unpackBytes(record)) === raw,
      verified: await storage.verifyStoredItemPersisted(key) }
  })
  expect(before.exact, JSON.stringify({ ...before, digest: undefined })).toBe(true)
  expect(before.verified).toBe(true)
  expect(before.storedBytes).toBe(before.reportedBytes)
  expect(before.storedBytes).toBeLessThan(before.rawBytes / 3)
  const download = page.waitForEvent('download')
  await page.evaluate(async key => {
    const { exportSaveGame } = await import('/src/saveGame.js')
    document.getElementById('saveFileFormatSelect').value = 'compressed'
    await exportSaveGame(key)
  }, before.key)
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.cfbz$/)
  const exportBytes = (await stat(await file.path())).size
  expect(exportBytes).toBe(before.storedBytes)
  console.log(`Synthetic browser save: ${before.rawBytes} bytes raw, ${before.storedBytes} bytes stored, ${exportBytes} bytes exported; median durable write ${before.medianWriteMs.toFixed(1)} ms`)
  await page.reload()
  await page.waitForFunction(() => window.gameState?.gameStarted && window.unitCommandsHandler)
  const after = await page.evaluate(async key => {
    const storage = await import('/src/storage/indexedDbStorage.js')
    const { loadGame, waitForSavedGamePreparation } = await import('/src/saveGame.js')
    await storage.initializeGameStorage()
    const raw = storage.getStoredItem(key)
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
    window.gameState.money = -1
    loadGame(key)
    await waitForSavedGamePreparation()
    return { digest, money: window.gameState.money, size: storage.getStoredItemSize(key) }
  }, before.key)
  expect(after.digest).toEqual(before.digest)
  expect(after.money).toBe(123456)
  expect(after.size).toBe(before.storedBytes)
})

async function openStorageOnly(page) {
  await page.route('**/storage-test.html', route => route.fulfill({ contentType: 'text/html', body: '<title>Storage test</title>' }))
  await page.goto('/storage-test.html')
}

test('[E99962] keeps legacy records readable, preserves previous records on failed replacement and orders competing saves/deletes', async({ page }) => {
  await openStorageOnly(page)
  const before = await page.evaluate(async() => {
    const open = () => new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open('code-for-battle-storage', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('keyValue', { keyPath: 'key' })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const db = await open()
    const legacy = JSON.stringify({ label: 'Legacy', state: 'old'.repeat(6000) })
    await new Promise((resolve, reject) => {
      const tx = db.transaction('keyValue', 'readwrite')
      tx.objectStore('keyValue').put({ key: 'rts_save_legacy', value: legacy })
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    const storage = await import('/src/storage/indexedDbStorage.js')
    await storage.initializeGameStorage()
    const original = storage.getStoredItem('rts_save_legacy')
    const oldSize = storage.getStoredItemSize('rts_save_legacy')
    const put = globalThis.IDBObjectStore.prototype.put
    globalThis.IDBObjectStore.prototype.put = function(value, ...args) {
      if (value?.key === 'rts_save_legacy') throw new DOMException('Synthetic quota failure', 'QuotaExceededError')
      return put.call(this, value, ...args)
    }
    storage.setStoredItem('rts_save_legacy', 'new'.repeat(6000))
    const invalidReplacementVerified = await storage.verifyStoredItemPersisted('rts_save_legacy')
    globalThis.IDBObjectStore.prototype.put = put
    storage.setStoredItem('rts_save_race', 'first'.repeat(6000))
    storage.setStoredItem('rts_save_race', 'second'.repeat(6000))
    storage.removeStoredItem('rts_save_race')
    storage.setStoredItem('rts_replay_latest', 'first'.repeat(6000))
    storage.setStoredItem('rts_replay_latest', 'last'.repeat(6000))
    await storage.flushGameStorageWrites()
    return { firstRead: original === legacy, oldSize, afterFailureSize: storage.getStoredItemSize('rts_save_legacy'), expectedSize: new Blob([legacy]).size, invalidReplacementVerified }
  })
  expect(before).toMatchObject({ firstRead: true, invalidReplacementVerified: false })
  expect(before.oldSize).toBe(before.expectedSize)
  expect(before.afterFailureSize).toBe(before.expectedSize)
  await page.reload()
  const after = await page.evaluate(async() => {
    const storage = await import('/src/storage/indexedDbStorage.js')
    await storage.initializeGameStorage()
    const legacy = JSON.stringify({ label: 'Legacy', state: 'old'.repeat(6000) })
    const stillLegacy = storage.getStoredItem('rts_save_legacy') === legacy
    const noResurrection = storage.getStoredItem('rts_save_race') === null
    const latest = storage.getStoredItem('rts_replay_latest') === 'last'.repeat(6000)
    storage.setStoredItem('rts_save_legacy', legacy)
    await storage.flushGameStorageWrites()
    return { stillLegacy, noResurrection, latest, smaller: storage.getStoredItemSize('rts_save_legacy') < new Blob([legacy]).size / 3 }
  })
  expect(after).toEqual({ stillLegacy: true, noResurrection: true, latest: true, smaller: true })
})

test('[E99963] localStorage fallback compresses and reloads without native streams or IndexedDB', async({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true })
    Object.defineProperty(globalThis, 'CompressionStream', { value: undefined, configurable: true })
  })
  await openStorageOnly(page)
  const before = await page.evaluate(async() => {
    const storage = await import('/src/storage/indexedDbStorage.js')
    await storage.initializeGameStorage()
    const raw = 'CFB2\n' + 'opaque 雪🗺'.repeat(6000)
    storage.setStoredItem('rts_save_fallback', raw)
    const stored = localStorage.getItem('rts_save_fallback')
    return { original: storage.getStoredItem('rts_save_fallback') === raw,
      compressed: stored.startsWith('CFBZ1:'), reported: storage.getStoredItemSize('rts_save_fallback'),
      rawSize: new Blob([raw]).size, actual: new Blob([stored]).size, verified: await storage.verifyStoredItemPersisted('rts_save_fallback') }
  })
  expect(before).toMatchObject({ compressed: true, original: true, verified: true })
  expect(before.reported).toBe(before.actual)
  expect(before.reported).toBeLessThan(before.rawSize / 3)
  await page.reload()
  const after = await page.evaluate(async() => {
    const storage = await import('/src/storage/indexedDbStorage.js')
    await storage.initializeGameStorage()
    const raw = 'CFB2\n' + 'opaque 雪🗺'.repeat(6000)
    return { exact: storage.getStoredItem('rts_save_fallback') === raw, size: storage.getStoredItemSize('rts_save_fallback') }
  })
  expect(after).toEqual({ exact: true, size: before.reported })
})

test('[E99964] IndexedDB records remain compressed and readable without native compression streams', async({ page }) => {
  await page.addInitScript(() => Object.defineProperty(globalThis, 'CompressionStream', { value: undefined, configurable: true }))
  await openStorageOnly(page)
  const before = await page.evaluate(async() => {
    const storage = await import('/src/storage/indexedDbStorage.js')
    await storage.initializeGameStorage()
    const raw = JSON.stringify({ label: 'Offline', state: 'opaque 漢'.repeat(8000) })
    storage.setStoredItem('rts_save_offline', raw)
    await storage.flushGameStorageWrites()
    return { bytes: storage.getStoredItemSize('rts_save_offline'), rawSize: new Blob([raw]).size,
      verified: await storage.verifyStoredItemPersisted('rts_save_offline') }
  })
  expect(before.verified).toBe(true)
  expect(before.bytes).toBeLessThan(before.rawSize / 3)
  await page.reload()
  const after = await page.evaluate(async() => {
    const storage = await import('/src/storage/indexedDbStorage.js')
    await storage.initializeGameStorage()
    const raw = JSON.stringify({ label: 'Offline', state: 'opaque 漢'.repeat(8000) })
    return { exact: storage.getStoredItem('rts_save_offline') === raw, size: storage.getStoredItemSize('rts_save_offline') }
  })
  expect(after).toEqual({ exact: true, size: before.bytes })
})

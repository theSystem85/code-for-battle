import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import { gzip } from 'pako'
import { unpackBytes, decodeText, wrapGzip } from '../../src/saveEnvelope.js'
import { encodeCompactSave } from '../../src/saveFormat.js'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

const state = {
  gameState: { money: 500, playerCount: 2, gameTime: 42, humanPlayer: 'player1' },
  mapGridTypes: [['land', 'water']],
  orePositions: [{ x: 0, y: 0 }],
  notes: { description: 'Preserved source metadata' }
}
const legacy = { label: 'Legacy fixture', time: 123, state: JSON.stringify(state), metadata: { version: 1 } }

async function openEditor(page) {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=15&size=100&players=2')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop)
  await waitForLoadingScreenHidden(page)
  const mapSettings = page.locator('#mapSettingsToggle')
  if (await mapSettings.getAttribute('aria-expanded') !== 'true') await mapSettings.click()
  await page.locator('#openSaveGameEditorBtn').click()
  await expect(page.getByRole('dialog', { name: 'Save Game Editor' })).toBeVisible()
}

async function editMoney(page, money) {
  const editor = page.locator('#saveEditorJson')
  const current = JSON.parse(await editor.inputValue())
  await editor.fill(JSON.stringify({ ...current, gameState: { ...current.gameState, money } }, null, 2))
}

async function download(page, selector) {
  const event = page.waitForEvent('download')
  await page.locator(selector).click()
  const file = await event
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
}

test('[E99971] editor imports legacy JSON, edits, exports CFBZ, reimports and exports exact JSON', async({ page }, testInfo) => {
  await openEditor(page)
  const fileInput = page.locator('#saveEditorFile')
  await fileInput.setInputFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) })
  await expect(page.locator('#saveEditorStatus')).toContainText('File opened')
  await expect(page.locator('#saveEditorOverwrite')).toBeDisabled()
  expect(JSON.parse(await page.locator('#saveEditorJson').inputValue())).not.toHaveProperty('mapGridTypes')
  await editMoney(page, 720)
  const compressed = await download(page, '#saveEditorExportCompressed')
  expect(compressed.name).toMatch(/\.cfbz$/)
  const parsed = JSON.parse(decodeText(unpackBytes(compressed.bytes)))
  expect(parsed.metadata).toEqual(legacy.metadata)
  expect(JSON.parse(parsed.state)).toEqual({ ...state, gameState: { ...state.gameState, money: 720 } })

  await fileInput.setInputFiles({ name: compressed.name, mimeType: 'application/octet-stream', buffer: compressed.bytes })
  await expect(page.locator('#saveEditorStatus')).toContainText('File opened')
  expect(JSON.parse(await page.locator('#saveEditorJson').inputValue()).gameState.money).toBe(720)
  // Corruption must keep the currently opened draft intact.
  const corrupt = Buffer.from(compressed.bytes)
  corrupt[15] ^= 0x01
  await fileInput.setInputFiles({ name: 'corrupt.cfbz', mimeType: 'application/octet-stream', buffer: corrupt })
  await expect(page.locator('#saveEditorStatus')).toContainText('Could not import save')
  expect(JSON.parse(await page.locator('#saveEditorJson').inputValue()).gameState.money).toBe(720)

  await editMoney(page, 900)
  const json = await download(page, '#saveEditorExportJson')
  expect(json.name).toMatch(/\.json$/)
  expect(JSON.parse(JSON.parse(json.bytes.toString()).state)).toEqual({ ...state, gameState: { ...state.gameState, money: 900 } })
  expect(await page.evaluate(() => window.gameState.money)).not.toBe(900)
  await page.screenshot({ path: testInfo.outputPath('save-editor-formats.png') })
})

test('[E99972] editor imports a compact legacy file and persists a new edited browser save', async({ page }) => {
  await openEditor(page)
  const mapTileState = [[{ type: 'land', ore: true }, { type: 'water' }]]
  const compact = encodeCompactSave({ label: 'Compact fixture', time: 12, state: { ...state, mapTileState } })
  await page.locator('#saveEditorFile').setInputFiles({ name: 'legacy.cfb', mimeType: 'application/octet-stream', buffer: Buffer.from(compact) })
  await expect(page.locator('#saveEditorStatus')).toContainText('File opened')
  const compactBytes = Buffer.from(compact)
  const wrappedCompact = Buffer.from(wrapGzip(gzip(compactBytes), compactBytes.byteLength))
  await page.locator('#saveEditorFile').setInputFiles({ name: 'compact-in-envelope.cfbz', mimeType: 'application/octet-stream', buffer: wrappedCompact })
  await expect(page.locator('#saveEditorMetrics')).toContainText('compact-in-envelope.cfbz')
  await editMoney(page, 800)
  await page.locator('#saveEditorLabel').fill('Edited browser fixture')
  await page.locator('#saveEditorSaveNew').click()
  await expect(page.locator('#saveEditorStatus')).toContainText('Edited save stored successfully')
  await expect(page.locator('#saveEditorOverwrite')).toBeEnabled()
  const persisted = await page.evaluate(async() => {
    const { getStoredItem, verifyStoredItemPersisted } = await import('/src/storage/indexedDbStorage.js')
    const key = 'rts_save_Edited browser fixture'
    return { verified: await verifyStoredItemPersisted(key), state: JSON.parse(JSON.parse(getStoredItem(key)).state) }
  })
  expect(persisted.verified).toBe(true)
  expect(persisted.state.gameState.money).toBe(800)
  expect(persisted.state.mapTileState).toEqual(mapTileState)
  expect(persisted.state.notes).toEqual(state.notes)
  // Older browser compatibility: the checked CFBZ export also works without native compression.
  await page.evaluate(() => { globalThis.CompressionStream = undefined })
  const fallback = await download(page, '#saveEditorExportCompressed')
  expect(JSON.parse(JSON.parse(decodeText(unpackBytes(fallback.bytes))).state)).toEqual(persisted.state)
})

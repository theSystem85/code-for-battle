import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { readAsset } from '../../scripts/saveAsset.mjs'
import { gzipSync } from 'node:zlib'
import { wrapGzip } from '../../src/saveEnvelope.js'

async function start(page) {
  await page.goto('/?seed=41&size=100&players=2')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop?.running && document.getElementById('loadingScreen')?.getAttribute('aria-busy') === 'false')
  await page.evaluate(() => { window.gameState.gamePaused = true })
}

async function download(page) {
  const event = page.waitForEvent('download')
  await page.click('#downloadSaveBtn')
  return event
}

test('[E99904] @slow default download imports exactly and rejects damage before replacing a save', async({ page }) => {
  await start(page)
  if (await page.locator('#saveLoadToggle').getAttribute('aria-expanded') !== 'true') await page.click('#saveLoadToggle')
  await page.fill('#saveLabelInput', 'Exact')
  const file = await download(page)
  expect(file.suggestedFilename()).toMatch(/\.cfbz$/)
  const bytes = await readFile(await file.path())
  const raw = readAsset(await file.path())
  console.log('Default JSON bytes / CFBZ bytes', raw.length, bytes.length)
  expect(bytes.length).toBeLessThan(raw.length / 5)
  const money = JSON.parse(JSON.parse(raw).state).gameState.money
  await page.evaluate(() => { window.gameState.money = -12345 })
  await page.setInputFiles('#importSaveInput', { name: 'exact.cfbz', mimeType: 'application/octet-stream', buffer: bytes })
  await page.waitForFunction(value => window.gameState.money === value, money)
  const stored = () => page.evaluate(async() => (await import('/src/storage/indexedDbStorage.js')).getStoredItem('rts_save_Exact'))
  expect((await stored()) === raw.toString()).toBe(true)
  bytes[21] ^= 1
  const invalid = Buffer.from(JSON.stringify({ label: 'Exact', time: 1, state: '{"gameState":{"mapTilesX":999999}}' }))
  for (const buffer of [bytes, Buffer.from(wrapGzip(gzipSync(invalid), invalid.length))]) {
    const warning = page.getByText('Import failed: invalid or unsupported save or replay').first()
    await page.setInputFiles('#importSaveInput', { name: 'bad.cfbz', mimeType: 'application/octet-stream', buffer })
    await expect(warning).toBeVisible()
    expect((await stored()) === raw.toString()).toBe(true)
    await expect(warning).toBeHidden({ timeout: 10000 })
  }
})

test('[E99905] @slow offline codec fallback loads all missions and shared fixtures without native streams', async({ page }) => {
  await page.addInitScript(() => { window.CompressionStream = window.DecompressionStream = undefined })
  await start(page)
  if (await page.locator('#saveLoadToggle').getAttribute('aria-expanded') !== 'true') await page.click('#saveLoadToggle')
  const fallback = await download(page)
  expect(fallback.suggestedFilename()).toMatch(/\.json$/)
  const raw = await readFile(await fallback.path())
  const money = JSON.parse(JSON.parse(raw).state).gameState.money
  await page.evaluate(() => { window.gameState.money = -12345 })
  await page.setInputFiles('#importSaveInput', { name: 'legacy.json', mimeType: 'application/json', buffer: raw })
  await page.waitForFunction(value => window.gameState.money === value, money)
  const results = await page.evaluate(async() => {
    const { builtinMissions } = await import('/src/missions/index.js')
    const { loadGame, waitForSavedGamePreparation, loadDevTestScenario } = await import('/src/saveGame.js')
    const { fetchScenarioSave } = await import('/src/ui/releaseScenarios.js')
    await waitForSavedGamePreparation()
    const ids = []
    for (const mission of builtinMissions) {
      window.gameState.money = -12345
      if (!loadGame('builtin:' + mission.id)) throw new Error('Mission failed ' + mission.id)
      await waitForSavedGamePreparation()
      if (window.gameState.money !== JSON.parse(mission.state).gameState.money) throw new Error('Mission mismatch ' + mission.id)
      ids.push(mission.id)
    }
    const save = await fetchScenarioSave('E08952')
    await loadDevTestScenario(save)
    return { ids, loaded: window.gameState.mapSeed === JSON.parse(save.state).gameState.mapSeed }
  })
  expect(results).toEqual({ ids: ['Mission_01', 'Full_Base_Test', 'demo'], loaded: true })
})

test('[E99906] @slow imports a compact v1 fixture and routes a replay through the same file picker', async({ page }) => {
  await start(page)
  const legacy = await readFile('tests/fixtures/legacy/compact-v1.json')
  const baselineState = await page.evaluate(async() => (await import('/src/missions/index.js')).builtinMissions[0].state)
  const replay = JSON.stringify({ label: 'Legacy playback', time: 12345, baselineState, commands: [] })
  await page.setInputFiles('#importSaveInput', [
    { name: 'compact.json', mimeType: 'application/json', buffer: legacy },
    { name: 'replay.json', mimeType: 'application/json', buffer: Buffer.from(replay) }
  ])
  await expect(page.getByText('Imported 1 save game and 1 replay')).toBeVisible()
  expect(await page.evaluate(async() => {
    const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
    const { listReplays } = await import('/src/replaySystem.js')
    const { decodeSaveObject } = await import('/src/saveFormat.js')
    const save = decodeSaveObject(getStoredItem('rts_save_Legacy fixture'))
    return JSON.parse(save.state).gameState.money === 42 && listReplays().some(entry => entry.label === 'Legacy playback')
  })).toBe(true)
})

test('[E99907] @slow all canonical Dev scenario URLs restore the original JSON and prepare a playable map', async({ page }) => {
  await start(page)
  const { receipts } = JSON.parse(await readFile('tests/fixtures/save-migration.json'))
  for (const { file, decoded } of receipts.filter(entry => entry.file.startsWith('tests/'))) {
    const id = file.split('/').pop().split('.')[0]
    const loaded = await page.evaluate(async id => {
      const { fetchScenarioSave } = await import('/src/ui/releaseScenarios.js')
      const { loadDevTestScenario, waitForSavedGamePreparation } = await import('/src/saveGame.js')
      const save = await fetchScenarioSave(id)
      const bytes = new window.TextEncoder().encode(JSON.stringify(save))
      const digest = new Uint8Array(await window.crypto.subtle.digest('SHA-256', bytes))
      const state = JSON.parse(save.state)
      window.gameState.money = -12345
      await loadDevTestScenario(save)
      await waitForSavedGamePreparation()
      return {
        sha256: Array.from(digest, b => b.toString(16).padStart(2, '0')).join(''),
        size: bytes.length,
        restored: window.gameState.mapGrid.length === state.mapTileState.length && window.gameState.money === state.gameState.money
      }
    }, id)
    const raw = readAsset(file)
    const hash = data => createHash('sha256').update(data).digest('hex')
    expect(hash(raw)).toBe(decoded.sha256)
    const canonical = Buffer.from(JSON.stringify(JSON.parse(raw)))
    expect(loaded, id).toEqual({ sha256: hash(canonical), size: canonical.length, restored: true })
  }
})

test('[E99000] dropping a CFBZ file right after startup loads before deferred save UI init', async({ page }) => {
  await page.goto('/?seed=41&size=100&players=2')
  await page.waitForFunction(() => window.gameState?.gameStarted && document.getElementById('loadingScreen')?.getAttribute('aria-busy') === 'false')
  const result = await page.evaluate(async() => {
    const { packFile } = await import('/src/saveEnvelope.js')
    const { builtinMissions } = await import('/src/missions/index.js')
    const mission = { ...builtinMissions[0], label: 'Startup drop' }
    const expectedMoney = JSON.parse(mission.state).gameState.money
    const packed = await packFile(new Blob([JSON.stringify(mission)]))
    const dataTransfer = new window.DataTransfer()
    dataTransfer.items.add(new window.File([packed], 'startup-drop.cfbz'))
    document.getElementById('gameCanvas').dispatchEvent(new window.DragEvent('drop', { dataTransfer, bubbles: true }))
    return { expectedMoney, money: window.gameState.money }
  })
  await page.waitForFunction(
    expected => window.gameState.money === expected,
    result.expectedMoney
  )
})

test('[E99908] @slow dropping a CFBZ file restores its snapshot without writing a named save', async({ page }) => {
  await start(page)
  const result = await page.evaluate(async() => {
    const { packFile } = await import('/src/saveEnvelope.js')
    const { builtinMissions } = await import('/src/missions/index.js')
    const mission = { ...builtinMissions[0], label: 'Drop only' }
    const packed = await packFile(new Blob([JSON.stringify(mission)]))
    const dataTransfer = new window.DataTransfer()
    dataTransfer.items.add(new window.File([packed], 'drop.cfbz'))
    window.gameState.money = -12345
    document.getElementById('gameCanvas').dispatchEvent(new window.DragEvent('drop', { dataTransfer, bubbles: true }))
    return JSON.parse(mission.state).gameState.money
  })
  await page.waitForFunction(value => window.gameState.money === value, result)
  expect(await page.evaluate(async() => {
    const { waitForSavedGamePreparation } = await import('/src/saveGame.js')
    await waitForSavedGamePreparation()
    return (await import('/src/storage/indexedDbStorage.js')).hasStoredItem('rts_save_Drop only')
  })).toBe(false)
})

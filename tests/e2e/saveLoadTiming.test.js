import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('[E99909] @slow measures identical legacy and compressed save load paths', async({ page, browser }) => {
  test.skip(process.env.CFB_SAVE_EXPERIMENT !== '1', 'Opt in with CFB_SAVE_EXPERIMENT=1')
  await page.goto('/?seed=41&size=100&players=2')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop?.running && document.getElementById('loadingScreen')?.getAttribute('aria-busy') === 'false')
  await page.evaluate(() => { window.gameState.gamePaused = true })
  if (await page.locator('#saveLoadToggle').getAttribute('aria-expanded') !== 'true') await page.click('#saveLoadToggle')
  await page.fill('#saveLabelInput', 'Timing benchmark')
  await page.selectOption('#saveFileFormatSelect', 'json')
  const event = page.waitForEvent('download')
  await page.click('#downloadSaveBtn')
  const bytes = await readFile(await (await event).path())
  await page.route('**/save-timing-fixture.json', route => route.fulfill({ contentType: 'application/json', body: bytes }))
  const result = await page.evaluate(async() => {
    const { packFile, readSaveText } = await import('/src/saveEnvelope.js')
    const { decodeSaveObject } = await import('/src/saveFormat.js')
    const { importSaveGameFromFile, loadGame, waitForSavedGamePreparation } = await import('/src/saveGame.js')
    const raw = await (await fetch('/save-timing-fixture.json')).blob()
    const packed = await packFile(raw)
    const expected = JSON.parse(decodeSaveObject(await raw.text()).state).gameState.money
    const samples = { raw: [], compressed: [] }
    for (let i = 0; i < 6; i++) {
      for (const [kind, file] of i % 2 ? [['compressed', packed], ['raw', raw]] : [['raw', raw], ['compressed', packed]]) {
        let t = performance.now()
        const text = await readSaveText(file)
        const read = performance.now() - t
        t = performance.now()
        JSON.parse(decodeSaveObject(text).state)
        const parse = performance.now() - t
        window.gameState.money = -12345
        t = performance.now()
        const imported = await importSaveGameFromFile(new window.File([file], kind))
        const importedMs = performance.now() - t
        if (!imported || !loadGame(imported.key)) throw new Error('Load failed')
        await waitForSavedGamePreparation()
        const ready = performance.now() - t
        if (window.gameState.money !== expected) throw new Error('State mismatch')
        if (i) samples[kind].push({ read, parse, importedMs, ready })
      }
    }
    const medians = rows => Object.fromEntries(Object.keys(rows[0]).map(key => [key, +rows.map(row => row[key]).sort((a, b) => a - b)[2].toFixed(1)]))
    return { rawBytes: raw.size, compressedBytes: packed.size, rawMs: medians(samples.raw), compressedMs: medians(samples.compressed) }
  })
  console.log('SAVE_LOAD_TIMING', browser.version(), JSON.stringify(result))
  expect(result.compressedBytes).toBeLessThan(result.rawBytes / 5)
})

import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { corpus } from '../experiments/saveCorpus.js'

test.beforeEach(async({ context, baseURL }) => {
  test.skip(process.env.CFB_SAVE_EXPERIMENT !== '1', 'Opt in with CFB_SAVE_EXPERIMENT=1')
  const origin = new URL(baseURL).origin
  if (!['localhost', '127.0.0.1'].includes(new URL(origin).hostname)) throw new Error('Local experiment only')
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
})

test('[E99901] @slow measures exact mission and scenario bytes serially', async({ page, browser }) => {
  console.log('Chrome', browser.version())
  await page.route('**/experiment.html', route => route.fulfill({ contentType: 'text/html', body: '<title>Storage</title>' }))
  await page.goto('/experiment.html')
  for (const [name, raw, gzip] of corpus()) {
    for (const [suffix, body] of [['', raw], ['.gz', gzip]]) {
      if (!body) continue
      const path = '/experiment-' + name + suffix
      await page.route(path, route => route.fulfill({ body }))
      const row = await page.evaluate(async path => {
        const { measure } = await import('/tests/experiments/measureSave.js')
        return (await measure(await (await fetch(path)).blob())).row
      }, path)
      console.log('| ' + name + suffix + ' | ' + row + ' |')
    }
  }
})

test('[E99902] @slow downloads, wraps, imports and loads normal saves', async({ page }) => {
  for (const size of [64, 100, 160]) {
    await page.goto('/?seed=41&size=' + size + '&players=2&oreFields=8')
    await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop?.running && document.getElementById('loadingScreen')?.getAttribute('aria-busy') === 'false')
    await page.evaluate(() => { window.gameState.gamePaused = true })
    const files = new Map()
    for (const format of ['compact', 'json']) {
      const download = page.waitForEvent('download')
      await page.evaluate(format => {
        document.getElementById('saveLabelInput').value = 'Envelope-' + format
        document.getElementById('saveFileFormatSelect').value = format
        document.getElementById('downloadSaveBtn').click()
      }, format)
      const file = await download
      expect(file.suggestedFilename()).toMatch(format === 'compact' ? /\.cfb$/ : /\.json$/)
      files.set(format, await readFile(await file.path()))
    }
    for (const [format, body] of files) {
      const path = '/experiment-' + size + format
      await page.route(path, route => route.fulfill({ body }))
      const result = await page.evaluate(async path => {
        const { measure } = await import('/tests/experiments/measureSave.js')
        const { decodeSaveObject } = await import('/src/saveFormat.js')
        const { importSaveGameFromFile, loadGame, waitForSavedGamePreparation } = await import('/src/saveGame.js')
        const original = await (await fetch(path)).blob()
        const { restored, row } = await measure(original)
        const text = await original.text()
        const expected = decodeSaveObject(text)
        const imported = await importSaveGameFromFile(new window.File([restored], 'restored'))
        if (imported?.state !== expected.state || imported.label !== expected.label) throw new Error('Import changed state')
        const snapshot = JSON.parse(expected.state)
        window.gameState.money = -12345
        loadGame(imported.key)
        await waitForSavedGamePreparation()
        const bytes = value => new Blob([value]).size
        const sizes = text.startsWith('CFB2\n')
          ? { gameStateRow: bytes(text.split('\n', 4)[3]) }
          : { topology: bytes(JSON.stringify(snapshot.gameState.mapTopologySheets)), tiles: bytes(JSON.stringify(snapshot.mapTileState)) }
        return { row, sizes, size: snapshot.mapTileState.length, schema: snapshot.schemaVersion,
          loaded: window.gameState.money === snapshot.gameState.money && window.gameState.mapSeed === snapshot.gameState.mapSeed }
      }, path)
      console.log('Section bytes', result.sizes)
      console.log('| ' + result.size + ' ' + format + ' v' + result.schema + ' | ' + result.row + ' |')
      expect(result.loaded).toBe(true)
      expect(result.size).toBe(size)
    }
  }
})

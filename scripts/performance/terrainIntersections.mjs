import { chromium } from 'playwright'
import fs from 'node:fs'
import process from 'node:process'
import console from 'node:console'

// TEST-4e4a06ea930a4759b0888bb50716b31d. Capture the composited
// battlefield, including the independent WebGPU water layer.
const base = process.env.PERF_BASE_URL || 'http://localhost:5173'
const deviceScaleFactor = Number(process.env.PERF_DPR || 1)
if (![1, 2].includes(deviceScaleFactor)) throw new Error('Use PERF_DPR=1 or 2')
const report = []
const output = process.argv[2] || '/tmp/edges'
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--mute-audio'] })
const shots = []
const cases = [
  [301, 62, 31, 'River deck joint'], [301, 44, 58, 'Lake approach'], [17, 31, 54, 'Cliff and bridge'],
  [17, 58, 45, 'North abutment'], [301, 82, 87, 'Plateau ramp'], [17, 20, 47, 'Exposed wall'],
  [301, 72, 72, 'Rock and water'], [301, 10, 71, 'Coastal road'], [301, 29, 60, 'Street junction'],
  [301, 74, 29, 'Street and biomes'], [301, 49, 77, 'Beach bend'], [17, 78, 10, 'Three biomes']
]
const width = 448, height = 288
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor })
  await page.addInitScript(() => {
    globalThis.localStorage.setItem('rts-map-river', 'true')
    globalThis.localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
  })
  for (const seed of [301, 17]) {
    await page.goto(`${base}/?tutorial=0&seed=${seed}&size=120&players=4&oreFields=8`)
    await page.waitForFunction(() => globalThis.gameInstance?.gameLoop?.running && globalThis.document.getElementById('loadingScreen')?.getAttribute('aria-busy') === 'false')
    for (const [index, [map, x, y, label]] of cases.entries()) {
      if (map !== seed) continue
      const { clip, evidence } = await page.evaluate(async({ x, y, width, height }) => {
        const { TILE_SIZE } = await import('/src/config.js')
        const { window, document, requestAnimationFrame } = globalThis
        const s = window.gameState
        const rect = document.querySelector('#gameCanvas').getBoundingClientRect()
        const ox = Math.round(Math.max(0, Math.min(120 * TILE_SIZE - rect.width, x * TILE_SIZE - rect.width / 2)))
        const oy = Math.round(Math.max(0, Math.min(120 * TILE_SIZE - rect.height, y * TILE_SIZE - rect.height / 2)))
        Object.assign(s.scrollOffset, { x: ox, y: oy })
        const times = []
        for (let i = 0; i < 32; i++) times.push(await new Promise(requestAnimationFrame))
        const intervals = times.slice(1).map((t, i) => t - times[i])
        if (window.tutorialSystem?.active || s.gamePaused) throw new Error('Inactive battlefield')
        const tiles = s.mapGrid.slice(y - 4, y + 4).flatMap(row => row.slice(x - 7, x + 7))
        const features = new Set(tiles.map(tile => tile.type))
        for (const { bridge } of tiles) {
          if (!bridge) continue
          features.add(bridge.vertical ? 'vertical' : 'horizontal')
          features.add(bridge.lake ? 'lake' : 'river')
        }
        if (new Set(tiles.map(tile => tile.biome)).size >= 3) features.add('triple')
        if (tiles.some(tile => tile.cliffLevel % 1)) features.add('ramp')
        if (tiles.some(tile => tile.biomeBlend?.layers)) features.add('blend')
        const gpu = s.renderStats.gpuTerrain
        if (!gpu.rendered || gpu.backend !== 'webgpu' || !gpu.webgpuStatus?.hardware || document.hidden) throw new Error('Expected visible hardware WebGPU')
        if (s.scrollOffset.x !== ox || s.scrollOffset.y !== oy) throw new Error('Camera drift')
        const clip = { x: rect.x + x * TILE_SIZE - ox - width / 2, y: rect.y + y * TILE_SIZE - oy - height / 2, width, height }
        return { clip, evidence: { features: [...features], backend: gpu.backend, waterOnly: gpu.waterOnly,
          intervals, maxMs: Math.max(...intervals), overBudget: intervals.filter(t => t > 1000 / 60).length } }
      }, { x, y, width, height })
      report[index] = { seed, x, y, label, ...evidence }
      shots[index] = (await page.screenshot({ clip })).toString('base64')
      console.log(seed, label)
    }
  }
  const expected = ['river horizontal', 'lake horizontal', 'river vertical rock', 'lake vertical',
    'ramp', 'rock ramp', 'water rock', 'water street rock', 'street', 'street blend', 'water blend', 'blend triple']
  for (const [i, required] of expected.entries()) {
    if (!required.split(' ').every(type => report[i].features.includes(type))) {
      throw new Error('Map changed at ' + cases[i][3])
    }
  }
  const sheet = await browser.newPage({ deviceScaleFactor, viewport: { width: width * 3 + 32, height: (height + 40) * 4 + 8 } })
  await sheet.setContent(`<style>body{background:#12181f;color:#f7f9fa;display:grid;grid-template-columns:repeat(3,1fr);gap:8px;font:600 15px/32px system-ui}span{float:right;color:#9eb4c9;font:13px/32px monospace}img{display:block;width:${width}px;height:${height}px}</style>`+
    cases.map(([seed,x,y,label],i)=>`<div><span>${seed} · ${x},${y}</span>${i+1}  ${label}<img src='data:image/png;base64,${shots[i]}'></div>`).join(''))
  await sheet.evaluate(() => Promise.all([...globalThis.document.images].map(image => image.decode())))
  await sheet.screenshot({ path: output + '.png' })
  fs.writeFileSync(output + '.json', JSON.stringify({ browser: browser.version(), deviceScaleFactor, report }, null, 2))
} finally {
  await browser.close()
}

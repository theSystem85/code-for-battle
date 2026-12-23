import { chromium, expect, test } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

// IMP-68b867fc5169434cb0c3c4eb42967307: render-only stress comparison. Run
// only on a verified hardware GPU, separately from model generation.
test('[E09821] compares animated painted terrain against ordinary scene rendering', { tag: ['@perf'] }, async({ baseURL }) => {
  test.skip(process.env.CFB_ZIPPO_VISUAL_HARDWARE_BENCHMARK !== '1', 'Run on verified hardware GPU only.')
  const browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}),
    headless: true,
    args: ['--enable-gpu', '--use-angle=metal', '--mute-audio']
  })
  try {
    const session = await browser.newBrowserCDPSession()
    const { gpu } = await session.send('SystemInfo.getInfo')
    const adapter = gpu.auxAttributes?.glRenderer || ''
    test.skip(!/Metal Renderer: Apple/.test(adapter) || /SwiftShader|llvmpipe|software/i.test(adapter), 'No verified Apple hardware Metal adapter; do not benchmark.')
    const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })
    await loadSharedScenario(page, 'E09587', 'fire-render-ambulance')
    const evidence = await page.evaluate(async() => {
      const gs = window.gameState
      gs.gamePaused = true
      gs.shadowOfWarEnabled = false
      const { setFireDetail } = await import('/src/config.js')
      const { prepareFireSprites } = await import('/src/rendering/fireSprites.js')
      await prepareFireSprites()
      setFireDetail('high')
      const marks = []
      for (let y = 16; y < 40 && marks.length < 192; y++) {
        for (let x = 16; x < 42 && marks.length < 192; x++) {
          const tile = gs.mapGrid[y]?.[x]
          if (tile && !tile.fire && tile.type !== 'water') marks.push({ x, y, kind: 'carpet', litAt: gs.simulationTime, expiresAt: gs.simulationTime + 20000 })
        }
      }
      const summarize = samples => {
        const times = [...samples].sort((a, b) => a - b)
        const total = times.reduce((a, b) => a + b, 0)
        return { frames: times.length, fps: 1000 * times.length / total, meanMs: total / times.length,
          p95Ms: times[Math.ceil(times.length * 0.95) - 1], p99Ms: times[Math.ceil(times.length * 0.99) - 1],
          maxMs: times.at(-1), missed17_5ms: times.filter(t => t > 17.5).length }
      }
      const run = async active => {
        gs.oilTrails = active ? marks : []
        const { gameLoop } = window.gameInstance
        const samples = []
        const heapBefore = performance.memory?.usedJSHeapSize ?? null
        window.__framePhases.reset()
        let last = await new Promise(resolve => requestAnimationFrame(resolve))
        for (let frame = 0; frame < 150; frame++) {
          const step = frame % 75
          gs.scrollOffset.x = 256 + (step < 38 ? step : 75 - step) * 32
          gs.scrollOffset.y = 256 + ((frame * 3) % 38) * 16
          gameLoop.requestRender()
          const time = await new Promise(resolve => requestAnimationFrame(resolve))
          samples.push(time - last)
          last = time
        }
        return { ...summarize(samples), phases: window.__framePhases.snapshot().phases,
          heapDelta: heapBefore == null ? null : performance.memory.usedJSHeapSize - heapBefore }
      }
      return { baseline: await run(false), active: await run(true), repeatedActive: await run(true), repeatedBaseline: await run(false),
        fireTiles: gs.fires.length, markerCount: marks.length, dpr: window.devicePixelRatio, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight }
    })
    console.log('ZIPPO_VISUAL_HARDWARE ' + JSON.stringify({ adapter, ...evidence }))
    expect(evidence.markerCount).toBe(192)
    expect(evidence.fireTiles).toBeGreaterThan(100)
  } finally { await browser.close() }
})

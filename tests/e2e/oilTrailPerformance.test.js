import { chromium, expect, test } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

test('[E09589] compares bounded oil-marker rendering on an actual hardware adapter', { tag: ['@perf'] }, async({ baseURL }) => {
  test.skip(process.env.CFB_OIL_HARDWARE_BENCHMARK !== '1', 'Run on verified hardware GPU only.')
  const browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}),
    headless: true,
    args: ['--enable-gpu', '--use-angle=metal', '--mute-audio']
  })
  try {
    const session = await browser.newBrowserCDPSession()
    const { gpu } = await session.send('SystemInfo.getInfo')
    const adapter = gpu.auxAttributes?.glRenderer || ''
    if (!/Metal Renderer: Apple/.test(adapter) || /SwiftShader|llvmpipe|software/i.test(adapter)) {
      test.skip(true, 'No verified Apple hardware Metal adapter; do not benchmark.')
    }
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
      const oil = Array.from({ length: 192 }, (_, i) => ({ x: 16 + i % 24, y: 16 + Math.floor(i / 24),
        expiresAt: gs.simulationTime + 45000, litAt: i % 2 ? gs.simulationTime : null }))
      const frameStats = arr => {
        const times = [...arr].sort((a, b) => a - b)
        const sum = times.reduce((a, b) => a + b, 0)
        return { frames: times.length, fps: 1000 * times.length / sum, meanMs: sum / times.length,
          p95Ms: times[Math.ceil(times.length * 0.95) - 1], p99Ms: times[Math.ceil(times.length * 0.99) - 1],
          maxMs: times.at(-1), missed17_5ms: times.filter(t => t > 17.5).length }
      }
      const run = async(active) => {
        gs.oilTrails = active ? oil : []
        for (const unit of gs.units) unit.oilBurningUntil = active ? gs.simulationTime + 4500 : 0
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
        const report = window.__framePhases.snapshot()
        return { ...frameStats(samples), phases: report.phases, heapDelta: heapBefore == null ? null : performance.memory.usedJSHeapSize - heapBefore }
      }
      const { observeOilLeak, restoreOilTrails, updateOilTrailEffects, updateOilBurningUnit } = await import('/src/game/oilTrails.js')
      const cpuSample = active => {
        const simulation = { simulationTime: 0 }
        const grid = Array.from({ length: 64 }, () => Array.from({ length: 64 }, () => ({ type: 'land' })))
        const vehicles = Array.from({ length: 256 }, (_, i) => ({
          x: (16 + i % 24) * 32, y: (16 + Math.floor(i / 24)) * 32, health: 100, maxHealth: 100, gas: 50, maxGas: 100
        }))
        if (active) restoreOilTrails(simulation, grid, oil.map(tile => ({ ...tile, expiresAt: 45000, litAt: tile.litAt == null ? null : 0 })))
        const elapsed = []
        for (let i = 0; i < 180; i++) {
          simulation.simulationTime = i * 1000 / 60
          const start = performance.now()
          updateOilTrailEffects(simulation, grid, vehicles, 1000 / 60)
          for (const unit of vehicles) {
            observeOilLeak(unit, simulation, grid, () => 1)
            if (unit.oilBurningUntil) updateOilBurningUnit(unit, simulation, 1000 / 60)
          }
          elapsed.push(performance.now() - start)
        }
        const summary = frameStats(elapsed)
        return { meanMs: summary.meanMs, p95Ms: summary.p95Ms, p99Ms: summary.p99Ms, maxMs: summary.maxMs }
      }
      const baselineCpu = cpuSample(false)
      const activeCpu = cpuSample(true)
      const baseline = await run(false)
      const active = await run(true)
      const repeatedActive = await run(true)
      const repeatedBaseline = await run(false)
      return { baseline, active, repeatedActive, repeatedBaseline, baselineCpu, activeCpu, fireTiles: gs.fires.length, markerCount: oil.length,
        dpr: window.devicePixelRatio, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight }
    })
    console.log('OIL_TRAIL_HARDWARE ' + JSON.stringify({ adapter, ...evidence }))
    expect(evidence.markerCount).toBe(192)
    expect(evidence.fireTiles).toBeGreaterThan(100)
  } finally { await browser.close() }
})

import { test, expect } from '@playwright/test'

// Run alone with RIVER_BENCHMARK=1, headed Chromium and one worker.
test('[E00310] compare post-load river camera sweeps on hardware WebGPU', { tag: '@perf' }, async({ browser }, testInfo) => {
  test.skip(process.env.RIVER_BENCHMARK !== '1', 'Opt in with RIVER_BENCHMARK=1')
  test.setTimeout(120000)
  const session = await browser.newBrowserCDPSession()
  const { gpu } = await session.send('SystemInfo.getInfo')
  const renderer = gpu.auxAttributes.glRenderer
  expect(renderer).toBeTruthy()
  expect(renderer).not.toMatch(/swiftshader|llvmpipe|software/i)
  const reports = []
  for (const river of [false, true, true, false]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    try {
      await page.addInitScript(enabled => {
        localStorage.setItem('rts-map-river', String(enabled))
        localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
        localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
      }, river)
      await page.goto('/?seed=301&size=120&players=4&oreFields=8')
      await page.waitForFunction(() => window.gameInstance?.gameLoop?.running && document.getElementById('loadingScreen')?.getAttribute('aria-busy') === 'false')
      await expect(page.locator('#tutorialOverlay')).toBeHidden()
      await expect(page.locator('#gameCanvasGPU')).toBeVisible()
      const report = await page.evaluate(async() => {
        const { TILE_SIZE } = await import('/src/config.js')
        const { suspendTutorialForBenchmark } = await import('/src/benchmark/tutorialGuard.js')
        const resume = suspendTutorialForBenchmark()
        const state = window.gameState
        const { saveRiverRoute } = await import('/src/game/riverFlow.js')
        const route = saveRiverRoute(state.mapGrid)
        const gaps = []
        const timings = []
        let uploadStart
        const width = state.mapGrid[0].length
        const height = state.mapGrid.length
        let last = 0
        let lastFrame = -1
        try {
          for (let i = 0; i <= 420; i++) {
            const now = await new Promise(resolve => requestAnimationFrame(resolve))
            if (document.hidden || state.gamePaused || window.gameInstance.gameLoop.battlefieldCovered) throw new Error('Inactive battlefield')
            state.scrollOffset.x = (width * (0.5 + 0.22 * Math.sin(i * Math.PI / 120)) * TILE_SIZE) - 512
            state.scrollOffset.y = height * 0.5 * TILE_SIZE - 360
            if (i >= 120 && state.renderStats?.gpuTerrain?.backend !== 'webgpu') throw new Error('WebGPU terrain inactive')
            const status = state.renderStats?.gpuTerrain?.webgpuStatus
            if (i === 120) uploadStart = status.stats.topologyUploadBytes
            if (i > 120 && status.gpuTiming.available) timings.push(status.gpuTiming.milliseconds)
            if (state.frameCount === lastFrame) continue
            if (i > 120 && lastFrame >= 0) gaps.push(now - last)
            lastFrame = state.frameCount
            last = now
          }
          gaps.sort((a, b) => a - b)
          const missed = gaps.reduce((sum, gap) => sum + Math.max(0, Math.round(gap * 60 / 1000) - 1), 0)
          const status = state.renderStats.gpuTerrain.webgpuStatus
          timings.sort((a, b) => a - b)
          return {
            routeBytes: (route?.length || 0) * 2,
            terrainBytes: status.bytesInUse,
            uploadDelta: status.stats.topologyUploadBytes - uploadStart,
            passMedianMs: timings[Math.floor(timings.length / 2)] ?? null,
            overBudget: gaps.filter(ms => ms > 1000 / 60).length,
            river: state.mapRiver, seed: state.mapSeed, width, height,
            gpuBytes: state.renderStats.gpuOverlay.bytesInUse, samples: gaps.length, missed,
            p99: gaps[Math.ceil(gaps.length * 0.99) - 1], max: gaps.at(-1) }
        } finally { resume() }
      })
      expect(report).toMatchObject({ river, width: 120, height: 120 })
      expect(String(report.seed)).toBe('301')
      expect(report.routeBytes).toBe(river ? 240 : 0)
      expect(report.uploadDelta).toBe(0)
      expect(report.samples).toBeGreaterThan(0)
      const cdp = await page.context().newCDPSession(page)
      const { usedSize } = await cdp.send('Runtime.getHeapUsage')
      reports.push({ ...report, heapMiB: Math.round(usedSize / 1048576) })
      console.log('RIVER_SWEEP', renderer, JSON.stringify(reports.at(-1)))
    } finally { await page.close() }
  }
  await testInfo.attach('river-sweeps.json', { body: JSON.stringify({ renderer, reports }), contentType: 'application/json' })
})

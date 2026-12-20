import { test, expect } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { openOceanWaterFixture } from './helpers/oceanWaterFixture.js'
import { summarizeFrameIntervals } from '../../scripts/performance/benchmarkMetrics.js'

for (const backend of ['webgl', 'webgpu']) {
  test(`[E00201] ocean water animates with stable world coordinates and color controls (${backend})`, async({ page }, testInfo) => {
    const setup = await openOceanWaterFixture(page, backend)
    test.skip(Boolean(setup.unavailable), setup.unavailable)
    const result = await page.evaluate(() => {
      const f = window.waterFixture
      const first = f.render()
      const later = f.render({ time: 2200 })
      const panned = f.render({ x: 144, y: 144 })
      const gray = f.render({ saturation: 0 })
      const blue = f.render({ tone: -1, saturation: 1 })
      const green = f.render({ tone: 1, saturation: 1 })
      const zoomed = f.render({ zoom: 1 })
      const tiny = f.render({ zoom: 0.001 })
      let animation = 0
      let panError = 0
      let grayError = 0
      let toneDelta = 0
      let zoomDelta = 0
      let minAlpha = 255
      let tinyMin = 255
      let tinyMax = 0
      for (let y = 20; y < 170; y++) {
        for (let x = 20; x < 230; x++) {
          const i = (y * 256 + x) * 4
          const j = ((y - 16) * 256 + x - 16) * 4
          for (let c = 0; c < 3; c++) {
            animation += Math.abs(first[i + c] - later[i + c])
            panError = Math.max(panError, Math.abs(first[i + c] - panned[j + c]))
            toneDelta += Math.abs(blue[i + c] - green[i + c])
            zoomDelta += Math.abs(first[i + c] - zoomed[i + c])
          }
          grayError = Math.max(grayError, Math.abs(gray[i] - gray[i + 1]), Math.abs(gray[i + 1] - gray[i + 2]))
          minAlpha = Math.min(minAlpha, first[i + 3], later[i + 3], tiny[i + 3])
          tinyMin = Math.min(tinyMin, tiny[i])
          tinyMax = Math.max(tinyMax, tiny[i])
        }
      }
      f.render()
      return { animation, panError, grayError, toneDelta, zoomDelta, minAlpha, tinyRange: tinyMax - tinyMin,
        image: f.canvas.toDataURL('image/webp', 0.85), stats: f.renderer.stats, failure: f.renderer.failureReason }
    })
    expect(result.failure).toBeFalsy()
    expect(result.minAlpha).toBe(255)
    expect(result.animation).toBeGreaterThan(50000)
    expect(result.panError).toBeLessThanOrEqual(1)
    expect(result.grayError).toBeLessThanOrEqual(1)
    expect(result.toneDelta).toBeGreaterThan(50000)
    expect(result.zoomDelta).toBeGreaterThan(50000)
    expect(result.tinyRange).toBeLessThanOrEqual(1)
    expect(result.stats.topologyBuilds).toBe(1)
    await testInfo.attach(`${backend}-ocean.webp`, { body: Buffer.from(result.image.split(',')[1], 'base64'), contentType: 'image/webp' })
  })

  test(`[E00202] ocean water preserves display density, tile seams and clipped shoreline coverage (${backend})`, async({ page }) => {
    const setup = await openOceanWaterFixture(page, backend)
    test.skip(Boolean(setup.unavailable), setup.unavailable)
    const result = await page.evaluate(() => {
      const f = window.waterFixture
      // Compare resolved wavelengths (the default zoom filters fine waves
      // differently per DPR). Isolate SOT clipping from sandy depth shading.
      f.config.setCoastalShallowsEnabled(false)
      const first = f.render({ zoom: 1 })
      f.resize(3)
      const high = f.render({ zoom: 1 })
      let densityError = 0
      // DPR 3 pixel centres coincide with DPR 1: x*3+1, y*3+1.
      for (let y = 16; y < 176; y++) {
        for (let x = 16; x < 240; x++) {
          const i = (y * 256 + x) * 4
          const j = ((y * 3 + 1) * 768 + x * 3 + 1) * 4
          for (let c = 0; c < 4; c++) densityError = Math.max(densityError, Math.abs(first[i + c] - high[j + c]))
        }
      }
      f.resize(1)
      f.map[6][6].type = 'land'
      f.sotMask[6] = []
      f.sotMask[6][6] = { type: 'water', orientation: 'top-left' }
      f.options.topologyRevision++
      const clipped = f.render({ zoom: 1 })
      // Land cell is at screen (64,64); its top-left water SOT keeps the same phase.
      const inside = f.pixel(clipped, 68, 68)
      const expected = f.pixel(first, 68, 68)
      const outside = f.pixel(clipped, 90, 90)
      const neighbor = f.pixel(clipped, 100, 80)
      return { densityError, inside, expected, outside, neighbor }
    })
    expect(result.densityError).toBeLessThanOrEqual(2)
    expect(result.inside).toEqual(result.expected)
    expect(result.outside[3]).toBe(0)
    expect(result.neighbor[3]).toBe(255)
  })
}

test('[E00203] WebGL and WebGPU ocean shading agree on rendered pixels', async({ page }) => {
  const glSetup = await openOceanWaterFixture(page, 'webgl')
  test.skip(Boolean(glSetup.unavailable), glSetup.unavailable)
  const gl = await page.evaluate(() => Array.from(window.waterFixture.render()))
  const setup = await openOceanWaterFixture(page, 'webgpu')
  test.skip(Boolean(setup.unavailable), setup.unavailable)
  const gpu = await page.evaluate(() => Array.from(window.waterFixture.render()))
  let total = 0
  let maximum = 0
  for (let i = 0; i < gl.length; i++) {
    const delta = Math.abs(gl[i] - gpu[i])
    total += delta
    maximum = Math.max(maximum, delta)
  }
  expect(total / gl.length).toBeLessThan(0.5)
  expect(maximum).toBeLessThanOrEqual(3)
})

test('[E00204] records full-screen DPR 2 water scrolling cost and retained uploads', async({ page }, testInfo) => {
  test.skip(process.env.OCEAN_WATER_BENCHMARK !== '1', 'Opt in with OCEAN_WATER_BENCHMARK=1')
  const setup = await openOceanWaterFixture(page)
  test.skip(Boolean(setup.unavailable), setup.unavailable)
  const result = await page.evaluate(async() => {
    const f = window.waterFixture
    f.resize(2, 1440, 1000)
    f.render()
    const uploadsBefore = f.renderer.stats.topologyUploadBytes
    const heapBefore = performance.memory?.usedJSHeapSize ?? null
    const intervals = []
    const submitTimes = []
    let previous
    for (let i = 0; i < 120; i++) {
      await new Promise(resolve => requestAnimationFrame(timestamp => {
        if (previous !== undefined) intervals.push(timestamp - previous)
        previous = timestamp
        f.scroll.x = (i * 64) % 600
        f.scroll.y = (i * 32) % 1000
        f.options.time = i * 16.667
        const start = performance.now()
        f.renderer.render(f.map, f.scroll, f.canvas, f.options)
        submitTimes.push(performance.now() - start)
        resolve()
      }))
    }
    const gl = f.renderer.gl
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return { intervals, submitTimes, gpu: f.renderer.gpuTiming, uploadsBefore, uploadsAfter: f.renderer.stats.topologyUploadBytes,
      heapBefore, heapAfter: performance.memory?.usedJSHeapSize ?? null, dpr: f.density,
      renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) }
  })
  const report = { ...result, frames: summarizeFrameIntervals(result.intervals), cpuSubmit: summarizeFrameIntervals(result.submitTimes), certification: 'diagnostic-only; run the full game acceptance protocol on qualifying hardware' }
  console.log('OCEAN_WATER_BENCHMARK', JSON.stringify(report))
  await testInfo.attach('ocean-water-performance.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' })
  expect(result.uploadsAfter).toBe(result.uploadsBefore)
  expect(result.intervals.length).toBe(119)
})

// IMP-04f1d4e991c04ec08229cd048ac9665e
test('[E00313] retained current follows a bend, fades into open water and stays anchored on both GPUs', async({ page }) => {
  const samples = []
  for (const backend of ['webgl', 'webgpu']) {
    const setup = await openOceanWaterFixture(page, backend)
    test.skip(Boolean(setup.unavailable), setup.unavailable)
    const result = await page.evaluate(async() => {
      const { setRiverRoute } = await import('/src/game/riverFlow.js')
      const f = window.waterFixture
      const strips = f.map[0].map((_, x) => {
        const lo = 4 + Math.max(0, Math.min(3, x - 8))
        for (let y = 0; y < f.map.length; y++) {
          f.map[y][x].type = x >= 15 || (y >= lo && y < lo + 7) ? 'water' : 'land'
        }
        return { lo, hi: lo + 6 }
      })
      for (let y = 4; y <= 10; y++) f.map[y][7].type = 'street'
      f.resize(1, 640, 384)
      f.options.topologyRevision++
      const original = f.render()
      setRiverRoute(f.map, { across: true, strips })
      f.options.topologyRevision++
      const first = f.render()
      const bytes = f.renderer.stats.topologyUploadBytes
      const shifted = f.render({ x: 141 })
      const later = f.render({ time: 1600 })
      // In the straight reach before the ford, the central wave travels
      // roughly six logical pixels east in 400 ms. Compare with upstream.
      let downstream = 0, upstream = 0, centerMotion = 0, bankMotion = 0
      for (let x = 16; x < 84; x++) for (let y = 104; y < 120; y++) {
        const i = (y * 640 + x) * 4 + 1
        const bank = i - 100 * 640 * 4
        downstream += Math.abs(first[i] - later[i + 6 * 4])
        upstream += Math.abs(first[i] - later[i - 6 * 4])
        centerMotion += Math.abs(first[i] - later[i])
        bankMotion += Math.abs(first[bank] - later[bank])
      }
      const colors = []
      let movement = 0, pan = 0, ocean = 0, signal = 0, ford = 0
      for (let y = 4; y < 380; y += 3) for (let x = 16; x < 640; x += 3) {
        const i = (y * 640 + x) * 4
        if (x >= 96 && x < 128) ford += first[i + 3]
        for (let c = i; c < i + 3; c++) {
          if (x > 545) ocean += Math.abs(first[c] - original[c])
          if (x >= 128 && x < 300) {
            signal += Math.abs(first[c] - original[c])
            movement += Math.abs(first[c] - later[c])
            pan = Math.max(pan, Math.abs(first[c] - shifted[c - 13 * 4]))
            if (y % 12 === 4 && x % 12 === 4) colors.push(first[c])
          }
        }
      }
      const uploads = f.renderer.stats.topologyUploadBytes - bytes
      setRiverRoute(f.map, null)
      f.options.topologyRevision++
      const restored = f.render()
      return { downstream, upstream, bankMotion, centerMotion, movement, pan, signal, ocean, ford, uploads, colors, parity: restored.every((v, i) => original[i] === v) }
    })
    expect(result.downstream).toBeLessThan(result.upstream)
    expect(result.bankMotion).toBeLessThan(result.centerMotion)
    expect(result.parity).toBe(true)
    expect(result.uploads).toBe(0)
    expect(result.ford).toBe(0)
    expect(result.ocean).toBe(0)
    expect(result.signal).toBeGreaterThan(10000)
    expect(result.movement).toBeGreaterThan(10000)
    expect(result.pan).toBeLessThanOrEqual(2)
    samples.push(result.colors)
  }
  expect(samples[0].length).toBeGreaterThan(0)
  expect(Math.max(...samples[0].map((v, i) => Math.abs(v - samples[1][i])))).toBeLessThanOrEqual(2)
})

import { expect, test } from '@playwright/test'

test('[E10014] actual cached neutral compass icons cover both full orientation circles', async({ page }, testInfo) => {
  await page.goto('/docs/changes/2026-12-25-decorative-orientation-demo.html')
  await page.waitForFunction(() => window.decorativeCompassDemo?.ready)
  const result = await page.evaluate(async() => {
    const { createDecorativeOrientationCache, decorativeOrientationIndex } = await import('/src/rendering/decorativeOrientationCache.js')
    const source = window.decorativeCompassDemo.source
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const reports = []
    const tau = Math.PI * 2
    for (const count of [16, 32]) {
      const cache = createDecorativeOrientationCache(source, { pixelSize: 64, angleCount: count })
      let maxError = 0
      let clips = 0
      for (let i = 0; i < count; i++) {
        const angle = i * tau / count + tau / count * 0.2
        ctx.clearRect(0, 0, 64, 64)
        cache.draw(ctx, angle, 32, 32)
        const data = ctx.getImageData(0, 0, 64, 64).data
        let sumX = 0, sumY = 0, pixels = 0
        for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
          const j = (y * 64 + x) * 4
          if ((x === 0 || y === 0 || x === 63 || y === 63) && data[j + 3] > 4) clips++
          // Detect the amber compass-tip marker, not the circular outline.
          if (data[j] > 200 && data[j + 1] > 110 && data[j + 1] < 210 && data[j + 2] < 120 && data[j + 3] > 128) {
            sumX += x + 0.5; sumY += y + 0.5; pixels++
          }
        }
        if (!pixels) throw new Error('Missing decorative compass tip')
        const measured = Math.atan2(sumY / pixels - 32, sumX / pixels - 32)
        const expected = decorativeOrientationIndex(angle, count) * tau / count
        const error = Math.abs(Math.atan2(Math.sin(measured - expected), Math.cos(measured - expected)))
        maxError = Math.max(maxError, error)
      }
      reports.push({ count, maxErrorDegrees: maxError * 180 / Math.PI, clips, estimatedBytes: cache.estimatedBytes })
      cache.dispose()
    }
    return reports
  })
  expect(result.every(row => row.maxErrorDegrees < 2 && row.clips === 0)).toBe(true)
  console.log('Decorative compass pixel measurements:', JSON.stringify(result))
  const path = testInfo.outputPath('decorative-compass-orientations.png')
  await page.screenshot({ path, fullPage: true })
  await testInfo.attach('Decorative compass orientations', { path, contentType: 'image/png' })
})

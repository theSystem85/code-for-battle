import { expect, test } from '@playwright/test'

test('[E11289] illustrated outline stays connected across colors and wraps at fractional density', async({ page }) => {
  await page.goto('/?seed=4&tutorial=0')
  const results = await page.evaluate(async() => {
    const { prepareDisplayContour, drawDisplayContour } = await import('/src/rendering/displayContour.js')
    return [1, 1.5, 3].map(dpr => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 200 * dpr
      const ctx = canvas.getContext('2d')
      ctx.scale(dpr, dpr)
      const samples = [70, 50, 60, 40, 55, 75, 35, 45].map((radius, i) =>
        ({ radius, tone: i % 2 ? 'warm' : 'cool' }))
      const shape = prepareDisplayContour(ctx, samples)
      drawDisplayContour(ctx, shape, 100, 100, dpr)
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const at = (x, y) => 4 * (Math.floor(y * dpr) * canvas.width + Math.floor(x * dpr))
      for (let i = 0; i < 720; i++) {
        const angle = i * Math.PI / 360
        let hit = false
        for (let r = 30; r < 80; r += 0.25) {
          const index = at(100 + r * Math.cos(angle), 100 + r * Math.sin(angle))
          if (pixels[index + 1] > 100 && pixels[index + 3] > 200) hit = true
        }
        if (!hit) return false
      }
      return pixels[at(100, 100) + 3] === 0 && pixels[at(170, 100) + 2] > 180 &&
        pixels[at(135.36, 135.36)] > 180
    })
  })
  expect(results).toEqual([true, true, true])
})

for (const mobile of [false, true]) {
  test('[E11290] authored contour has one uninterrupted outline and clips as its displayed centre scrolls (' + (mobile ? 'phone' : 'desktop') + ')', async({ browser }, info) => {
    const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 844 }, deviceScaleFactor: mobile ? 3 : 1 })
    try {
      await page.goto('/?seed=4&tutorial=0')
      await page.waitForFunction(() => window.gameState?.gameStarted)
      await expect(page.locator('#loadingScreen')).toBeHidden({ timeout: 60000 })
      const report = await page.evaluate(async() => {
        const { prepareDisplayContour, drawDisplayContour } = await import('/src/rendering/displayContour.js')
        const dpr = window.devicePixelRatio
        const canvas = document.createElement('canvas')
        const width = 300, height = 300
        canvas.width = width * dpr
        canvas.height = height * dpr
        canvas.style.cssText = 'width:300px;height:300px;background:#1f2933;display:block'
        const proof = document.createElement('section')
        proof.style.cssText = 'position:fixed;left:8px;top:8px;z-index:2147483647;padding:8px;background:#1f2933;color:white;font:14px sans-serif'
        proof.textContent = 'Illustrative authored display radii (not a live unit range)'
        proof.append(canvas)
        document.body.append(proof)
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.scale(dpr, dpr)
        const radii = [105,105,105,78,78,52,52,78,95,95,73,73,52,52,78,105]
        const samples = radii.map(radius => ({ radius, tone: radius > 90 ? 'raised' : radius < 60 ? 'lowered' : 'neutral' }))
        const shape = prepareDisplayContour(ctx, samples)
        const draw = (x, y) => {
          ctx.clearRect(0, 0, width, height)
          drawDisplayContour(ctx, shape, x, y, dpr)
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data
        }
        const at = (data, x, y) => Array.from(data.subarray(4 * (Math.floor(y * dpr) * canvas.width + Math.floor(x * dpr)), 4 * (Math.floor(y * dpr) * canvas.width + Math.floor(x * dpr)) + 4))
        const full = draw(150, 150)
        let continuous = true
        for (let i = 0; i < 720; i++) {
          const angle = i * Math.PI / 360
          let first = Infinity, last = -Infinity
          for (let radius = 46; radius < 112; radius += 0.25) {
            const pixel = at(full, 150 + radius * Math.cos(angle), 150 + radius * Math.sin(angle))
            // One narrow stroke per radial slice; a subpixel antialias
            // dip is allowed, but not a second range ring.
            const present = pixel[1] > 80 && pixel[3] > 160
            if (present) { first = Math.min(first, radius); last = Math.max(last, radius) }
          }
          if (!Number.isFinite(first) || last - first > 12) continuous = false
        }
        const offscreen = draw(-160, 150)
        let unseen = true
        for (let i = 3; i < offscreen.length; i += 4) if (offscreen[i]) unseen = false
        const cropped = draw(-40, 150)
        let visible = false
        for (let i = 3; i < cropped.length; i += 4) if (cropped[i]) visible = true
        draw(150,150)
        return { continuous, unseen, visible, interior: at(full,150,150)[3], raised: at(full,255,150), dpr }
      })
      expect(report).toMatchObject({ continuous: true, unseen: true, visible: true, interior: 0, dpr: mobile ? 3 : 1 })
      expect(report.raised[0]).toBeGreaterThan(200)
      await page.screenshot({ path: info.outputPath('authored-contour.png') })
    } finally { await page.close() }
  })
}

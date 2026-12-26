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

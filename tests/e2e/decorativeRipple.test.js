import { expect, test } from '@playwright/test'

test('[E10000] decorative ripple demo draws directional arcs and full rings with smooth fade', async({ page }) => {
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.goto('/docs/changes/2026-12-25-decorative-ripple-demo.html')
  await expect(page.getByRole('heading', { name: 'Decorative pond ripples' })).toBeVisible()
  const result = await page.evaluate(async() => {
    const { drawDecorativeRipple } = await import('/src/rendering/decorativeRipple.js')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 160
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const base = { x: 80, y: 80, progress: 0.5, startRadius: 20, endRadius: 60, strokeWidth: 6, color: '#0088ff' }
    const alpha = (x, y) => ctx.getImageData(x, y, 1, 1).data[3]
    drawDecorativeRipple(ctx, base)
    const ring = [alpha(120, 80), alpha(80, 120), alpha(40, 80), alpha(80, 40)]
    const center = alpha(80, 80)
    ctx.clearRect(0, 0, 160, 160)
    drawDecorativeRipple(ctx, { ...base, direction: Math.PI / 2, span: Math.PI / 2 })
    const arc = [alpha(120, 80), alpha(80, 120), alpha(40, 80), alpha(80, 40)]
    const late = []
    for (const progress of [0.2, 0.5, 0.9]) {
      ctx.clearRect(0, 0, 160, 160)
      drawDecorativeRipple(ctx, { ...base, progress, startRadius: 40, endRadius: 40 })
      late.push(alpha(120, 80))
    }
    ctx.clearRect(0, 0, 160, 160)
    const disabled = drawDecorativeRipple(ctx, { ...base, enabled: false })
    return { ring, center, arc, late, disabled, disabledAlpha: alpha(120, 80), alphaAfter: ctx.globalAlpha, lineWidthAfter: ctx.lineWidth }
  })
  expect(result.ring.every(value => value >= 120)).toBe(true)
  expect(result.center).toBe(0)
  expect(result.arc[1]).toBeGreaterThanOrEqual(120)
  expect([result.arc[0], result.arc[2], result.arc[3]]).toEqual([0, 0, 0])
  expect(result.late[0]).toBeGreaterThan(result.late[1])
  expect(result.late[1]).toBeGreaterThan(result.late[2])
  expect(result.disabled).toBe(false)
  expect(result.disabledAlpha).toBe(0)
  expect(result.alphaAfter).toBe(1)
  expect(result.lineWidthAfter).toBe(1)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Animate once' }).click()
  await expect(page.locator('#progress')).toHaveValue('45')
})

test('[E10001] matched small Canvas ripple workload preserves baseline pixels', async({ page }) => {
  await page.goto('/docs/changes/2026-12-25-decorative-ripple-demo.html')
  const sample = await page.evaluate(async() => {
    const { drawDecorativeRipple } = await import('/src/rendering/decorativeRipple.js')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')
    // Same stylized half-progress ring and arc geometry and stroke parameters.
    const rings = Array.from({ length: 16 }, (_, index) => ({
      x: 32 + (index % 4) * 64, y: 32 + Math.floor(index / 4) * 64,
      progress: 0.5, startRadius: 8, endRadius: 40, strokeWidth: 2 + index % 3,
      span: index % 2 ? Math.PI : Math.PI * 2, direction: 0, color: '#b7ebff'
    }))
    function baseline(ring) {
      ctx.save()
      ctx.globalAlpha *= 0.5
      ctx.strokeStyle = ring.color
      ctx.lineWidth = ring.strokeWidth
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.arc(ring.x, ring.y, 24, -ring.span / 2, ring.span / 2)
      ctx.stroke()
      ctx.restore()
    }
    function run(draw, frames) {
      const start = performance.now()
      for (let frame = 0; frame < frames; frame++) {
        ctx.clearRect(0, 0, 256, 256)
        for (const ring of rings) draw(ring)
      }
      // A tiny readback ensures submitted Canvas drawing has completed.
      ctx.getImageData(0, 0, 1, 1)
      return performance.now() - start
    }
    const helper = ring => drawDecorativeRipple(ctx, ring)
    run(baseline, 1); run(helper, 1)
    run(baseline, 1)
    const baselinePixels = ctx.getImageData(0, 0, 256, 256).data
    run(helper, 1)
    const helperPixels = ctx.getImageData(0, 0, 256, 256).data
    const equal = baselinePixels.every((pixel, index) => pixel === helperPixels[index])
    const timings = []
    for (let iteration = 0; iteration < 3; iteration++) {
      const first = iteration % 2 === 0
      if (first) timings.push({ baselineMs: run(baseline, 24), helperMs: run(helper, 24) })
      else {
        const helperMs = run(helper, 24)
        timings.push({ baselineMs: run(baseline, 24), helperMs })
      }
    }
    return { equal, timings, framesPerCell: 24, ringsPerFrame: 16 }
  })
  expect(sample.equal).toBe(true)
  console.log('Decorative ripple small matched Canvas sample:', JSON.stringify(sample))
})

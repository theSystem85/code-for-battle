import { test, expect } from '@playwright/test'

// Synthetic, civilian-neutral Canvas fixture. No simulation or unit capability involved.
test('[E09301] land-slot dots are drawn behind overlapping sprite artwork without losing free-dot visibility', async({ page }) => {
  await page.route('**/synthetic-marker-test.html', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><canvas width="96" height="48"></canvas>'
  }))
  await page.goto('/synthetic-marker-test.html')
  const result = await page.evaluate(async() => {
    const { MovementTargetRenderer } = await import('/src/rendering/movementTargetRenderer.js')
    const renderer = new MovementTargetRenderer()
    const ctx = document.querySelector('canvas').getContext('2d')
    const pixel = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data)
    ctx.fillStyle = '#777'
    ctx.fillRect(0, 0, 96, 48)
    renderer.landingSpotSelection.push({})
    renderer.landingSpots.push(
      { kind: 'helipad', worldX: 24, worldY: 24 },
      { kind: 'airstrip', worldX: 72, worldY: 24 }
    )
    renderer.renderLandingSpots(ctx, { x: 0, y: 0 })
    const freeBefore = pixel(72, 24)
    // Synthetic opaque sprite overlaps the first dot; the second remains visible.
    ctx.fillStyle = '#204080'
    ctx.fillRect(14, 14, 20, 20)
    renderer.renderLandingSpots(ctx, { x: 0, y: 0 }, true)
    return { covered: pixel(24, 24), freeBefore, freeAfter: pixel(72, 24) }
  })
  expect(result.covered).toEqual([32, 64, 128, 255])
  expect(result.freeAfter).toEqual(result.freeBefore)
  expect(result.freeAfter[1]).toBeGreaterThan(result.freeAfter[0])
})

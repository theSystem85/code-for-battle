import { expect, test } from '@playwright/test'

const preview = '/docs/changes/2026-12-25-launch-base-4x4-scale-preview.html'

test('[E10020] draws approved artwork at equal camera scales in non-overlapping neutral layout rectangles', async({ page }) => {
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.goto(preview)
  await page.waitForFunction(() => !!window.__launchScaleFixture)
  const receipt = await page.evaluate(() => window.__launchScaleFixture)
  expect(receipt.imageSizes).toEqual([[192,192],[192,192]])
  expect(receipt.recorded).toEqual({ width: 3, height: 3 })
  const display = await page.evaluate(() => ['current','proposed','current2','proposed2'].map(id => document.getElementById(id).getBoundingClientRect().width))
  expect(display).toEqual([288,288,576,576])
  for (const [key, layout] of Object.entries(receipt.layoutsDrawn)) {
    const zoom = key.endsWith('2') ? 2 : 1
    const side = key.startsWith('proposed') ? 128 : 96
    expect(layout.firstRect.width).toBe(96 * zoom)
    expect(layout.secondRect.width).toBe(side * zoom)
    expect(layout.firstRect.x + layout.firstRect.width).toBeLessThanOrEqual(layout.secondRect.x)
  }
  for (const [key, bounds] of Object.entries(receipt.artworkBounds)) {
    const side = key === 'proposed' ? 128 : 96
    expect(bounds.width).toBeGreaterThan(0)
    expect(bounds.height).toBeGreaterThan(0)
    expect(bounds.minX).toBeGreaterThan(0)
    expect(bounds.minY).toBeGreaterThan(0)
    expect(bounds.maxX).toBeLessThan(side - 1)
    expect(bounds.maxY).toBeLessThan(side - 1)
  }
})

test('[E10021] decodes the unchanged prepared launch-base tiers at their recorded 3×3 size', async({ page }) => {
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.goto(preview)
  const receipt = await page.evaluate(async() => {
    const manifest = await fetch('/images/prepared/sprite-manifest.json').then(response => response.json())
    const entry = manifest.entries.find(item => item.id === 'building:rocketLaunchBase:base')
    const sizes = await Promise.all(entry.variants.map(async variant => {
      const image = new Image(); image.src = variant.path; await image.decode()
      return [image.naturalWidth, image.naturalHeight, variant.backingWidth, variant.backingHeight]
    }))
    return { logical: [entry.logicalWidth, entry.logicalHeight], center: entry.anchors.center, sizes }
  })
  expect(receipt.logical).toEqual([96,96])
  expect(receipt.center).toEqual({ x: 48, y: 48 })
  expect(receipt.sizes).toEqual([[96,96,96,96],[192,192,192,192],[288,288,288,288]])
})

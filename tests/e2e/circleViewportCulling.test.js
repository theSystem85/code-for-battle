import { expect, test } from '@playwright/test'

// BUG-e820b6ba1d634342bdad4f1158c8c7cc — real-browser Canvas fixture.
// Synthetic neutral circles only: no units, weapons, targets, firing, selection
// or gameplay state. Every case is plain geometry (centre, radius, viewport,
// scroll, zoom, diameter) verified against real rasterised pixels and an
// independent dense-sampling ground truth.

const FIXTURE = '/docs/changes/2026-12-25-circle-viewport-culling-demo.html'
const VW = 640
const VH = 400

test.beforeEach(async({ page }) => {
  // No audio anywhere in this fixture; block any media request defensively.
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.goto(FIXTURE)
  await page.waitForFunction(() => Boolean(window.__circleViewportFixture))
})

test('[E10015] keeps edge and corner rings visible while their bounds intersect and culls whole rings outside', async({ page }) => {
  const results = await page.evaluate(({ VW, VH }) => {
    const fixture = window.__circleViewportFixture
    const base = { vw: VW, vh: VH, scrollX: 0, scrollY: 0, zoom: 1, margin: 1 }
    const cases = [
      // Anchor centre offscreen, ring crosses the edge: must stay visible.
      { label: 'left', expectVisible: true, expectPixels: true, offscreen: true, ...base, wx: -30, wy: 200, wr: 100 },
      { label: 'right', expectVisible: true, expectPixels: true, offscreen: true, ...base, wx: VW + 30, wy: 200, wr: 100 },
      { label: 'top', expectVisible: true, expectPixels: true, offscreen: true, ...base, wx: 320, wy: -30, wr: 100 },
      { label: 'bottom', expectVisible: true, expectPixels: true, offscreen: true, ...base, wx: 320, wy: VH + 30, wr: 100 },
      { label: 'corner-tl', expectVisible: true, expectPixels: true, offscreen: true, ...base, wx: -25, wy: -25, wr: 100 },
      { label: 'corner-tr', expectVisible: true, expectPixels: true, offscreen: true, ...base, wx: VW + 25, wy: -25, wr: 100 },
      { label: 'corner-bl', expectVisible: true, expectPixels: true, offscreen: true, ...base, wx: -25, wy: VH + 25, wr: 100 },
      { label: 'corner-br', expectVisible: true, expectPixels: true, offscreen: true, ...base, wx: VW + 25, wy: VH + 25, wr: 100 },
      // Anchor centre offscreen and ring wholly outside: must be culled.
      { label: 'left-far', expectVisible: false, expectPixels: false, offscreen: true, ...base, wx: -200, wy: 200, wr: 50 },
      { label: 'right-far', expectVisible: false, expectPixels: false, offscreen: true, ...base, wx: VW + 200, wy: 200, wr: 50 },
      { label: 'top-far', expectVisible: false, expectPixels: false, offscreen: true, ...base, wx: 320, wy: -200, wr: 50 },
      { label: 'bottom-far', expectVisible: false, expectPixels: false, offscreen: true, ...base, wx: 320, wy: VH + 200, wr: 50 },
      { label: 'corner-far', expectVisible: false, expectPixels: false, offscreen: true, ...base, wx: -200, wy: -200, wr: 50 },
      // Centre on screen: visible.
      { label: 'centre', expectVisible: true, expectPixels: true, offscreen: false, ...base, wx: 320, wy: 200, wr: 100 },
      // Ring around a centre inside the viewport but larger than the viewport:
      // the ring itself lies wholly outside, so it is culled (viewport in hole).
      { label: 'viewport-in-ring', expectVisible: false, expectPixels: false, offscreen: false, ...base, wx: 320, wy: 200, wr: 1000 }
    ]
    return cases.map(spec => {
      const { label, expectVisible, expectPixels, offscreen, ...args } = spec
      const r = fixture.runCase(args)
      return { label, expectVisible, expectPixels, offscreen, ...r }
    })
  }, { VW, VH })

  for (const r of results) {
    expect(r.intersects, `${r.label} visibility`).toBe(r.expectVisible)
    expect(r.centerOffscreen, `${r.label} anchor offscreen`).toBe(r.offscreen)
    if (r.expectPixels) {
      expect(r.pixels, `${r.label} paints pixels`).toBeGreaterThan(0)
    } else {
      expect(r.pixels, `${r.label} paints nothing`).toBe(0)
    }
    // Independent dense-sampling ground truth agrees with the helper.
    expect(r.ground, `${r.label} ground truth`).toBe(r.expectVisible)
  }

  // The core acceptance criterion: an offscreen anchor whose ring still crosses
  // the viewport keeps rendering real pixels.
  const edgeVisible = results.filter(r => r.offscreen && r.expectVisible)
  expect(edgeVisible.length).toBeGreaterThanOrEqual(8)
  for (const r of edgeVisible) expect(r.pixels).toBeGreaterThan(0)
})

test('[E10016] scrolling a ring outward culls it exactly when its bounds leave the viewport', async({ page }) => {
  const sweep = await page.evaluate(({ VW, VH }) => {
    const fixture = window.__circleViewportFixture
    const steps = []
    // Zoom 1 makes scroll a pure translation: screen centre = world - scroll.
    for (let scrollX = 20; scrollX <= 220; scrollX += 10) {
      const r = fixture.runCase({ vw: VW, vh: VH, scrollX, scrollY: 0, zoom: 1, wx: 0, wy: 200, wr: 100, margin: 1 })
      steps.push({ scrollX, intersects: r.intersects, pixels: r.pixels, ground: r.ground })
    }
    return steps
  }, { VW, VH })

  let seenCulled = false
  for (const step of sweep) {
    // Decision always matches what is actually rasterised and the ground truth.
    expect(step.intersects, `scroll ${step.scrollX} matches pixels`).toBe(step.pixels > 0)
    expect(step.intersects, `scroll ${step.scrollX} matches ground`).toBe(step.ground)
    if (!step.intersects) seenCulled = true
    // Monotonic: once culled by outward scroll, it stays culled.
    if (seenCulled) expect(step.intersects, `scroll ${step.scrollX} stays culled`).toBe(false)
  }
  // The sweep must contain both a visible and a culled phase.
  expect(sweep.some(s => s.intersects)).toBe(true)
  expect(sweep.some(s => !s.intersects)).toBe(true)
})

test('[E10017] various scroll, zoom and diameter combinations match independent ground truth', async({ page }) => {
  const sample = await page.evaluate(({ VW, VH }) => {
    const fixture = window.__circleViewportFixture
    const out = []
    const scrolls = [-120, 0, 160]
    const zooms = [0.5, 1, 1.75]
    const diameters = [60, 180, 420]
    for (const scrollX of scrolls) {
      for (const zoom of zooms) {
        for (const diameter of diameters) {
          // Place the anchor near the left edge in world space.
          const wx = -diameter / 2 + 10
          const wy = VH / 2
          const screenX = (wx - scrollX) * zoom
          const screenY = (wy) * zoom
          const screenRadius = (diameter / 2) * zoom
          const margin = 1
          // Skip configurations within 3px of either ring boundary so the
          // sampling ground truth is unambiguous.
          const dist = Math.hypot(screenX - (screenX < 0 ? 0 : (screenX > VW ? VW : screenX)),
            screenY - (screenY < 0 ? 0 : (screenY > VH ? VH : screenY)))
          const far = Math.max(
            Math.hypot(screenX, screenY), Math.hypot(screenX - VW, screenY),
            Math.hypot(screenX, screenY - VH), Math.hypot(screenX - VW, screenY - VH))
          const nearOuter = Math.abs(dist - (screenRadius + margin))
          const nearInner = Math.abs(far - Math.max(0, screenRadius - margin))
          if (nearOuter < 3 || nearInner < 3) continue
          const r = fixture.runCase({ vw: VW, vh: VH, scrollX, scrollY: 0, zoom, wx, wy, wr: diameter / 2, margin })
          out.push({ scrollX, zoom, diameter, intersects: r.intersects, pixels: r.pixels, ground: r.ground })
        }
      }
    }
    return out
  }, { VW, VH })

  expect(sample.length).toBeGreaterThan(10)
  for (const s of sample) {
    expect(s.intersects, `combo ${s.scrollX}/${s.zoom}/${s.diameter} matches ground`).toBe(s.ground)
    expect(s.pixels > 0, `combo ${s.scrollX}/${s.zoom}/${s.diameter} matches pixels`).toBe(s.intersects)
  }
  // The matrix must exercise both visible and culled outcomes.
  expect(sample.some(s => s.intersects)).toBe(true)
  expect(sample.some(s => !s.intersects)).toBe(true)
})

test('[E10018] filled disc overlays stay visible by their bounds and cull when wholly outside', async({ page }) => {
  const results = await page.evaluate(({ VW, VH }) => {
    const fixture = window.__circleViewportFixture
    const base = { vw: VW, vh: VH, scrollX: 0, scrollY: 0, zoom: 1, margin: 1, mode: 'disc' }
    return [
      { label: 'inside', expectVisible: true, ...base, wx: 320, wy: 200, wr: 100 },
      { label: 'edge', expectVisible: true, ...base, wx: -40, wy: 200, wr: 100 },
      { label: 'containing', expectVisible: true, ...base, wx: 320, wy: 200, wr: 2000 },
      { label: 'outside', expectVisible: false, ...base, wx: -300, wy: 200, wr: 60 },
      { label: 'corner-outside', expectVisible: false, ...base, wx: VW + 300, wy: VH + 300, wr: 60 }
    ].map(spec => {
      const { label, expectVisible, ...args } = spec
      const r = fixture.runCase(args)
      return { label, expectVisible, ...r }
    })
  }, { VW, VH })

  for (const r of results) {
    expect(r.intersects, `${r.label} visibility`).toBe(r.expectVisible)
    if (r.expectVisible) expect(r.pixels, `${r.label} paints`).toBeGreaterThan(0)
    else expect(r.pixels, `${r.label} paints nothing`).toBe(0)
  }
})

test('[E10019] draws a selected own ordinary service ring once and skips a base already included', async({ page }) => {
  const results = await page.evaluate(() => {
    const run = window.__ordinaryServiceCircleFixture
    const visible = run()
    const included = run({ included: true })
    const outer = run({ x: -20 })
    const restored = run()
    return { visible, included, outer, restored }
  })
  expect(results.visible.count).toBeGreaterThan(0)
  expect(results.visible.maxAlpha).toBeLessThanOrEqual(115)
  expect(results.included.count).toBe(0)
  expect(results.outer.count).toBe(0)
  expect(results.restored).toEqual(results.visible)
  expect(results.visible.unchanged).toBe(true)
})

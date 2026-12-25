import { describe, expect, it } from 'vitest'
import { circleDiscIntersectsViewport, circleRingIntersectsViewport } from '../../src/rendering/circleViewport.js'

// BUG-e820b6ba1d634342bdad4f1158c8c7cc — synthetic neutral circles only.
// No weapon ranges, targets or gameplay objects: every case below is plain
// geometry (center, radius, viewport rectangle, margin).

const VIEW_W = 800
const VIEW_H = 600

describe('circleDiscIntersectsViewport', () => {
  it('[U10055] keeps a circle whose bounds intersect any viewport edge, corner or the interior', () => {
    // Center on each edge midpoint, slightly outside, radius reaches in.
    expect(circleDiscIntersectsViewport(400, -10, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(400, VIEW_H + 10, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(-10, 300, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(VIEW_W + 10, 300, 20, VIEW_W, VIEW_H)).toBe(true)
    // Diagonal corner approaches.
    expect(circleDiscIntersectsViewport(-10, -10, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(VIEW_W + 10, -10, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(-10, VIEW_H + 10, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(VIEW_W + 10, VIEW_H + 10, 20, VIEW_W, VIEW_H)).toBe(true)
    // Anchor center far offscreen while a large circle still crosses the viewport.
    expect(circleDiscIntersectsViewport(-1184, 300, 1152 + 40, VIEW_W, VIEW_H)).toBe(true)
    // Interior and containing circle.
    expect(circleDiscIntersectsViewport(400, 300, 5, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(400, 300, 5000, VIEW_W, VIEW_H)).toBe(true)
  })

  it('[U10056] culled only once the whole circle leaves the viewport', () => {
    expect(circleDiscIntersectsViewport(-25, 300, 20, VIEW_W, VIEW_H)).toBe(false)
    expect(circleDiscIntersectsViewport(VIEW_W + 25, 300, 20, VIEW_W, VIEW_H)).toBe(false)
    expect(circleDiscIntersectsViewport(400, -25, 20, VIEW_W, VIEW_H)).toBe(false)
    expect(circleDiscIntersectsViewport(400, VIEW_H + 25, 20, VIEW_W, VIEW_H)).toBe(false)
    // Diagonally outside beyond the corner reach.
    expect(circleDiscIntersectsViewport(-30, -30, 20, VIEW_W, VIEW_H)).toBe(false)
    expect(circleDiscIntersectsViewport(VIEW_W + 30, VIEW_H + 30, 20, VIEW_W, VIEW_H)).toBe(false)
  })

  it('[U10057] treats exact tangency as visible', () => {
    // Nearest viewport point is exactly one radius away.
    expect(circleDiscIntersectsViewport(-24, 300, 24, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(-32, 300, 32, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(0, -30, 30, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(-30, 0, 30, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(VIEW_W, VIEW_H, 0, VIEW_W, VIEW_H)).toBe(true)
    // One pixel short of tangency is culled.
    expect(circleDiscIntersectsViewport(-24, 300, 23, VIEW_W, VIEW_H)).toBe(false)
  })

  it('[U10058] honors the margin as extra painted radius', () => {
    // Circle 25 px outside with margin 30 reaches in; margin 20 does not.
    expect(circleDiscIntersectsViewport(-25, 300, 0, VIEW_W, VIEW_H, 30)).toBe(true)
    expect(circleDiscIntersectsViewport(-25, 300, 0, VIEW_W, VIEW_H, 20)).toBe(false)
    expect(circleDiscIntersectsViewport(-40, 300, 10, VIEW_W, VIEW_H, 35)).toBe(true)
    expect(circleDiscIntersectsViewport(-40, 300, 10, VIEW_W, VIEW_H, 29)).toBe(false)
  })

  it('[U10059] supports scroll and zoom by shifting centers and scaling radii', () => {
    // Same world circle at different scroll offsets: center shifts 1:1.
    expect(circleDiscIntersectsViewport(100 - 500, 300, 600, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(100 - 800, 300, 600, VIEW_W, VIEW_H)).toBe(false)
    // Zoomed-in (larger effective radius) keeps the circle visible from farther.
    expect(circleDiscIntersectsViewport(-700, 300, 700, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(-700, 300, 699, VIEW_W, VIEW_H)).toBe(false)
    // Zero radius still follows its center.
    expect(circleDiscIntersectsViewport(0, 300, 0, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(-1, 300, 0, VIEW_W, VIEW_H)).toBe(false)
    expect(circleDiscIntersectsViewport(VIEW_W + 1, 300, 0, VIEW_W, VIEW_H)).toBe(false)
  })

  it('[U10060] never culls on unknown viewport or invalid circle values', () => {
    expect(circleDiscIntersectsViewport(-5000, -5000, 10, 0, 600)).toBe(true)
    expect(circleDiscIntersectsViewport(-5000, -5000, 10, VIEW_W, 0)).toBe(true)
    expect(circleDiscIntersectsViewport(-5000, -5000, 10, -1, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(Number.NaN, 300, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(400, Number.NaN, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(400, 300, Number.NaN, VIEW_W, VIEW_H)).toBe(true)
    expect(circleDiscIntersectsViewport(400, 300, -5, VIEW_W, VIEW_H)).toBe(true)
  })
})

describe('circleRingIntersectsViewport', () => {
  it('[U10061] keeps a ring while any part of it intersects the viewport', () => {
    expect(circleRingIntersectsViewport(400, -10, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(400, VIEW_H + 10, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(-10, 300, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(VIEW_W + 10, 300, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(-10, -10, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(VIEW_W + 10, VIEW_H + 10, 20, VIEW_W, VIEW_H)).toBe(true)
    // Center inside the viewport: the ring crosses it whenever it is large enough.
    expect(circleRingIntersectsViewport(400, 300, 100, VIEW_W, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(400, 300, 500, VIEW_W, VIEW_H)).toBe(true)
    // Huge ring far offscreen still crosses the viewport.
    expect(circleRingIntersectsViewport(-1184, 300, 1152 + 40, VIEW_W, VIEW_H)).toBe(true)
  })

  it('[U10062] culled once the ring leaves the viewport entirely', () => {
    expect(circleRingIntersectsViewport(-25, 300, 20, VIEW_W, VIEW_H)).toBe(false)
    expect(circleRingIntersectsViewport(400, VIEW_H + 25, 20, VIEW_W, VIEW_H)).toBe(false)
    expect(circleRingIntersectsViewport(-30, -30, 20, VIEW_W, VIEW_H)).toBe(false)
  })

  it('[U10063] culled when the viewport lies wholly inside the ring hole', () => {
    // Farthest corner is hypot(400, 300) = 500 from the centered ring.
    expect(circleRingIntersectsViewport(400, 300, 600, VIEW_W, VIEW_H)).toBe(false)
    expect(circleRingIntersectsViewport(400, 300, 501, VIEW_W, VIEW_H)).toBe(false)
    // Exact tangency at the farthest corner stays visible.
    expect(circleRingIntersectsViewport(400, 300, 500, VIEW_W, VIEW_H)).toBe(true)
    // A ring around a center just outside keeps its near side visible.
    expect(circleRingIntersectsViewport(-100, 300, 150, VIEW_W, VIEW_H)).toBe(true)
  })

  it('[U10064] treats exact tangency and stroke margins consistently', () => {
    expect(circleRingIntersectsViewport(-30, 0, 30, VIEW_W, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(0, -30, 30, VIEW_W, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(VIEW_W, 0, 0, VIEW_W, VIEW_H)).toBe(true)
    // Margin acts as stroke half-width plus antialiasing on both edges.
    expect(circleRingIntersectsViewport(-25, 300, 20, VIEW_W, VIEW_H, 6)).toBe(true)
    expect(circleRingIntersectsViewport(-31, 300, 20, VIEW_W, VIEW_H, 6)).toBe(false)
    // Inside-hole culling also relaxes by the margin: the stroke band [499, 511]
    // still reaches the 500 px corner, while a 507 px ring leaves a 501 px hole.
    expect(circleRingIntersectsViewport(400, 300, 505, VIEW_W, VIEW_H, 6)).toBe(true)
    expect(circleRingIntersectsViewport(400, 300, 507, VIEW_W, VIEW_H, 6)).toBe(false)
    expect(circleRingIntersectsViewport(400, 300, 499, VIEW_W, VIEW_H, 6)).toBe(true)
    // Margin at least the radius removes the hole test entirely.
    expect(circleRingIntersectsViewport(400, 300, 10, VIEW_W, VIEW_H, 12)).toBe(true)
  })

  it('[U10065] never culls on unknown viewport or invalid ring values', () => {
    expect(circleRingIntersectsViewport(-5000, 300, 20, 0, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(-5000, 300, 20, VIEW_W, -2)).toBe(true)
    expect(circleRingIntersectsViewport(Number.NaN, 300, 20, VIEW_W, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(400, 300, -5, VIEW_W, VIEW_H)).toBe(true)
    expect(circleRingIntersectsViewport(-5000, 300, 20, VIEW_W, VIEW_H, -1)).toBe(true)
    expect(circleRingIntersectsViewport(-5000, 300, 20, VIEW_W, VIEW_H, Number.NaN)).toBe(true)
  })

  it('[U10066] ring visibility is never stricter than disc visibility', () => {
    // A visible ring must also pass the filled-bounds test for the same circle.
    const cases = [
      [400, -10, 20], [-10, 300, 20], [400, 300, 100], [400, 300, 5000],
      [-1184, 300, 1154], [0, 0, 10], [VIEW_W, VIEW_H, 30]
    ]
    for (const [x, y, r] of cases) {
      if (circleRingIntersectsViewport(x, y, r, VIEW_W, VIEW_H, 2)) {
        expect(circleDiscIntersectsViewport(x, y, r, VIEW_W, VIEW_H, 2)).toBe(true)
      }
    }
  })
})

describe('circle viewport culling against an independent reference', () => {
  // Deterministic integer sweep (no RNG state, no allocation-sensitive loops).
  // The reference uses a different formulation: point-to-rectangle gap distance
  // and farthest-corner distance instead of clamped nearest points.
  const refGap = (cx, cy) => {
    const dx = Math.max(-cx, cx - VIEW_W, 0)
    const dy = Math.max(-cy, cy - VIEW_H, 0)
    return Math.hypot(dx, dy)
  }
  const refFarthest = (cx, cy) => Math.max(
    Math.hypot(cx, cy),
    Math.hypot(cx - VIEW_W, cy),
    Math.hypot(cx, cy - VIEW_H),
    Math.hypot(cx - VIEW_W, cy - VIEW_H)
  )
  const refDisc = (cx, cy, r, m) => refGap(cx, cy) <= r + m
  const refRing = (cx, cy, r, m) => {
    const inside = cx >= 0 && cx <= VIEW_W && cy >= 0 && cy <= VIEW_H
    if (!(refFarthest(cx, cy) >= r - m)) return false
    return inside || refGap(cx, cy) <= r + m
  }

  it('[U10067] matches the reference across edges, corners, scrolls, zooms and diameters', () => {
    // LCG over integer geometry; viewports stay fixed for the reference forms.
    let seed = 20261225
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    let discChecks = 0
    let ringChecks = 0
    for (let i = 0; i < 4000; i++) {
      const cx = Math.round((next() - 0.35) * 2400)
      const cy = Math.round((next() - 0.35) * 2000)
      const r = Math.round(next() * 1400)
      const m = Math.floor(next() * 4)
      expect(circleDiscIntersectsViewport(cx, cy, r, VIEW_W, VIEW_H, m)).toBe(refDisc(cx, cy, r, m))
      discChecks++
      expect(circleRingIntersectsViewport(cx, cy, r, VIEW_W, VIEW_H, m)).toBe(refRing(cx, cy, r, m))
      ringChecks++
    }
    // Zoom sweep: one world circle rendered at several display scales.
    for (const zoom of [0.25, 0.5, 1, 2, 4]) {
      for (const scroll of [-900, -300, 0, 250, 900]) {
        const cx = (200 - scroll) * zoom
        const cy = (150 - scroll / 2) * zoom
        const r = 120 * zoom
        expect(circleRingIntersectsViewport(cx, cy, r, VIEW_W, VIEW_H, 1)).toBe(
          refRing(cx, cy, r, 1)
        )
        ringChecks++
      }
    }
    expect(discChecks).toBe(4000)
    expect(ringChecks).toBe(4000 + 25)
  })
})

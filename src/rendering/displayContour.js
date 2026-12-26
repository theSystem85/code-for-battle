// Complete, equally spaced clockwise display samples starting at three o'clock.
// Prepare once per input change. Never bridge missing sectors.
const solid = []
// The elevation palette matches the existing ordinary-land HUD. Legacy
// generic illustration tones remain supported. No radius is derived here.
const colors = { cool: '#56b4e9', neutral: '#e8f4ff', warm: '#ffcb47', raised: '#ffe459', lowered: '#ff933e' }

export function contourGeometry(samples) {
  if (!Array.isArray(samples) || samples.length < 4 || samples.length > 512) return []
  const step = 2 * Math.PI / samples.length
  const handle = 4 / 3 * Math.tan(step / 4)
  const knots = []
  for (const sample of samples) {
    if (!Number.isFinite(sample?.radius) || sample.radius <= 0 || !Object.hasOwn(colors, sample.tone)) return []
    const angle = knots.length * step
    const x = sample.radius * Math.cos(angle)
    const y = sample.radius * Math.sin(angle)
    knots.push({ x, y, color: colors[sample.tone] })
  }
  // Matching tangent handles at each knot, including the wraparound join.
  return knots.map((a, i) => {
    const b = knots[(i + 1) % knots.length]
    const x1 = a.x - handle * a.y
    const y1 = a.y + handle * a.x
    const x2 = b.x + handle * b.y
    const y2 = b.y - handle * b.x
    return { a, b, x1, y1, x2, y2,
      left: Math.min(a.x, b.x, x1, x2), right: Math.max(a.x, b.x, x1, x2),
      top: Math.min(a.y, b.y, y1, y2), bottom: Math.max(a.y, b.y, y1, y2) }
  })
}

export function prepareDisplayContour(ctx, samples) {
  const geometry = contourGeometry(samples)
  const closedPath = new globalThis.Path2D()
  if (geometry.length) {
    closedPath.moveTo(geometry[0].a.x, geometry[0].a.y)
    for (const { b, x1, y1, x2, y2 } of geometry) closedPath.bezierCurveTo(x1, y1, x2, y2, b.x, b.y)
    closedPath.closePath()
  }
  const segments = geometry.map(segment => {
    const { a, b, x1, y1, x2, y2 } = segment
    const path = new globalThis.Path2D()
    path.moveTo(a.x, a.y)
    path.bezierCurveTo(x1, y1, x2, y2, b.x, b.y)
    const paint = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
    paint.addColorStop(0, a.color)
    paint.addColorStop(1, b.color)
    return { ...segment, path, paint }
  })
  // One closed path gives the uninterrupted silhouette a single keyline.
  // Individual coloured spans remain available for conservative clipping.
  segments.closedPath = closedPath
  return segments
}

// Context already scaled to effective DPR. Cull the Bezier control hull
// against the backing store, including the keyline and one antialias pixel.
export function drawDisplayContour(ctx, segments, cx, cy, dpr) {
  if (!segments?.length || !Number.isFinite(dpr) || dpr <= 0) return
  const pad = 2 + 1 / dpr
  const right = ctx.canvas.width / dpr + pad
  const bottom = ctx.canvas.height / dpr + pad
  ctx.save()
  ctx.translate(cx, cy)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.setLineDash(solid)
  const visible = s => !(cx + s.right < -pad || cy + s.bottom < -pad ||
    cx + s.left > right || cy + s.top > bottom)
  // If all segments are inside/intersecting the viewport, one continuous
  // closed stroke prevents overlapping keyline seams. Partial views still
  // cull conservative control hulls rather than guessing from the centre.
  const whole = Boolean(segments.closedPath && segments.every(visible))
  if (whole) {
    ctx.strokeStyle = '#101820'
    ctx.lineWidth = 4
    ctx.stroke(segments.closedPath)
  }
  for (let pass = whole ? 1 : 0; pass < 2; pass++) {
    ctx.lineWidth = pass ? 2 : 4
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i]
      if (!visible(s)) continue
      ctx.strokeStyle = pass ? s.paint : '#101820'
      ctx.stroke(s.path)
    }
  }
  ctx.restore()
}

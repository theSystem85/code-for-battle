const FULL_CIRCLE = Math.PI * 2

function smoothstep(value) {
  return value * value * (3 - 2 * value)
}

/**
 * Draw a decorative expanding/contracting ring or arc in Canvas coordinates.
 * `progress` is a presentation-only fraction supplied by the caller. Angles
 * are radians, clockwise from the positive x-axis; direction centers an arc.
 * No scheduling, persistence, JS-side drawing buffers, or scene dependencies.
 * Canvas drawing styles are restored; the current path is replaced.
 * The caller may reuse the same options object between draws.
 */
export function drawDecorativeRipple(ctx, options) {
  const {
    x, y, progress, startRadius, endRadius,
    direction = 0, span = FULL_CIRCLE, strokeWidth = 2,
    color = '#b7ebff', opacity = 1, enabled = true
  } = options

  if (!enabled || !Number.isFinite(progress) || progress <= 0 || progress >= 1 ||
    !Number.isFinite(x) || !Number.isFinite(y) ||
    !Number.isFinite(startRadius) || startRadius < 0 ||
    !Number.isFinite(endRadius) || endRadius < 0 ||
    !Number.isFinite(direction) || !Number.isFinite(span) || span <= 0 ||
    !Number.isFinite(strokeWidth) || strokeWidth <= 0 ||
    !Number.isFinite(opacity) || opacity <= 0 || typeof color !== 'string') return false

  const radius = startRadius + (endRadius - startRadius) * smoothstep(progress)
  if (!Number.isFinite(radius) || radius <= 0) return false
  const angle = Math.min(FULL_CIRCLE, span)
  const middle = direction % FULL_CIRCLE
  const fadeIn = smoothstep(Math.min(1, progress / 0.15))
  const fadeOut = smoothstep(1 - progress)

  ctx.save()
  try {
    ctx.globalAlpha *= Math.min(1, opacity) * fadeIn * fadeOut
    ctx.strokeStyle = color
    ctx.lineWidth = strokeWidth
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(x, y, radius, middle - angle / 2, middle + angle / 2)
    ctx.stroke()
  } finally {
    ctx.restore()
  }
  return true
}

// A purely decorative flexible strap between two existing display centres.
// No simulation coordinates, orientation or recovery state are changed.
// Alpha-calibrated centre-line attachment points (fraction of the 32px
// logical source size). Source front is the bottom edge in existing sprites.
const RECOVERY_REAR_INSET = 13 / 32
const anchors = end => Object.freeze({ start: RECOVERY_REAR_INSET, end: end / 32 })
const SERVICE_ANCHORS = Object.freeze({
  recoveryTank: anchors(13.5),
  harvester: anchors(13.5),
  tankerTruck: anchors(15.5),
  ambulance: anchors(13),
  fireEngine: anchors(14.5)
})

// Reuse immutable fractions rather than allocating anchor data every frame.
export function getOrdinaryTowAnchorFractions(wreckType) {
  return Object.hasOwn(SERVICE_ANCHORS, wreckType) ? SERVICE_ANCHORS[wreckType] : null
}

export function getTowStrapGeometry(startX, startY, endX, endY, tileSize, anchorFractions = null, headings = null) {
  if (![startX, startY, endX, endY, tileSize].every(Number.isFinite) || tileSize <= 0) return null
  const dx = endX - startX
  const dy = endY - startY
  const distance = Math.hypot(dx, dy)
  // A compact strap remains visible at existing tightly spaced service poses.
  // Coincident or nearly coincident centres have no useful visual connection.
  if (distance <= tileSize * 0.125) return null
  const inset = Math.min(tileSize * 0.4375, distance * 0.36)
  const desiredStart = anchorFractions?.start * tileSize
  const desiredEnd = anchorFractions?.end * tileSize
  const calibrated = Number.isFinite(desiredStart) && Number.isFinite(desiredEnd) &&
    desiredStart > 0 && desiredEnd > 0 && distance >= desiredStart + desiredEnd + tileSize * 0.125
  const startInset = calibrated ? desiredStart : inset
  const endInset = calibrated ? desiredEnd : inset
  const gap = distance - startInset - endInset
  const ux = dx / distance
  const uy = dy / distance
  const useHeadings = calibrated && Number.isFinite(headings?.start) && Number.isFinite(headings?.end)
  const ax = startX + (useHeadings ? -Math.cos(headings.start) : ux) * startInset
  const ay = startY + (useHeadings ? -Math.sin(headings.start) : uy) * startInset
  const bx = endX + (useHeadings ? Math.cos(headings.end) : -ux) * endInset
  const by = endY + (useHeadings ? Math.sin(headings.end) : -uy) * endInset
  const sag = Math.min(gap * 0.325, tileSize * 0.2) * (dx < 0 || (dx === 0 && dy < 0) ? -1 : 1)
  // Deterministic screen-down bow (left for vertical runs), independent of endpoint order.
  return {
    ax, ay, bx, by,
    cx: (ax + bx) / 2 - uy * sag,
    cy: (ay + by) / 2 + ux * sag
  }
}

export function drawTowStrap(ctx, startX, startY, endX, endY, tileSize, anchorFractions = null, headings = null) {
  const shape = getTowStrapGeometry(startX, startY, endX, endY, tileSize, anchorFractions, headings)
  if (!shape) return false
  const { ax, ay, bx, by, cx, cy } = shape
  const scale = tileSize / 32 * Math.min(1, Math.max(0.65, Math.hypot(bx - ax, by - ay) / 12))
  ctx.save()
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  ctx.quadraticCurveTo(cx, cy, bx, by)
  ctx.strokeStyle = '#3d3a30'
  ctx.lineWidth = 3.6 * scale
  ctx.stroke()
  ctx.strokeStyle = '#6b6353'
  ctx.lineWidth = 2.2 * scale
  ctx.stroke()
  ctx.strokeStyle = '#6b6353'
  ctx.lineWidth = 1.3 * scale
  for (const [x, y] of [[ax, ay], [bx, by]]) {
    ctx.beginPath()
    ctx.arc(x, y, 2 * scale, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
  return true
}

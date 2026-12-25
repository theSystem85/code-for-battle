// A purely decorative flexible strap between two existing display centres.
// No simulation coordinates, orientation or recovery state are changed.
export function getTowStrapGeometry(startX, startY, endX, endY, tileSize) {
  if (![startX, startY, endX, endY, tileSize].every(Number.isFinite) || tileSize <= 0) return null
  const dx = endX - startX
  const dy = endY - startY
  const distance = Math.hypot(dx, dy)
  // A compact strap remains visible at existing tightly spaced service poses.
  // Coincident or nearly coincident centres have no useful visual connection.
  if (distance <= tileSize * 0.125) return null
  const inset = Math.min(tileSize * 0.4375, distance * 0.36)
  const gap = distance - inset * 2
  const ux = dx / distance
  const uy = dy / distance
  const ax = startX + ux * inset
  const ay = startY + uy * inset
  const bx = endX - ux * inset
  const by = endY - uy * inset
  const sag = Math.min(gap * 0.325, tileSize * 0.2) * (dx < 0 || (dx === 0 && dy < 0) ? -1 : 1)
  // Deterministic screen-down bow (left for vertical runs), independent of endpoint order.
  return {
    ax, ay, bx, by,
    cx: (ax + bx) / 2 - uy * sag,
    cy: (ay + by) / 2 + ux * sag
  }
}

export function drawTowStrap(ctx, startX, startY, endX, endY, tileSize) {
  const shape = getTowStrapGeometry(startX, startY, endX, endY, tileSize)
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

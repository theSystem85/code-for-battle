import { isGroundUnit } from '../utils/groundUnit.js'

// Permanent retrofit identity, distinct from the existing selected-unit
// availability indicator. All states use the same compact vector robot badge.
export function drawCrewIndependentMarker(ctx, unit, scrollOffset) {
  if (unit?.crewlessInstalled !== true || !isGroundUnit(unit) || !(unit.health > 0)) return

  const x = unit.x - scrollOffset.x - 3
  const y = unit.y - scrollOffset.y - 5
  ctx.save()
  ctx.fillStyle = '#13232f'
  ctx.strokeStyle = '#7ddbff'
  ctx.lineWidth = 1
  ctx.fillRect(x, y, 13, 13)
  ctx.strokeRect(x + 0.5, y + 0.5, 12, 12)
  // Robot head, antenna, and two dark eyes remain legible at map scale.
  ctx.fillStyle = '#7ddbff'
  ctx.fillRect(x + 6, y + 2, 1, 2)
  ctx.fillRect(x + 3, y + 4, 7, 6)
  ctx.fillStyle = '#13232f'
  ctx.fillRect(x + 4, y + 6, 2, 2)
  ctx.fillRect(x + 7, y + 6, 2, 2)
  ctx.restore()
}

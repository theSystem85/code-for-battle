import { drawPreparedSpriteCentered, drawPreparedSpriteTopLeft } from './prepared/preparedSpritePipeline.js'

// The caller has already rotated the context to the hull's existing heading.
// Independent rotation here is purely a visual layer; no simulation is changed.
export function drawZippoMapLayers(ctx, unit, wagon, turret) {
  if (!wagon?.anchors?.upperArtworkMount || !turret?.anchors?.artworkPivot) return false
  drawPreparedSpriteCentered(ctx, wagon, 0, 0)
  const mount = wagon.anchors.upperArtworkMount
  const pivot = turret.anchors.artworkPivot
  ctx.save()
  ctx.translate(mount.x - wagon.logicalWidth / 2, mount.y - wagon.logicalHeight / 2)
  const visualHeading = Number.isFinite(unit.turretDirection) ? unit.turretDirection : unit.direction
  ctx.rotate(visualHeading - unit.direction)
  drawPreparedSpriteTopLeft(ctx, turret, -pivot.x, -pivot.y)
  ctx.restore()
  return true
}

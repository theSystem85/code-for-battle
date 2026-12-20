import { TILE_SIZE } from '../config.js'
import { drawPreparedSpriteCentered, getPreparedSprite } from './prepared/preparedSpritePipeline.js'

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
// Larger than the prepared 18px art, spread over the load and lifted so the view is slightly top-down.
const CANOPY_SCALE = 2.15
const SPREAD_X = TILE_SIZE * 0.55
const SPREAD_Y = TILE_SIZE * 0.28
const TOP_DOWN_LIFT = TILE_SIZE * 0.55

export function renderC5Airdrop(ctx, unit, x, y) {
  const canopy = getPreparedSprite('effect:c5:parachute')
  const drop = unit.c5Drop
  if (!canopy || !drop) return

  const halfW = canopy.logicalWidth * CANOPY_SCALE / 2
  const halfH = canopy.logicalHeight * CANOPY_SCALE / 2
  const windX = (drop.windX || 0) * 3
  const windY = (drop.windY || 0) * 3
  const placements = CORNERS.map(([cornerX, cornerY]) => ({
    cornerX,
    cornerY,
    canopyX: x + cornerX * SPREAD_X + windX,
    canopyY: y + cornerY * SPREAD_Y - TOP_DOWN_LIFT + windY
  }))
  ctx.save()
  ctx.strokeStyle = '#5c5344'
  ctx.lineWidth = 1
  // Cargo is already painted. Lines go down next, then every canopy covers them.
  for (const { cornerX, cornerY, canopyX, canopyY } of placements) {
    const anchorX = x + cornerX * TILE_SIZE * 0.28
    const anchorY = y + cornerY * TILE_SIZE * 0.18
    ctx.beginPath()
    for (const [edgeX, edgeY] of [
      [canopyX - halfW, canopyY],
      [canopyX + halfW, canopyY],
      [canopyX, canopyY - halfH],
      [canopyX, canopyY + halfH]
    ]) {
      ctx.moveTo(edgeX, edgeY)
      ctx.lineTo(anchorX, anchorY)
    }
    ctx.stroke()
  }
  for (const placement of placements) {
    drawPreparedSpriteCentered(ctx, canopy, placement.canopyX, placement.canopyY, CANOPY_SCALE)
  }
  ctx.restore()
}

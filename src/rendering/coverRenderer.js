import { TILE_SIZE } from '../config.js'
import { resolveCoverDescriptor } from '../game/unitCover.js'
import { gameState } from '../gameState.js'

export class CoverRenderer {
  constructor() {
    this.shieldIcon = null
    if (typeof Image !== 'undefined') {
      this.shieldIcon = new Image()
      this.shieldIcon.src = '/cursors/guard.svg'
    }
  }

  render(ctx, units, scrollOffset) {
    if (!units?.length) return
    const now = performance.now()
    const pulse = 0.35 + 0.25 * (Math.sin(now * 0.004) + 1)
    const mapGrid = gameState.mapGrid

    for (const unit of units) {
      if (!unit.coverAssociation && !unit.coverOrder) continue
      const stored = unit.coverAssociation || unit.coverOrder
      const descriptor = resolveCoverDescriptor(gameState, stored, mapGrid)
      if (!descriptor) continue

      const unitX = unit.x + TILE_SIZE / 2 - scrollOffset.x
      const unitY = unit.y + TILE_SIZE / 2 - scrollOffset.y
      let anchorX = descriptor.anchorX
      let anchorY = descriptor.anchorY
      if (descriptor.kind === 'wreck' && descriptor.wreck) {
        anchorX = descriptor.wreck.x + TILE_SIZE / 2
        anchorY = descriptor.wreck.y + TILE_SIZE / 2
      } else {
        anchorX = (descriptor.anchorX + (descriptor.footprintWidth || 1) / 2) * TILE_SIZE
        anchorY = (descriptor.anchorY + (descriptor.footprintHeight || 1) / 2) * TILE_SIZE
      }
      const targetX = anchorX - scrollOffset.x
      const targetY = anchorY - scrollOffset.y

      const compromised = unit.coverCompromised
      const lineColor = compromised ? `rgba(255, 90, 40, ${pulse})` : `rgba(120, 200, 255, ${pulse})`
      ctx.strokeStyle = lineColor
      ctx.lineWidth = 2
      ctx.setLineDash([6, 4])
      ctx.beginPath()
      ctx.moveTo(unitX, unitY)
      ctx.lineTo(targetX, targetY)
      ctx.stroke()
      ctx.setLineDash([])

      ctx.strokeStyle = compromised ? 'rgba(255, 120, 60, 0.85)' : 'rgba(100, 180, 255, 0.85)'
      ctx.beginPath()
      ctx.arc(targetX, targetY, TILE_SIZE * 0.35, 0, Math.PI * 2)
      ctx.stroke()

      if (this.shieldIcon?.complete) {
        const iconSize = 16
        ctx.drawImage(this.shieldIcon, unitX - iconSize / 2, unitY - TILE_SIZE * 0.85, iconSize, iconSize)
      }
    }
  }
}

import { TILE_SIZE, VIEW_FRUSTUM_MARGIN } from '../config.js'
import { computeServiceRadiusTiles } from '../utils/serviceRadius.js'
import { circleRingIntersectsViewport } from './circleViewport.js'

// Only the existing selected, ordinary and locally owned building displays.
// Do not broaden to other display overlays or inspect other owners' data.
const ordinaryTypes = new Set(['hospital', 'gasStation', 'vehicleWorkshop'])

export function renderCulledOrdinaryServiceCircles(ctx, buildings, visibleBuildings, scrollOffset, owner, viewportWidth, viewportHeight) {
  if (!owner || !scrollOffset || !Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight) || viewportWidth <= 0 || viewportHeight <= 0) return
  for (const building of buildings) {
    if (!building || (building.owner !== owner && !(owner === 'player1' && building.owner === 'player'))) continue
    if (!ordinaryTypes.has(building.type) || !building.selected || building.health <= 0 || building.isBeingSold || building.constructionFinished === false) continue
    // An included base already paints the service circle; never double-paint it.
    if (visibleBuildings.includes(building)) continue
    const width = building.width * TILE_SIZE
    const height = building.height * TILE_SIZE
    const x = building.x * TILE_SIZE - scrollOffset.x
    const y = building.y * TILE_SIZE - scrollOffset.y
    if (!Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(x) || !Number.isFinite(y) || width <= 0 || height <= 0) continue
    // Exactly the existing sprite-frustum exclusion, not another form of logical invisibility.
    if (!(x + width < -VIEW_FRUSTUM_MARGIN || y + height < -VIEW_FRUSTUM_MARGIN ||
      x > viewportWidth + VIEW_FRUSTUM_MARGIN || y > viewportHeight + VIEW_FRUSTUM_MARGIN)) continue
    const cx = x + width / 2
    const cy = y + height / 2
    // Match the existing ordinary service presentation without ensureServiceRadius's
    // state write. These three existing service types use the same factor of two.
    const radius = computeServiceRadiusTiles(building.width, building.height) * 2 * TILE_SIZE
    if (!circleRingIntersectsViewport(cx, cy, radius, viewportWidth, viewportHeight, 2)) continue
    ctx.save()
    ctx.strokeStyle = 'rgba(255, 215, 0, 0.45)'
    ctx.lineWidth = 2
    ctx.setLineDash([8, 6])
    ctx.beginPath()
    ctx.arc(cx, cy, radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
}

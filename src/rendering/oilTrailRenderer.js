import { TILE_SIZE } from '../config.js'
import { getCanvasLogicalSize } from './renderingUtils.js'

// Bounded, viewport-culled tiny marks; at most 192 * two tiny opaque rects.
// No textures, large translucent fills, paths, filters or per-mark allocation.
export function renderOilTrails(ctx, state, scroll) {
  if (!state.oilTrails?.length) return
  const { width, height } = getCanvasLogicalSize(ctx.canvas)
  const now = state.simulationTime || 0
  ctx.save()
  for (const trail of state.oilTrails) {
    if (trail.expiresAt <= now) continue
    if (state.shadowOfWarEnabled && !state.visibilityMap?.[trail.y]?.[trail.x]?.visible) continue
    const x = (trail.x + 0.5) * TILE_SIZE - scroll.x
    const y = (trail.y + 0.5) * TILE_SIZE - scroll.y
    if (x < -8 || x > width + 8 || y < -8 || y > height + 8) continue
    ctx.fillStyle = '#181a24'
    ctx.fillRect(x - 7, y - 3, 14, 6)
    if (trail.litAt != null) {
      // Painted game-board fire is drawn with the shared fire animation above the units.
      if (trail.kind === 'carpet') continue
      ctx.fillStyle = (Math.floor(now / 170) + trail.x + trail.y) % 2 ? '#fbb33c' : '#f0672b'
      ctx.fillRect(x - 3, y - 5, 6, 8)
    } else {
      ctx.fillStyle = '#77808b'
      ctx.fillRect(x - 3, y - 1, 6, 2)
    }
  }
  ctx.restore()
}

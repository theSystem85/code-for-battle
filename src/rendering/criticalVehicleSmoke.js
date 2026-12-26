// Client-only fallback for critically damaged visible fictional vehicle art.
// The global particle budget and game RNG remain entirely unchanged.
import { TILE_SIZE } from '../config.js'
import { getCanvasLogicalSize } from './renderingUtils.js'
import { rearVehicleFireAnchor } from './fireRenderer.js'

export function isCriticalVehicleSmoke(unit) {
  const type = String(unit?.type || '').toLowerCase()
  return unit?.health > 0 && unit.maxHealth > 0 && unit.health / unit.maxHealth < 0.25 &&
    (type.includes('tank') || type === 'howitzer') && !unit.isAirUnit && !unit.isNaval
}

function visible(state, x, y) {
  if (!state.shadowOfWarEnabled) return true
  return Boolean(state.visibilityMap?.[Math.floor(y / TILE_SIZE)]?.[Math.floor(x / TILE_SIZE)]?.visible)
}

export function renderCriticalVehicleSmoke(ctx, state, units, scroll, preparedBatch) {
  const { width, height } = getCanvasLogicalSize(ctx.canvas)
  const near = state.smokeParticles || []
  const now = state.simulationTime || 0
  let count = 0
  for (const unit of units || []) {
    if (!isCriticalVehicleSmoke(unit) || !visible(state, unit.x + TILE_SIZE / 2, unit.y + TILE_SIZE / 2)) continue
    const rear = rearVehicleFireAnchor(unit)
    const x = rear.x - scroll.x, y = rear.y - scroll.y
    if (x < -40 || y < -40 || x > width + 40 || y > height + 40) continue
    // Existing ordinary engine puffs are still used whenever available. This
    // bounded fallback covers missing variants and a saturated shared smoke cap.
    if (near.some(puff => puff?.alpha > 0.1 && puff.size > 0 && Math.hypot(puff.x - rear.x, puff.y - rear.y) < 10)) continue
    if (!preparedBatch.ensure() || !preparedBatch.sprites?.smoke) return count
    ctx.save()
    for (let i = 0; i < 2; i++) {
      const age = ((now / 1200 + i / 2) % 1 + 1) % 1
      const size = 8 + 14 * age
      ctx.globalAlpha = 0.50 * (1 - age)
      ctx.drawImage(preparedBatch.sprites.smoke, x - size / 2 + Math.sin(age * Math.PI) * 2,
        y - size / 2 - age * 12, size, size)
    }
    ctx.restore()
    count++
    if (count >= 64) break
  }
  return count
}

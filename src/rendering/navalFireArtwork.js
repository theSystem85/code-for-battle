import { TILE_SIZE } from '../config.js'
import { isLocalNavalFireScope, isSurfaceFireEligible, navalFireActiveMask, navalFireSegmentCount, navalFireSegmentOffset,
  NAVAL_FIRE_NEXT_SEGMENT_MS } from '../game/navalFireStatus.js'
import { drawOrdinaryFireArt, MAX_FIRE_ART_OPACITY, flameFade } from './fireRenderer.js'
import { getCanvasLogicalSize } from './renderingUtils.js'

function visible(state, unit) {
  if (!isSurfaceFireEligible(unit)) return false
  if (!state.shadowOfWarEnabled) return true
  const x = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const y = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  return Boolean(state.visibilityMap?.[y]?.[x]?.visible)
}

function heading(unit) {
  return Number.isFinite(unit.direction) ? unit.direction : (unit.rotation || 0)
}

// Ordinary prepared fire atlas, shared opacity/fade; at most five compact
// visual stamps per visible hull. No gameplay image preparation or new assets.
export function renderNavalFireArtwork(ctx, state, visibleUnits, scroll, entityIndex) {
  if (!isLocalNavalFireScope(state)) return
  const size = getCanvasLogicalSize(ctx.canvas)
  const now = state.simulationTime || 0
  for (const unit of visibleUnits) {
    const mask = navalFireActiveMask(unit, now)
    if (!mask || !visible(state, unit)) continue
    const centerX = unit.x + TILE_SIZE / 2 - scroll.x
    const centerY = unit.y + TILE_SIZE / 2 - scroll.y
    const tx = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
    const ty = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
    const direction = heading(unit)
    const dx = Math.cos(direction)
    const dy = Math.sin(direction)
    const count = navalFireSegmentCount(unit)
    for (let segment = 0; segment < count; segment++) {
      if (!(mask & (1 << segment))) continue
      const offset = navalFireSegmentOffset(unit.type, segment, count)
      const x = centerX + dx * offset
      const y = centerY + dy * offset
      const margin = TILE_SIZE * 2
      if (x < -margin || x > size.width + margin || y < -margin || y > size.height + margin) continue
      const age = (now - unit.navalFireStartedAt - segment * NAVAL_FIRE_NEXT_SEGMENT_MS) / 1000
      const opacity = MAX_FIRE_ART_OPACITY * flameFade(age)
      if (!opacity) continue
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(0.62, 0.62)
      drawOrdinaryFireArt(ctx, 0, 0, tx + segment * 7, ty, opacity, now)
      ctx.restore()
    }
  }

  // The host chooses only ordinary owned service links. Reuse the frame entity
  // index for O(1) lookup; never draw if either endpoint is hidden or gone.
  if (!entityIndex) return
  let styled = false
  for (const supplier of visibleUnits) {
    const hose = supplier?.navalFireHose
    if (supplier.type !== 'supplyShip' || hose?.targetId == null || !visible(state, supplier)) continue
    const recipient = entityIndex.get(`unit:${hose.targetId}`)
    const active = navalFireActiveMask(recipient, now)
    if (!active || !(active & (1 << hose.segment)) || !visible(state, recipient)) continue
    if (!styled) {
      ctx.save()
      ctx.globalAlpha = 1
      ctx.strokeStyle = '#9ddfff'
      ctx.lineWidth = 2
      styled = true
    }
    const offset = navalFireSegmentOffset(recipient.type, hose.segment, navalFireSegmentCount(recipient))
    const angle = heading(recipient)
    const fromX = supplier.x + TILE_SIZE / 2 - scroll.x
    const fromY = supplier.y + TILE_SIZE / 2 - scroll.y
    const toX = recipient.x + TILE_SIZE / 2 - scroll.x + Math.cos(angle) * offset
    const toY = recipient.y + TILE_SIZE / 2 - scroll.y + Math.sin(angle) * offset
    // Same decorative quadratic water stream as the existing fire-engine art.
    ctx.beginPath()
    ctx.moveTo(fromX, fromY)
    ctx.quadraticCurveTo(fromX, fromY - 18, toX, toY)
    ctx.stroke()
  }
  if (styled) ctx.restore()
}

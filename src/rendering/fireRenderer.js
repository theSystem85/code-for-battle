import { FLARE_TANK_TYPE, FLARE_CARPET_COOLDOWN, JET_TRAVEL, JET_STEP, JET_TAIL, carpetSeverity } from '../game/oilTrails.js'
import { getFireSeverity } from '../game/fireSeverity.js'
import { getFireSprites } from './fireSprites.js'
import { TILE_SIZE, FIRE_DETAIL, FIRE_EXTINGUISH_SECONDS, WIND_DIRECTION } from '../config.js'
import { getCanvasLogicalSize } from './renderingUtils.js'

// The burning-unit artwork is anchored to the rear third of the existing
// sprite heading. This does not change hit positions or burning state.
export function rearVehicleFireAnchor(unit) {
  const heading = Number.isFinite(unit.direction) ? unit.direction : 0
  const offset = TILE_SIZE / 3
  return {
    x: unit.x + TILE_SIZE / 2 - Math.cos(heading) * offset,
    y: unit.y + TILE_SIZE / 2 - Math.sin(heading) * offset
  }
}

// Visual-only fade. The simulation owns grid fire age in seconds; old saves
// that do not provide an age remain visible rather than restarting on reload.
export const MAX_FIRE_ART_OPACITY = 0.85
export function flameFade(ageSeconds) {
  return Number.isFinite(ageSeconds) ? Math.max(0, Math.min(1, ageSeconds / 2)) : 1
}

// Per render frame: bounded atlas samples (high) or two paths (low) per
// visible burning tile, plus one hose per visible engine. No map scans.
export function renderFires(ctx, state, grid, units, scroll) {
  const size = getCanvasLogicalSize(ctx.canvas)
  const now = state.simulationTime || 0
  const sheet = FIRE_DETAIL === 'high' ? getFireSprites() : null
  const windX = Math.max(-1, Math.min(1, WIND_DIRECTION.x))
  const windY = Math.max(-1, Math.min(1, WIND_DIRECTION.y))
  ctx.save()
  const base = sheet && typeof ctx.getTransform === 'function' && typeof ctx.setTransform === 'function' ? ctx.getTransform() : null
  // PERF-105b7c67971d49099952532f4b7e75f1
  // High-fire stamps extend mostly above their base. Map viewport culling is
  // deliberately broad; additionally omit stamps whose entire painted bounds
  // are outside the actual canvas. Respect the current density/translation.
  const clip = base && base.a > 0 && base.d > 0 && base.b === 0 && base.c === 0 && ctx.canvas.width > 0 && ctx.canvas.height > 0
    ? { left: -base.e / base.a, right: (ctx.canvas.width - base.e) / base.a,
      top: -base.f / base.d, bottom: (ctx.canvas.height - base.f) / base.d }
    : null
  for (const fire of state.fires || []) {
    if (state.shadowOfWarEnabled && !state.visibilityMap?.[fire.y]?.[fire.x]?.visible) continue
    const x = (fire.x + 0.5) * TILE_SIZE - scroll.x
    const y = (fire.y + 0.8) * TILE_SIZE - scroll.y
    if (x < -TILE_SIZE * 6 || y < -TILE_SIZE * 6 || x > size.width + TILE_SIZE * 6 || y > size.height + TILE_SIZE * 6) continue
    const severity = getFireSeverity(fire)
    const normalStrength = MAX_FIRE_ART_OPACITY * Math.max(0.2, 1 - fire.suppression / (FIRE_EXTINGUISH_SECONDS * severity))
    const fade = flameFade(fire.age)
    if (fade <= 0) continue
    const strength = normalStrength * fade
    if (sheet) {
      // A stable spatial hash avoids conspicuous repeated timing patterns;
      // connectors use separate phases, not the owning tile's flame frame.
      const phaseSeed = (Math.imul(fire.x, 73856093) ^ Math.imul(fire.y, 19349663)) >>> 0
      const frame = (Math.floor(now / (65 + (phaseSeed % 5) * 7)) + (phaseSeed >>> 8)) & 15
      drawHighFire(ctx, sheet, x, y, fire.x, fire.y, severity, strength, now, windX, windY, base, frame, clip)
      // Overlap alpha fields at shared edges, including north/south neighbours.
      // O(1) grid lookups, no component flood fills or per-frame allocations.
      const right = grid[fire.y]?.[fire.x + 1]?.fire
      const below = grid[fire.y + 1]?.[fire.x]?.fire
      if (right && (!state.shadowOfWarEnabled || state.visibilityMap?.[fire.y]?.[fire.x + 1]?.visible)) {
        drawHighFire(ctx, sheet, x + TILE_SIZE / 2, y, fire.x, fire.y, Math.min(severity, getFireSeverity(right)), normalStrength * 0.7 * Math.min(fade, flameFade(right.age)), now, windX, windY, base, (frame + 5) & 15, clip)
      }
      if (below && (!state.shadowOfWarEnabled || state.visibilityMap?.[fire.y + 1]?.[fire.x]?.visible)) {
        drawHighFire(ctx, sheet, x, y + TILE_SIZE / 2, fire.x, fire.y, Math.min(severity, getFireSeverity(below)), normalStrength * 0.7 * Math.min(fade, flameFade(below.age)), now, windX, windY, base, (frame + 11) & 15, clip)
      }
      continue
    }
    drawLowFire(ctx, x, y, fire.x, fire.y, severity, strength, now, windX)
  }
  // The same prepared atlas renders the capped, active painted tile list.
  // Never create a second map simulation or allocate a synthetic fire object.
  for (const mark of state.oilTrails || []) {
    if (mark.kind !== 'carpet' || mark.litAt == null || mark.expiresAt <= now || grid[mark.y]?.[mark.x]?.fire) continue
    if (state.shadowOfWarEnabled && !state.visibilityMap?.[mark.y]?.[mark.x]?.visible) continue
    const x = (mark.x + 0.5) * TILE_SIZE - scroll.x
    const y = (mark.y + 0.8) * TILE_SIZE - scroll.y
    if (x < -TILE_SIZE * 3 || y < -TILE_SIZE * 3 || x > size.width + TILE_SIZE * 3 || y > size.height + TILE_SIZE * 3) continue
    const severity = carpetSeverity(mark, now)
    const strength = MAX_FIRE_ART_OPACITY * Math.max(0.2, 1 - (mark.suppression || 0) / (FIRE_EXTINGUISH_SECONDS * severity)) * Math.min(1, (mark.expiresAt - now) / 800)
    if (sheet) {
      const seed = (Math.imul(mark.x, 73856093) ^ Math.imul(mark.y, 19349663)) >>> 0
      const frame = (Math.floor(now / (65 + (seed % 5) * 7)) + (seed >>> 8)) & 15
      drawHighFire(ctx, sheet, x, y, mark.x, mark.y, severity, strength, now, windX, windY, base, frame, clip)
    } else {
      drawLowFire(ctx, x, y, mark.x, mark.y, severity, strength, now, windX)
    }
  }
  if (base) ctx.setTransform(base)
  ctx.globalAlpha = 1
  ctx.strokeStyle = '#9ddfff'
  ctx.lineWidth = 2
  for (const unit of units) {
    if (unit.type === FLARE_TANK_TYPE && unit.flareJet && unit.health > 0) {
      const age = now + FLARE_CARPET_COOLDOWN - unit.flareCarpetReadyAt
      const jet = unit.flareJet
      const last = jet.cells.length - 1
      const remaining = JET_TRAVEL + last * JET_STEP + JET_TAIL - age
      const x = unit.x + TILE_SIZE / 2 - scroll.x
      const y = unit.y + TILE_SIZE / 2 - scroll.y
      const margin = 8 * TILE_SIZE
      if (age >= 0 && remaining > 0 && x > -margin && y > -margin && x < size.width + margin && y < size.height + margin &&
          (!state.shadowOfWarEnabled || state.visibilityMap?.[unit.tileY]?.[unit.tileX]?.visible)) {
        const cell = jet.cells[Math.min(last, jet.next)]
        const reach = Math.min(margin, Math.hypot(cell.x * TILE_SIZE - unit.x, cell.y * TILE_SIZE - unit.y))
        drawJet(ctx, sheet, x, y, unit.turretDirection ?? unit.direction ?? 0, reach, age, remaining)
      }
    }
    if (unit.oilBurningUntil > now) {
      const rear = rearVehicleFireAnchor(unit)
      const px = rear.x - scroll.x
      const py = rear.y - scroll.y
      const tx = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
      const ty = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
      if (px >= -TILE_SIZE && px <= size.width + TILE_SIZE && py >= -TILE_SIZE && py <= size.height + TILE_SIZE &&
          (!state.shadowOfWarEnabled || state.visibilityMap?.[ty]?.[tx]?.visible)) {
        ctx.globalAlpha = MAX_FIRE_ART_OPACITY
        if (sheet) {
          const frame = (Math.floor(now / 90) + tx + ty) & 15
          ctx.drawImage(sheet, (frame % 8) * 64, Math.floor(frame / 8) * 128, 64, 128, px - 9, py - 17, 18, 22)
        } else {
          ctx.fillStyle = '#ee5423'
          ctx.fillRect(px - 5, py - 13, 10, 11)
          ctx.fillStyle = '#ffd56b'
          ctx.fillRect(px - 2, py - 9, 4, 7)
        }
      }
    }
    if (unit.type !== 'fireEngine' || !unit.extinguishing) continue
    const x = unit.x + TILE_SIZE / 2 - scroll.x
    const y = unit.y + TILE_SIZE / 2 - scroll.y
    if (x < -TILE_SIZE || y < -TILE_SIZE || x > size.width + TILE_SIZE || y > size.height + TILE_SIZE) continue
    if (state.shadowOfWarEnabled && !state.visibilityMap?.[unit.tileY]?.[unit.tileX]?.visible) continue
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(x, y - 18, (unit.extinguishing.x + 0.5) * TILE_SIZE - scroll.x, (unit.extinguishing.y + 0.5) * TILE_SIZE - scroll.y)
    ctx.stroke()
  }
  ctx.restore()
}

// A narrow additive pool under the plume, a white-hot spine and at most
// seven overlapping atlas flames. No gradients, filters or particle state.
function drawJet(ctx, sheet, x, y, direction, reach, age, remaining) {
  const opacity = Math.min(1, age / 60, remaining / 200)
  const tip = 12 + Math.max(0, reach - 12) * Math.min(1, age / JET_TRAVEL)
  const count = Math.min(7, Math.ceil(tip / 24))
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(direction)
  ctx.globalCompositeOperation = 'lighter'
  ctx.fillStyle = '#ff7814'
  for (let i = 0; i < 3; i++) {
    ctx.globalAlpha = opacity * (0.055 + i * 0.035)
    ctx.beginPath()
    ctx.ellipse(tip * 0.63, 0, tip * 0.49, 19 - i * 5, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalCompositeOperation = 'source-over'
  ctx.rotate(Math.PI / 2)
  for (let i = 0; i < count; i++) {
    const t = (i + 1) / count
    const width = 8 + 22 * t
    const end = 11 + (tip - 11) * t
    const wobble = Math.sin(age / 53 - 6 * t) * 3 * t
    ctx.globalAlpha = opacity
    if (sheet) {
      const frame = (Math.floor(age / 44) - i * 3) & 15
      ctx.drawImage(sheet, (frame % 8) * 64, Math.floor(frame / 8) * 128, 64, 128,
        wobble - width / 2, -end - 5, width, Math.min(end, tip / count + 18))
    } else {
      ctx.fillStyle = '#ff6418'
      ctx.beginPath()
      ctx.ellipse(wobble, -end + 6, width * 0.4, tip / count * 0.7, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const pulse = Math.sin(age / 41)
  const core = tip * (0.63 + 0.09 * pulse)
  ctx.globalAlpha = opacity * 0.78
  ctx.fillStyle = '#fff9bd'
  ctx.beginPath()
  ctx.moveTo(-1.3, -11)
  ctx.quadraticCurveTo(-4, -core * 0.46, -1 + pulse, -core * 0.65)
  ctx.quadraticCurveTo(-2, -core * 0.78, 2 * pulse, -core)
  ctx.quadraticCurveTo(2 + pulse, -core * 0.81, 3, -core * 0.51)
  ctx.quadraticCurveTo(0.5, -core * 0.39, 1.3, -11)
  ctx.fill()
  ctx.restore()
}

// IMP-8f89c5e3326c44369d19b17a7a7faeb6. The oil puddle renderer reuses
// the normal tile-size fire art without creating any simulation fire record.
export function drawOrdinaryFireArt(ctx, x, y, tx, ty, strength, now) {
  const sheet = FIRE_DETAIL === 'high' ? getFireSprites() : null
  const windX = Math.max(-1, Math.min(1, WIND_DIRECTION.x))
  const windY = Math.max(-1, Math.min(1, WIND_DIRECTION.y))
  ctx.save()
  if (sheet) {
    const seed = (Math.imul(tx, 73856093) ^ Math.imul(ty, 19349663)) >>> 0
    const frame = (Math.floor(now / (65 + (seed % 5) * 7)) + (seed >>> 8)) & 15
    drawHighFire(ctx, sheet, x, y, tx, ty, 1, strength, now, windX, windY, null, frame, null)
  } else drawLowFire(ctx, x, y, tx, ty, 1, strength, now, windX)
  ctx.restore()
}

function drawLowFire(ctx, x, y, tx, ty, severity, strength, now, windX) {
  ctx.save()
  ctx.translate(x, y)
  ctx.transform(1, 0, -windX * 0.2, 1, 0, 0)
  ctx.scale(1 + (severity - 1) * 0.1, 1 + (severity - 1) * 0.18)
  ctx.translate(-x, -y)
  ctx.globalAlpha = 0.72 * strength
  const flicker = Math.sin(now / 90 + tx * 3 + ty) * 3
  ctx.fillStyle = '#ee5423'
  ctx.beginPath()
  ctx.moveTo(x - 10, y)
  ctx.quadraticCurveTo(x - 15, y - 12, x - 5, y - 22 - flicker)
  ctx.lineTo(x, y - 13)
  ctx.lineTo(x + 5, y - 29 + flicker)
  ctx.quadraticCurveTo(x + 19, y - 5, x + 8, y)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#ffd56b'
  ctx.beginPath()
  ctx.moveTo(x - 5, y)
  ctx.quadraticCurveTo(x - 7, y - 8, x + 2, y - 16 + flicker)
  ctx.quadraticCurveTo(x + 10, y - 3, x + 4, y)
  ctx.fill()
  ctx.restore()
}

// Up to six atlas quads + nine sparks per visible tile including connectors.
// At 1,000 visible tiles: <=6,000 quads; raster area scales with DPR squared.
// No particle objects, gradients, readbacks, filters, or gameplay resizing caches.
function drawHighFire(ctx, sheet, x, y, tx, ty, severity, strength, now, windX, windY, base, frame, clip) {
  const width = TILE_SIZE * (1.15 + severity * 0.12)
  const height = TILE_SIZE * (0.8 + severity * 0.32)
  // IMP-00560dbd7c7e4c26b74d02db41d9a977 — preserve the outer display transform and avoid per-sprite canvas stack churn.
  const shear = -windX * 0.42
  const stretch = 1 - windY * 0.16
  if (clip && (x < clip.left || x > clip.right || y < clip.top || y > clip.bottom)) {
    // Bound flame, smoke, and all spark rectangles, including maximum wind
    // drift/shear and a two-pixel antialias margin. No approximation affects
    // partially visible stamps; they keep the exact existing draw commands.
    const lateral = Math.max(width * 0.65 + Math.abs(shear) * height * 2,
      width * 0.22 + Math.abs(windX) * height + Math.abs(shear) * height * 1.8 + 1.3) + 2
    if (x + lateral < clip.left || x - lateral > clip.right ||
        y + height * 0.2 * stretch + 2 < clip.top || y - height * 2 * stretch - 2 > clip.bottom) return
  }
  if (base) {
    ctx.setTransform(base.a, base.b, base.a * shear + base.c * stretch, base.b * shear + base.d * stretch,
      base.a * x + base.c * y + base.e, base.b * x + base.d * y + base.f)
  } else {
    ctx.save()
    ctx.transform(1, 0, shear, stretch, x, y)
  }
  ctx.globalAlpha = strength
  ctx.drawImage(sheet, (frame % 8) * 64, Math.floor(frame / 8) * 128, 64, 128, -width / 2, -height, width, height * 1.2)
  ctx.globalAlpha = strength * (0.35 + severity * 0.13)
  ctx.drawImage(sheet, (frame % 8) * 64, (2 + Math.floor(frame / 8)) * 128, 64, 128, -width * 0.65, -height * 2, width * 1.3, height * 1.7)
  ctx.fillStyle = '#ffdc89'
  for (let i = 0; i < Math.min(3, severity); i++) {
    const age = ((now / 1100 + tx * 0.37 + ty * 0.61 + i / 3) % 1)
    ctx.globalAlpha = (1 - age) * strength * 0.85
    ctx.fillRect(Math.sin(tx + i * 4 + age * 7) * width * 0.22 + windX * age * height, -age * height * 1.8, 1.3, 2)
  }
  if (!base) ctx.restore()
}

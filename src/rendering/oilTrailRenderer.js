import { getFireSprites } from './fireSprites.js'
import { addMapReplacedListener } from './prepared/mapMutationNotifier.js'
import { isDecalBlockedTile } from '../game/tileDecals.js'
import { getRegisteredDecorationLayout } from '../game/decorationLayoutRegistry.js'
import { FIRE_DETAIL, FIRE_EXTINGUISH_SECONDS, TILE_SIZE } from '../config.js'
import { getOilTrailAt } from '../game/oilTrails.js'
import { getCanvasLogicalSize } from './renderingUtils.js'
import { sampleOilVisualHistory, puddleStampSize } from './oilVisualHistory.js'
import { drawOrdinaryFireArt, flameFade, MAX_FIRE_ART_OPACITY } from './fireRenderer.js'

// FEAT-ab812e8e21be481eb8d04867a3f084db. Eight irregular oil pools and their
// burning counterparts. All DPRs total <2 MiB.
const CELL = 48
const sheets = []
// IMP-6b8dce91b2744f5fa7171525c30b058f. Canonical connector directions: each
// visible edge between two marks is drawn once. Diagonal edges keep the old
// guard so an orthogonal turn never adds a shortcut segment.
const links = [[1, 0], [0, 1], [1, 1], [-1, 1]]
// IMP-6b8dce91b2744f5fa7171525c30b058f. One continuous stroke through the
// mark centres replaces the per-tile connector stamps. The ink matches the
// dark stamps it replaces (#0c0b13d4) plus a faint cool sheen line; lit and
// unlit marks share exactly the same base artwork.
const TRACK_INK = 'rgba(12, 11, 19, 0.83)'
const TRACK_SHEEN = 'rgba(124, 150, 188, 0.28)'
const TRACK_WIDTH = 4
const OIL_ART_OPACITY = 0.7
const DENSE_POOL_STAMP = 64
const neighbours = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]
// Decorative flames should read as a chain, not as a solid orange stripe.
const FLAME_SPACING = 7
const MIN_FLAME_DISTANCE = 5.5
// Client-local art positions. Tile records remain unchanged and continue to be
// the authoritative lifecycle. For newly observed, visible ordinary service
// marks, retain the actual sub-tile centre sampled at rendering time.
const ordinaryTypes = new Set(['harvester', 'tankerTruck', 'ambulance', 'fireEngine'])
let visualPositions = new WeakMap()

function sampleVisualPositions(state, visibleUnits, grid, layout, now) {
  let cache = visualPositions.get(state)
  if (!cache) {
    cache = { seen: new WeakSet(), centres: new WeakMap() }
    visualPositions.set(state, cache)
  }
  if (state.humanPlayer) for (const unit of visibleUnits || []) {
    if (unit?.owner !== state.humanPlayer || !ordinaryTypes.has(unit.type) || unit.oilLeakActive !== true ||
      !Number.isFinite(unit.x) || !Number.isFinite(unit.y)) continue
    const x = unit.x + TILE_SIZE / 2, y = unit.y + TILE_SIZE / 2
    const tx = Math.floor(x / TILE_SIZE), ty = Math.floor(y / TILE_SIZE)
    if (state.shadowOfWarEnabled && !state.visibilityMap?.[ty]?.[tx]?.visible) continue
    const mark = getOilTrailAt(state, tx, ty)
    if (!mark || mark.kind === 'carpet' || mark.expiresAt <= now || cache.seen.has(mark) || covered(grid, layout, tx, ty)) continue
    cache.centres.set(mark, [x, y])
  }
  for (const mark of state.oilTrails) cache.seen.add(mark)
  return cache.centres
}

function centre(mark, positions) {
  return positions.get(mark) || [(mark.x + 0.5) * TILE_SIZE, (mark.y + 0.5) * TILE_SIZE]
}

function pool(ctx, seed, burning) {
  // Local seed only. Preparing artwork must never advance the match RNG.
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  ctx.save()
  ctx.translate(random() * 4 - 2, random() * 4 - 2)
  if (burning) {
    const light = ctx.createRadialGradient(0, 0, 2, 0, 0, 22)
    light.addColorStop(0, '#ffef82')
    light.addColorStop(0.48, '#ff7406ac')
    light.addColorStop(1, '#ff340000')
    ctx.fillStyle = light
    ctx.fillRect(-22, -22, 44, 44)
  }
  const shape = new globalThis.Path2D()
  const phase = random() * Math.PI * 2
  for (let i = 0; i < 96; i++) {
    const a = i * Math.PI / 48
    const radius = 10 + 1.8 * Math.sin(3 * a + phase) + 1.25 * Math.sin(5 * a - phase) +
      0.9 * Math.sin(9 * a + phase * 3) + random() * 0.65
    shape.lineTo(Math.cos(a) * radius * 1.12, Math.sin(a) * radius * 0.84)
  }
  shape.closePath()
  for (let i = 0; i < 13; i++) {
    const a = random() * Math.PI * 2
    const r = 11 + random() * 6
    const size = 0.45 + random() ** 2 * 1.65
    const dx = Math.cos(a) * r, dy = Math.sin(a) * r * 0.78
    shape.moveTo(dx + size, dy)
    shape.ellipse(dx, dy, size, size * 0.8, 0, 0, 2 * Math.PI)
  }
  const film = ctx.createLinearGradient(-3, -9, 3, 10)
  const tones = burning
    ? ['#250f0b', '#a3320c', '#451714', '#ff9123', '#710e04', '#32140f', '#210e0b']
    : ['#111521', '#384356', '#171824', '#080a11', '#242333', '#0b1018', '#08090b']
  tones.forEach((tone, i) => film.addColorStop(i / 6, tone))
  ctx.strokeStyle = burning ? '#ff8b21cc' : '#0b0a0c99'
  ctx.lineWidth = 1.1
  ctx.stroke(shape)
  ctx.globalAlpha = 0.91
  ctx.fillStyle = film
  ctx.fill(shape)
  ctx.clip(shape)
  // Narrow, uneven bands fade into the film. All curves are baked once.
  const gleam = ctx.createLinearGradient(-10, -5, 9, 4)
  gleam.addColorStop(0, '#9ccaff00')
  gleam.addColorStop(0.35, burning ? '#ff8b23' : '#74bcce')
  gleam.addColorStop(0.6, burning ? '#ffed91' : '#9086b9')
  gleam.addColorStop(0.8, burning ? '#e5570a' : '#ab746d')
  gleam.addColorStop(1, '#976ab100')
  ctx.strokeStyle = gleam
  const offset = random() * 6 - 4
  const slope = random() * 7 - 3.5
  for (let i = 0; i < 13; i++) {
    const y = offset + i * 0.4
    ctx.globalAlpha = (burning ? 0.52 : 0.3) * Math.sin(i * Math.PI / 13)
    ctx.lineWidth = 0.3 + random() * 0.85
    ctx.beginPath()
    ctx.moveTo(-12, y - slope)
    ctx.bezierCurveTo(-3, y - 10 + i * 0.5, 1 + slope, y + 6 * Math.sin(phase), 13, y + slope - 5)
    ctx.stroke()
  }
  ctx.globalAlpha = 0.42
  ctx.strokeStyle = burning ? '#fff193' : '#c8eaff'
  ctx.lineWidth = 0.75
  ctx.translate(0.4, 0.8)
  ctx.stroke(shape)
  ctx.restore()
}

function prepareDensity(dpr) {
  const canvas = document.createElement('canvas')
  canvas.width = CELL * 8 * dpr
  canvas.height = CELL * 2 * dpr
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  for (let i = 0; i < 8; i++) {
    const x = (i + 0.5) * CELL
    for (let row = 0; row < 2; row++) {
      ctx.setTransform(dpr, 0, 0, dpr, x * dpr, (row + 0.5) * CELL * dpr)
      pool(ctx, (i + 1) * 653, row === 1)
    }
  }
  return canvas
}

export function prepareOilSprites() {
  for (let dpr = 1; dpr <= 3; dpr++) sheets[dpr] ||= prepareDensity(dpr)
}

// Keep existing obstruction and visibility decisions for oil geometry.
function covered(grid, layout, x, y) {
  if (!grid) return false
  if (isDecalBlockedTile(grid, x, y, 'impact')) return true
  const tile = grid[y][x]
  const tags = layout?.cells[y * layout.width + x]?.group?.tagSet
  return tile.type === 'tree' || tile.type === 'trees' || tile.type === 'woods' ||
    tile.tags?.includes('tree') || tile.tags?.includes('trees') || tile.tags?.includes('woods') ||
    tags?.has('trees') || tags?.has('woods')
}

// At 60 Hz and 192 visible marks, <= 46,080 indexed neighbour checks/s.
// IMP-6b8dce91b2744f5fa7171525c30b058f. One pool stamp and one bounded
// centre-to-centre stroke path (at most four segments) per visible mark.
let oilInkLayers = new WeakMap()
// Keep the prepared sprite atlas, but discard sampled positions and temporary
// ink surfaces on whole-map replacement, including a save/checkpoint restore.
addMapReplacedListener(() => {
  visualPositions = new WeakMap()
  oilInkLayers = new WeakMap()
})
const MAX_OIL_LAYER_PIXELS = 16 * 1024 * 1024

// Composite only the dark artwork into a reusable transparent surface. This
// leaves the existing flame pass and authoritative tile state untouched.
function getOilInkContext(target) {
  const { canvas } = target
  if (!canvas?.width || !canvas.height || !target.getTransform) return null
  let layer = oilInkLayers.get(canvas)
  if (!layer) {
    layer = document.createElement('canvas')
    oilInkLayers.set(canvas, layer)
  }
  const scale = Math.min(1, Math.sqrt(MAX_OIL_LAYER_PIXELS / (canvas.width * canvas.height)))
  const width = Math.max(1, Math.floor(canvas.width * scale))
  const height = Math.max(1, Math.floor(canvas.height * scale))
  if (layer.width !== width || layer.height !== height) {
    layer.width = width
    layer.height = height
  }
  const ctx = layer.getContext('2d')
  if (!ctx) return null
  ctx.resetTransform()
  ctx.clearRect(0, 0, layer.width, layer.height)
  const transform = target.getTransform()
  const scaleX = width / canvas.width, scaleY = height / canvas.height
  ctx.setTransform(transform.a * scaleX, transform.b * scaleY, transform.c * scaleX,
    transform.d * scaleY, transform.e * scaleX, transform.f * scaleY)
  ctx.imageSmoothingEnabled = target.imageSmoothingEnabled
  return ctx
}

export function renderOilTrails(ctx, state, scroll, grid = state.mapGrid, visibleUnits = [], foregroundMask = null) {
  if (!state.oilTrails?.length) {
    oilInkLayers.delete(ctx.canvas)
    return
  }
  const { width, height, pixelRatio } = getCanvasLogicalSize(ctx.canvas)
  const density = Math.max(1, Math.min(3, Math.round(pixelRatio || 1)))
  const atlas = sheets[density]
  if (!atlas) return
  const size = CELL * density
  const layout = getRegisteredDecorationLayout(grid)
  const sheet = FIRE_DETAIL === 'high' ? getFireSprites() : null
  const now = state.simulationTime || 0
  const positions = sampleVisualPositions(state, visibleUnits, grid, layout, now)
  const drawableMarkAt = (x, y) => {
    if (!grid?.[y]?.[x] || (state.shadowOfWarEnabled && !state.visibilityMap?.[y]?.[x]?.visible) || covered(grid, layout, x, y)) return null
    const mark = getOilTrailAt(state, x, y)
    return mark && mark.kind !== 'carpet' && mark.expiresAt > now ? mark : null
  }
  const motion = sampleOilVisualHistory(state, visibleUnits, now, drawableMarkAt)
  // At most eight indexed checks per existing mark, including diagonals.
  // Count only visible, unexpired oil; hidden marks cannot affect presentation.
  const dense = new Set()
  for (const mark of state.oilTrails) {
    if (drawableMarkAt(mark.x, mark.y) !== mark) continue
    let count = 0
    for (const [dx, dy] of neighbours) {
      if (drawableMarkAt(mark.x + dx, mark.y + dy) && ++count > 2) {
        dense.add(mark)
        break
      }
    }
  }
  const flames = []
  const normalFlames = []
  const alphaFor = mark => Math.min(1, (mark.expiresAt - now) / 550) *
    Math.max(0.15, 1 - (mark.suppression || 0) / FIRE_EXTINGUISH_SECONDS)
  const flameAlphaFor = mark => alphaFor(mark) * MAX_FIRE_ART_OPACITY * flameFade((now - mark.litAt) / 1000)
  const targetCtx = ctx
  const hasVisibleInk = foregroundMask && state.oilTrails.some(mark => {
    if (drawableMarkAt(mark.x, mark.y) !== mark) return false
    const [x, y] = centre(mark, positions)
    return x - scroll.x >= -40 && x - scroll.x <= width + 40 && y - scroll.y >= -40 && y - scroll.y <= height + 40
  })
  const inkCtx = hasVisibleInk ? getOilInkContext(targetCtx) : null
  if (inkCtx) ctx = inkCtx
  ctx.save()
  for (const trail of state.oilTrails) {
    if (trail.kind === 'carpet' || trail.expiresAt <= now) continue
    if (state.shadowOfWarEnabled && !state.visibilityMap?.[trail.y]?.[trail.x]?.visible) continue
    const [cx, cy] = centre(trail, positions)
    const x = cx - scroll.x
    const y = cy - scroll.y
    if (x < -40 || x > width + 40 || y < -40 || y > height + 40) continue
    if (covered(grid, layout, trail.x, trail.y)) continue
    const variant = (Math.imul(trail.x, 73856093) ^ Math.imul(trail.y, 19349663)) >>> 5 & 7
    const lit = trail.litAt != null
    const flameAlpha = flameAlphaFor(trail)
    ctx.globalAlpha = OIL_ART_OPACITY * alphaFor(trail)
    const sampledLines = motion.segments.get(trail)
    const puddle = motion.markPuddle.get(trail)
    // Dense oil reads as irregular spots, never a lattice of track strokes.
    // A stationary recorded puddle still uses its single coherent growing stamp.
    if (dense.has(trail)) {
      if (puddle) continue
      ctx.drawImage(atlas, variant * size, 0, size, size, x - DENSE_POOL_STAMP / 2, y - DENSE_POOL_STAMP / 2, DENSE_POOL_STAMP, DENSE_POOL_STAMP)
      if (lit && !grid?.[trail.y]?.[trail.x]?.fire) normalFlames.push({ x, y, tx: trail.x, ty: trail.y, alpha: flameAlpha })
      continue
    }
    if (sampledLines?.length) {
      ctx.beginPath()
      for (const [ax, ay, bx, by] of sampledLines) {
        ctx.moveTo(ax - scroll.x, ay - scroll.y)
        ctx.lineTo(bx - scroll.x, by - scroll.y)
        if (lit && !puddle) {
          const count = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / FLAME_SPACING))
          for (let i = 0; i <= count; i++) {
            const t = i / count
            flames.push({ x: ax + (bx - ax) * t - scroll.x, y: ay + (by - ay) * t - scroll.y,
              variant: (variant + i) & 7, alpha: flameAlpha })
          }
        }
      }
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.lineWidth = TRACK_WIDTH
      ctx.strokeStyle = TRACK_INK
      ctx.stroke()
      ctx.lineWidth = 0.9
      ctx.strokeStyle = TRACK_SHEEN
      ctx.stroke()
      continue
    }
    if (puddle) continue
    // IMP-6b8dce91b2744f5fa7171525c30b058f: a single smooth track through
    // the visible mark centres, in the style of the ground track renderer,
    // instead of stair-stepped per-tile connector stamps. Same connectivity
    // rules as before, so the displayed path is unchanged.
    let track = false
    for (let i = 0; i < links.length; i++) {
      const dx = links[i][0], dy = links[i][1]
      const next = getOilTrailAt(state, trail.x + dx, trail.y + dy)
      if (!next || next.kind === 'carpet' || next.expiresAt <= now || (state.shadowOfWarEnabled && !state.visibilityMap?.[next.y]?.[next.x]?.visible)) continue
      if (covered(grid, layout, next.x, next.y) || motion.segments.has(next) || motion.markPuddle.has(next) || dense.has(next)) continue
      if (dx && dy && (getOilTrailAt(state, trail.x + dx, trail.y) || getOilTrailAt(state, trail.x, trail.y + dy))) continue
      if (!track) {
        ctx.beginPath()
        track = true
      }
      ctx.moveTo(x, y)
      const [nx, ny] = centre(next, positions)
      ctx.lineTo(nx - scroll.x, ny - scroll.y)
      // Every small decorative stamp belongs to the existing mark in its
      // visual tile, not a new fire record. Geometry crossing an unrelated
      // tile contributes no flame there. A grid fire still renders later;
      // skip only its centre stamp below, not the small path decorations.
      if (lit || next.litAt != null) {
        const distance = Math.hypot(nx - cx, ny - cy)
        const steps = Math.max(1, Math.round(distance / FLAME_SPACING))
        const nextAlpha = flameAlphaFor(next)
        let currentHasFlame = false, nextHasFlame = false
        for (let step = 1; step < steps; step++) {
          const fraction = step / steps
          const worldX = cx + (nx - cx) * fraction, worldY = cy + (ny - cy) * fraction
          const tx = Math.floor(worldX / TILE_SIZE), ty = Math.floor(worldY / TILE_SIZE)
          const currentTile = tx === trail.x && ty === trail.y
          const nextTile = tx === next.x && ty === next.y
          if (!(currentTile && lit || nextTile && next.litAt != null)) continue
          if (currentTile) currentHasFlame = true
          if (nextTile) nextHasFlame = true
          flames.push({ x: worldX - scroll.x, y: worldY - scroll.y,
            variant: (variant + step) & 7, alpha: currentTile ? flameAlpha : nextAlpha })
        }
        // A short visible end inside a burning tile may fall between samples.
        // Keep one tile-owned child even when that tile also has normal fire.
        for (const [mark, hasFlame, fraction, alpha] of [[trail, currentHasFlame, 0.05, flameAlpha], [next, nextHasFlame, 0.95, nextAlpha]]) {
          if (mark.litAt == null || hasFlame || !grid?.[mark.y]?.[mark.x]?.fire) continue
          const wx = cx + (nx - cx) * fraction, wy = cy + (ny - cy) * fraction
          if (Math.floor(wx / TILE_SIZE) !== mark.x || Math.floor(wy / TILE_SIZE) !== mark.y) continue
          flames.push({ x: wx - scroll.x, y: wy - scroll.y, variant, alpha })
        }
      }
    }
    // A sparse endpoint can meet the edge of a spot, but never draws a
    // centre-to-centre connector through that dense tile.
    for (const [dx, dy] of neighbours) {
      const next = drawableMarkAt(trail.x + dx, trail.y + dy)
      if (!dense.has(next) && !motion.markPuddle.has(next)) continue
      if (dx && dy && (drawableMarkAt(trail.x + dx, trail.y) || drawableMarkAt(trail.x, trail.y + dy))) continue
      if (!track) { ctx.beginPath(); track = true }
      const [nx, ny] = centre(next, positions)
      const reach = 0.62
      ctx.moveTo(x, y)
      ctx.lineTo(x + (nx - cx) * reach, y + (ny - cy) * reach)
      if (!lit) continue
      const steps = Math.max(1, Math.round(Math.hypot(nx - cx, ny - cy) * reach / FLAME_SPACING))
      for (let step = 1; step <= steps; step++) {
        const t = reach * step / steps
        const wx = cx + (nx - cx) * t, wy = cy + (ny - cy) * t
        if (Math.floor(wx / TILE_SIZE) !== trail.x || Math.floor(wy / TILE_SIZE) !== trail.y) continue
        flames.push({ x: wx - scroll.x, y: wy - scroll.y, variant: (variant + step) & 7, alpha: flameAlpha })
      }
    }
    if (track) {
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.lineWidth = TRACK_WIDTH
      ctx.strokeStyle = TRACK_INK
      ctx.stroke()
      ctx.lineWidth = 0.9
      ctx.strokeStyle = TRACK_SHEEN
      ctx.stroke()
    }
    // BUG-a4fca5d8b35f40fbad3923f5c43bf8b5: ignition changes only the flame overlay.
    // The ink spans roughly half the transparent stamp, about one 4 px tread.
    ctx.drawImage(atlas, variant * size, 0, size, size, x - 5, y - 5, 10, 10)
    if (!lit || grid?.[trail.y]?.[trail.x]?.fire) continue
    flames.push({ x, y, variant, alpha: flameAlpha })
  }
  // Paint one complete irregular sprite per observed stationary leak, not a
  // tile-rectangle stencil. Only existing visible marks contribute to its size.
  for (const puddle of motion.puddles) {
    const visible = [...puddle.members].filter(mark => drawableMarkAt(mark.x, mark.y) === mark)
    if (!visible.length) continue
    const x = puddle.x - scroll.x, y = puddle.y - scroll.y
    if (x < -100 || x > width + 100 || y < -100 || y > height + 100) continue
    const variant = (Math.imul(puddle.tx, 73856093) ^ Math.imul(puddle.ty, 19349663)) >>> 5 & 7
    const stamp = puddleStampSize(puddle, visible.length)
    ctx.save()
    ctx.globalAlpha = OIL_ART_OPACITY * Math.max(...visible.map(alphaFor))
    ctx.drawImage(atlas, variant * size, 0, size, size, x - stamp / 2, y - stamp / 2, stamp, stamp)
    ctx.restore()
    for (const mark of visible) {
      if (mark.litAt == null || grid?.[mark.y]?.[mark.x]?.fire) continue
      normalFlames.push({ x: mark.x === puddle.tx && mark.y === puddle.ty ? x : (mark.x + 0.5) * TILE_SIZE - scroll.x,
        y: mark.x === puddle.tx && mark.y === puddle.ty ? y : (mark.y + 0.5) * TILE_SIZE - scroll.y,
        tx: mark.x, ty: mark.y, alpha: flameAlphaFor(mark) })
    }
  }
  if (inkCtx) {
    // Remove only the foreground silhouette from oil ink. Existing visible
    // decoration pixels remain untouched, including their transparent edges.
    ctx.save()
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'destination-out'
    foregroundMask(ctx)
    ctx.restore()
    ctx.restore()
    ctx = targetCtx
    ctx.save()
    ctx.resetTransform()
    ctx.globalAlpha = 1
    ctx.drawImage(inkCtx.canvas, 0, 0, targetCtx.canvas.width, targetCtx.canvas.height)
    ctx.restore()
    ctx.save()
  }
  // Complete every dark ground stroke and pool before any flame sprite.
  // Adjacent marks can overlap the flame of an earlier mark.
  // Segments can meet on adjacent tiles or at a turn. Suppress nearly
  // coincident decorative flames with a bounded screen-space neighbourhood
  // check without changing any of the authoritative tile fire states.
  const flameBuckets = new Map()
  for (const { x, y, variant, alpha } of flames) {
    if (alpha <= 0) continue
    const bx = Math.floor(x / MIN_FLAME_DISTANCE), by = Math.floor(y / MIN_FLAME_DISTANCE)
    let crowded = false
    for (let dy = -1; dy <= 1 && !crowded; dy++) {
      for (let dx = -1; dx <= 1 && !crowded; dx++) {
        const points = flameBuckets.get(`${bx + dx},${by + dy}`)
        if (points?.some(([px, py]) => Math.hypot(x - px, y - py) < MIN_FLAME_DISTANCE)) crowded = true
      }
    }
    if (crowded) continue
    const key = `${bx},${by}`
    const bucket = flameBuckets.get(key)
    if (bucket) bucket.push([x, y])
    else flameBuckets.set(key, [[x, y]])
    ctx.globalAlpha = alpha
    const frame = (Math.floor(now / 70) + variant * 3) & 15
    if (sheet) {
      const col = (frame % 8) * 64, row = (frame >> 3) * 128
      ctx.drawImage(sheet, col, row, 64, 128, x - 4, y - 10, 8, 13)
      ctx.globalAlpha *= 0.45
      ctx.drawImage(sheet, col, row + 256, 64, 128, x - 5, y - 17, 10, 15)
    } else {
      ctx.fillStyle = '#ffae19'
      ctx.beginPath()
      ctx.ellipse(x, y - 3, 2.2, 4 + Math.sin(frame), 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  for (const f of normalFlames) if (f.alpha > 0) drawOrdinaryFireArt(ctx, f.x, f.y + 5, f.tx, f.ty, f.alpha, now)
  ctx.restore()
}

import { loadPreparedImage } from './prepared/imagePreparation.js'
import { strokeFoam } from './wakeFoam.js'
import { TILE_SIZE, BRIDGE_PILLAR_WAVES } from '../config.js'
import { collapseTimes, bridges, BRIDGE_HP } from '../game/bridgeRoads.js'

// FEAT-a9fb1efbbe2b453daed726b690d3ec0c
// Deck coordinates are longitudinal. Transpose for N/S spans so the
// visible fascia and cast shadow stay on the south or east side.
// Restore replaces span objects. Keep the bounded set of prepared variants
// on the grid, indexed by length and the three geometry flags.
const art = new WeakMap()
function variantKey(span) {
  return span.length * 8 + (span.vertical ? 4 : 0) + (span.joinStart ? 2 : 0) + (span.joinEnd ? 1 : 0)
}
const pad = 32
const damageSites = [16, 8, 24]

function drawDeck(c, image, span) {
  const length = span.length * 32
  const left = span.joinStart ? 0 : 20
  const right = span.joinEnd ? 0 : 20
  const width = length + left + right
  const sx = span.joinStart ? 72 : 0
  const sw = 2172 - sx - (span.joinEnd ? 72 : 0)
  const side = span.vertical ? 5 : 24
  c.drawImage(image, sx, 128, sw, 360, -left, -1, width, 65)
  // End supports only. Keep the navigable center free of pillars.
  for (const fraction of [0, .75]) {
    c.drawImage(image, sx + fraction * sw, 488, sw / 4, 176, fraction * width - left, 64, width / 4, side)
  }
}

function bake(image, span, scale) {
  const length = span.length * 32
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil((length + 2 * pad) * scale)
  canvas.height = Math.ceil((64 + 2 * pad) * scale)
  const c = canvas.getContext('2d')
  if (!c || c.isContextLost?.()) return null
  c.scale(scale, scale)
  c.translate(pad, pad)
  c.imageSmoothingEnabled = true
  c.imageSmoothingQuality = 'high'
  drawDeck(c, image, span)
  const left = span.joinStart ? 0 : 20
  const right = span.joinEnd ? 0 : 20
  const width = length + left + right
  c.save()
  c.beginPath()
  c.rect(-left, 7, width, 42)
  c.clip()
  c.globalCompositeOperation = 'destination-in'
  const fade = c.createLinearGradient(-left, 0, length + right, 0)
  const ramp = Math.min(.5, 48 / width)
  fade.addColorStop(0, left ? 'transparent' : 'white')
  fade.addColorStop(ramp, 'white')
  fade.addColorStop(1 - ramp, 'white')
  fade.addColorStop(1, right ? 'transparent' : 'white')
  c.fillStyle = fade
  c.fillRect(-left, 7, width, 42)
  c.restore()
  // Cast from the alpha silhouette so the collapsed gap stays transparent.
  c.globalCompositeOperation = 'destination-over'
  c.shadowBlur = 7 * scale
  c.shadowColor = '#091116cb'
  c.shadowOffsetY = (span.vertical ? 5 : 12) * scale
  c.shadowOffsetX = 4 * scale
  c.drawImage(canvas, -pad, -pad, canvas.width / scale, canvas.height / scale)
  c.shadowBlur = c.shadowOffsetX = c.shadowOffsetY = 0
  // IMP-027cac2c840949d78fd217a73e208ee2. Ground both sets of
  // supports at their actual projected feet, including single sections.
  if (!span.vertical) {
    // Let the shadow die out inside the existing lower atlas gutter.
    c.globalCompositeOperation = 'destination-in'
    const falloff = c.createLinearGradient(0, 87, 0, 64 + pad)
    falloff.addColorStop(0, 'white')
    falloff.addColorStop(1, 'transparent')
    c.fillStyle = falloff
    c.fillRect(-pad, -pad, length + 2 * pad, 64 + 2 * pad)
    c.globalCompositeOperation = 'destination-over'
    for (const center of [width * .084 - left, width * .916 - left]) {
      c.save()
      c.translate(center, 85)
      c.scale(1, .34)
      const radius = width * .078
      const contact = c.createRadialGradient(0, 0, 0, 0, 0, radius)
      contact.addColorStop(0, '#08181ed9')
      contact.addColorStop(1, '#08181e00')
      c.fillStyle = contact
      c.fillRect(-radius, -radius, radius * 2, radius * 2)
      c.restore()
    }
  }
  return canvas
}

function scorch(scale) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = Math.ceil(56 * scale)
  const c = canvas.getContext('2d')
  if (!c || c.isContextLost?.()) return null
  c.scale(scale, scale)
  const shade = c.createRadialGradient(28, 27, 2, 28, 27, 26)
  shade.addColorStop(0, '#15120fee')
  shade.addColorStop(1, '#23160700')
  c.fillStyle = shade
  c.fillRect(0, 0, 56, 56)
  c.strokeStyle = '#29231e'
  c.lineWidth = 1.5
  c.beginPath()
  c.moveTo(20, 2)
  c.lineTo(28, 16)
  c.lineTo(25, 24)
  c.lineTo(35, 38)
  c.lineTo(30, 52)
  c.moveTo(25, 24)
  c.lineTo(18, 24)
  c.lineTo(9, 34)
  c.stroke()
  return canvas
}

export async function prepareBridges(grid, density) {
  const active = bridges(grid)
  if (!active.length) return
  const load = name => {
    const path = '/images/terrain/' + name + '.webp'
    return loadPreparedImage(path).catch(() => loadPreparedImage(path))
  }
  // An unavailable damage variant must not block intact decks or terrain.
  const [whole, broken] = await Promise.all([
    load('river-bridge'), load('river-bridge-broken').catch(() => null)
  ])
  const variants = new Map()
  const scale = Math.min(4, density * TILE_SIZE / 32)
  const mark = scorch(scale)
  for (const span of bridges(grid)) {
    const key = variantKey(span)
    if (!variants.has(key)) {
      const intact = bake(whole, span, scale)
      const damaged = broken && bake(broken, span, scale)
      variants.set(key, { whole: intact, broken: damaged, mark, scale,
        fallback: intact ? null : whole, brokenFallback: damaged ? null : broken })
    }
  }
  art.set(grid, variants)
}

function sink(ctx, span, cached, age) {
  const scale = cached.scale
  const length = span.length * 32
  const impact = Math.min(1, age / 430)
  const water = Math.max(0, (age - 430) / 1150)
  const drop = 14 * impact ** 2 + 9 * water
  ctx.save()
  ctx.scale(scale, scale)
  ctx.translate(length / 2, 32)
  ctx.save()
  ctx.translate(span.vertical ? drop : 0, span.vertical ? 0 : drop)
  ctx.rotate(.09 * impact ** 2)
  ctx.globalAlpha *= (1 - water) ** 2
  ctx.beginPath()
  ctx.rect(-length * .24, -33, length * .48, 65)
  ctx.clip()
  ctx.drawImage(cached.whole, -length / 2 - pad, -32 - pad, length + 2 * pad, 64 + 2 * pad)
  ctx.restore()
  if (water > 0) {
    if (span.vertical) ctx.transform(0, 1, 1, 0, 0, 0)
    ctx.globalAlpha *= 1 - water
    ctx.strokeStyle = '#dbffff'
    ctx.fillStyle = '#e6fffa'
    for (let i = 0; i < 3; i++) {
      ctx.beginPath()
      ctx.ellipse(0, 19, 28 + water * 38 + i * 5, 12 + water * 20 + i * 3, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
    for (let i = 0; i < 28; i++) {
      const t = water * 2
      const height = t * (70 + i % 7 * 9 - 149 * t)
      if (height > 0) ctx.fillRect(Math.cos(i * 2.4) * (31 + t * 32), 20 - height + i % 13, 2, 3)
    }
  }
  ctx.restore()
}

// FEAT-366f99f2b5ce4ea1835dddf38daba3cf / BUG-154e30e0172e4450832eb831e827e59c
// Keep the same projected support coordinates as bake(). Draw only the
// exposed, outward half of each ripple, after static terrain compositing.
export function renderPierWaves(ctx, grid, scroll, width, height, now) {
  if (!BRIDGE_PILLAR_WAVES) return
  const variants = art.get(grid)
  if (!variants) return
  for (const span of bridges(grid)) {
    if (!variants.has(variantKey(span))) continue
    const left = span.joinStart ? 0 : 20
    const length = span.length * 32 + left + (span.joinEnd ? 0 : 20)
    const across = span.vertical ? 68 : 85
    for (let end = 0; end < 2; end++) {
      const along = length * (end ? .916 : .084) - left
      const wx = span.x * TILE_SIZE + (span.vertical ? across : along)
      const wy = span.y * TILE_SIZE + (span.vertical ? along : across)
      const x = wx - scroll.x
      const y = wy - scroll.y
      if (x < -32 || x > width + 32 || y < -32 || y > height + 32) continue
      if (grid[Math.floor(wy / TILE_SIZE)]?.[Math.floor(wx / TILE_SIZE)]?.type !== 'water') continue
      ctx.save()
      ctx.translate(x, y)
      if (span.vertical) ctx.transform(0, 1, 1, 0, 0, 0)
      ctx.lineCap = 'round'
      const phase = now / 2100 + wx * .007 + wy * .013
      const opacity = ctx.globalAlpha
      for (let i = 0; i < 2; i++) {
        const t = (phase + i * .5) % 1
        ctx.globalAlpha = opacity * Math.sin(Math.PI * t)
        ctx.beginPath()
        ctx.ellipse(0, 0, length * .055 + 12 * t, 2 + 9 * t, 0, .14, Math.PI - .14)
        strokeFoam(ctx, 1.5 - t, .65)
      }
      ctx.restore()
    }
  }
}

// Mask only the ship sprite. Keep selection rings and status bars visible.
export function clipShip(ctx, grid, unit, scroll) {
  return clipDecks(ctx, grid, unit.x, unit.y, scroll, 6 * TILE_SIZE)
}

// Restrict the clip to the individual effect, even at high display density.
export function clipDecks(ctx, grid, worldX, worldY, scroll, radius) {
  let clipped = false
  for (const span of bridges(grid)) {
    const width = span.vertical ? 2 : span.length
    const height = span.vertical ? span.length : 2
    if (Math.abs(worldX / TILE_SIZE - span.x - width / 2) > radius / TILE_SIZE + width / 2 ||
        Math.abs(worldY / TILE_SIZE - span.y - height / 2) > radius / TILE_SIZE + height / 2) continue
    if (!clipped) {
      ctx.save()
      ctx.beginPath()
      // Even-odd subtraction needs a surrounding path. The wake never
      // paints outside its radius, including when a deck extends past it.
      ctx.rect(worldX - scroll.x - radius, worldY - scroll.y - radius, radius * 2, radius * 2)
      clipped = true
    }
    const x = span.x * TILE_SIZE - scroll.x
    const y = span.y * TILE_SIZE - scroll.y
    if (!span.broken) ctx.rect(x, y, width * TILE_SIZE, height * TILE_SIZE)
    else for (let end = 0; end < 2; end++) {
      const t = end * .68
      const len = span.length * TILE_SIZE
      if (span.vertical) ctx.rect(x, y + t * len, 2 * TILE_SIZE, .32 * len)
      else ctx.rect(x + t * len, y, .32 * len, 2 * TILE_SIZE)
    }
  }
  if (clipped) ctx.clip('evenodd')
  return clipped
}

export function renderBridges(ctx, grid, scroll, left, top, right, bottom) {
  for (const span of bridges(grid)) {
    if (span.x > right + 1 || span.y > bottom + 1 ||
        span.x + (span.vertical ? 2 : span.length) < left - 1 ||
        span.y + (span.vertical ? span.length : 2) < top - 1) continue
    const cached = art.get(grid)?.get(variantKey(span))
    if (!cached) continue
    const { mark, scale } = cached
    const deck = span.broken ? cached.broken : cached.whole
    ctx.save()
    ctx.translate(span.x * TILE_SIZE - scroll.x, span.y * TILE_SIZE - scroll.y)
    if (span.vertical) ctx.transform(0, 1, 1, 0, 0, 0)
    if (!deck) {
      // Safari can refuse a scratch canvas. Draw from the decoded source
      // only in this recovery path, preserving the navigable broken gap.
      const source = span.broken ? cached.brokenFallback : cached.fallback
      ctx.scale(TILE_SIZE / 32, TILE_SIZE / 32)
      if (source) drawDeck(ctx, source, span)
      ctx.restore()
      continue
    }
    ctx.scale(TILE_SIZE / (32 * scale), TILE_SIZE / (32 * scale))
    if (span.broken && cached.whole && collapseTimes.has(span)) {
      const age = performance.now() - collapseTimes.get(span)
      if (age < 1580) sink(ctx, span, cached, age)
      else collapseTimes.delete(span)
    }
    ctx.drawImage(deck, -pad * scale, -pad * scale)
    const damage = !span.broken ? Math.floor((1 - span.health / BRIDGE_HP) * 4) : 0
    for (let i = 0; mark && i < damage; i++) {
      const x = span.length * damageSites[i]
      ctx.drawImage(mark, (x - 28) * scale, 0)
    }
    ctx.restore()
  }
}

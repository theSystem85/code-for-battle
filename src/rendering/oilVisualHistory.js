// IMP-8f89c5e3326c44369d19b17a7a7faeb6 — client-local oil artwork only.
// Existing mark objects own their visual segments, expiry and burning state.
import { TILE_SIZE } from '../config.js'
import { addMapReplacedListener } from './prepared/mapMutationNotifier.js'

const MAX_SEGMENTS_PER_MARK = 32
const MAX_SAMPLE_DISTANCE = TILE_SIZE * 3
const MAX_SAMPLE_GAP_MS = 1000
const IDLE_MS = 200
let histories = new WeakMap()
addMapReplacedListener(() => { histories = new WeakMap() })

function history(state) {
  let value = histories.get(state)
  if (!value) {
    value = { units: new WeakMap(), segments: new WeakMap(), markPuddle: new WeakMap(), puddles: new Set(), seen: new WeakSet() }
    histories.set(state, value)
  }
  return value
}

// Exact tile-boundary intersections maintain continuous artwork without
// granting a decorative segment to a different or nonexistent tile.
export function splitOilVisualSegment(x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) > MAX_SAMPLE_DISTANCE) return []
  const times = [0, 1]
  function boundaries(a, b, d) {
    if (!d) return
    for (let tile = Math.floor(Math.min(a, b) / TILE_SIZE) + 1; tile * TILE_SIZE < Math.max(a, b); tile++) {
      const t = (tile * TILE_SIZE - a) / d
      if (t > 0 && t < 1) times.push(t)
    }
  }
  boundaries(x0, x1, dx); boundaries(y0, y1, dy)
  times.sort((a, b) => a - b)
  const output = []
  for (let i = 1; i < times.length; i++) {
    const a = times[i - 1], b = times[i]
    if (b - a < 1e-8) continue
    const mid = (a + b) / 2
    output.push({ tx: Math.floor((x0 + dx * mid) / TILE_SIZE), ty: Math.floor((y0 + dy * mid) / TILE_SIZE),
      line: [x0 + dx * a, y0 + dy * a, x0 + dx * b, y0 + dy * b] })
  }
  return output
}

function appendLine(cache, mark, line) {
  let list = cache.segments.get(mark)
  if (!list) { list = []; cache.segments.set(mark, list) }
  const last = list.at(-1)
  if (last && Math.hypot(last[2] - line[0], last[3] - line[1]) < 0.05) {
    const ax = last[2] - last[0], ay = last[3] - last[1]
    const bx = line[2] - line[0], by = line[3] - line[1]
    const len = Math.hypot(ax, ay) * Math.hypot(bx, by)
    // Coalesce nearly collinear motion like the tread artwork, retaining turns.
    if (len && ax * bx + ay * by > 0 && Math.abs(ax * by - ay * bx) / len < 0.025) {
      last[2] = line[2]; last[3] = line[3]
      return
    }
  }
  list.push(line)
  if (list.length > MAX_SEGMENTS_PER_MARK) list.shift()
}

function associate(cache, puddle, mark) {
  if (!mark || cache.markPuddle.has(mark)) return
  cache.markPuddle.set(mark, puddle)
  puddle.members.add(mark)
}

/** All samples are own visible sprites and pre-existing visible oil marks. */
export function sampleOilVisualHistory(state, visibleUnits, now, drawableMarkAt) {
  const cache = history(state)
  const active = new Set((state.oilTrails || []).filter(mark => mark.kind !== 'carpet' && mark.expiresAt > now))
  for (const puddle of cache.puddles) {
    for (const mark of puddle.members) if (!active.has(mark)) puddle.members.delete(mark)
    if (!puddle.members.size) cache.puddles.delete(puddle)
  }
  const stationary = []
  for (const unit of visibleUnits || []) {
    if (!unit || !state.humanPlayer || unit.owner !== state.humanPlayer || unit.oilLeakActive !== true ||
      unit.isAirUnit || unit.isNaval || !Number.isFinite(unit.x) || !Number.isFinite(unit.y)) {
      if (unit) cache.units.delete(unit)
      continue
    }
    const x = unit.x + TILE_SIZE / 2, y = unit.y + TILE_SIZE / 2
    const tx = Math.floor(x / TILE_SIZE), ty = Math.floor(y / TILE_SIZE)
    const mark = drawableMarkAt(tx, ty)
    if (!mark || !active.has(mark)) { cache.units.delete(unit); continue }
    let previous = cache.units.get(unit)
    if (!previous || now < previous.time || now - previous.time > MAX_SAMPLE_GAP_MS ||
      Math.hypot(x - previous.x, y - previous.y) > MAX_SAMPLE_DISTANCE) {
      previous = { x, y, time: now, lastMove: now, puddle: null }
      cache.units.set(unit, previous)
      continue
    }
    // Multiple redraws while paused must neither grow puddles nor record motion.
    if (now <= previous.time) continue
    const distance = Math.hypot(x - previous.x, y - previous.y)
    if (distance > 0.1) {
      for (const sample of splitOilVisualSegment(previous.x, previous.y, x, y)) {
        const ownerMark = drawableMarkAt(sample.tx, sample.ty)
        if (ownerMark && active.has(ownerMark)) appendLine(cache, ownerMark, sample.line)
      }
      previous.lastMove = now
      previous.puddle = null
    } else if (now - previous.lastMove >= IDLE_MS) {
      stationary.push({ previous, mark, x, y, tx, ty })
    }
    previous.x = x; previous.y = y; previous.time = now
  }
  // Movement claims visible segments first, so a nearby stationary unit
  // never mistakes another unit's newly sampled trail for its puddle.
  for (const { previous, mark, x, y, tx, ty } of stationary) {
    let puddle = previous.puddle
    if (!puddle || !cache.puddles.has(puddle)) {
      puddle = cache.markPuddle.get(mark)
      if (!puddle || !cache.puddles.has(puddle)) {
        puddle = { x, y, tx, ty, since: previous.lastMove, lastAt: now, visualSize: 32, members: new Set() }
        cache.puddles.add(puddle)
        associate(cache, puddle, mark)
      }
      if (puddle.lastAt < now && puddle.lastAt > puddle.since) puddle.since += now - puddle.lastAt
      previous.puddle = puddle
    }
    const elapsed = Math.max(0, Math.min(250, now - puddle.lastAt))
    puddle.lastAt = now
    // Only new neighbouring marks may join this spot. Existing unrelated
    // tracks are not reclassified or joined to the current vehicle.
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const neighbor = drawableMarkAt(puddle.tx + ox, puddle.ty + oy)
      if (neighbor && active.has(neighbor) && !cache.seen.has(neighbor) && !cache.segments.has(neighbor)) associate(cache, puddle, neighbor)
    }
    const target = Math.min(196, 32 + Math.max(0, now - puddle.since) / 25, 54 + 45 * Math.sqrt(Math.max(0, puddle.members.size - 1)))
    puddle.visualSize = Math.min(target, puddle.visualSize + elapsed * 0.045)
  }
  for (const mark of active) cache.seen.add(mark)
  return cache
}

// The atlas artwork occupies approximately half its canvas. Gradually grow
// its footprint within the existing visible spill's member tiles.
export function puddleStampSize(puddle, visibleCount) {
  return Math.min(puddle.visualSize, 54 + 45 * Math.sqrt(Math.max(0, visibleCount - 1)))
}

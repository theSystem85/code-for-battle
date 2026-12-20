// IMP-04f1d4e991c04ec08229cd048ac9665e
// One signed strip code per row or column. Keep visual data out of tile
// equality, navigation, map RNG and the simulation's mutation stream.
const routes = new WeakMap()
// Preserve the original narrow-strip save codes. A high bit marks wider reaches.
const wide = 16384
const stripWidth = n => n >= wide ? n % 16 : n % 8
const stripLow = n => n >= wide ? Math.floor((n - wide) / 16) : Math.floor(n / 8)

// BUG-d82e921ccfc643a6ad06f903f9ae1c6b: share the river's geometry and
// downstream direction between ship planning and movement.
// The shader's wave phase travels toward increasing x or y. Return that
// axis only inside the actual channel, including navigable bridge decks.
export function riverAxisAt(grid, x, y) {
  const route = routes.get(grid)
  if (!route) return 0
  const across = route[0] > 0
  const code = Math.abs(route[across ? x : y] || 0)
  const cross = across ? y : x
  return code && cross >= stripLow(code) && cross < stripLow(code) + stripWidth(code) ? (across ? 1 : 2) : 0
}

export function riverSpeedMultiplier(grid, x, y, vx, vy) {
  const axis = riverAxisAt(grid, x, y)
  if (!axis) return 1
  const speed = Math.hypot(vx, vy)
  if (!speed) return 1
  return 1 + 0.25 * (axis === 1 ? vx : vy) / speed
}

// Test a hull aligned with the channel's local tangent. This is used only
// during path searches; normal collision checks still validate real movement.
export function riverHullFits(grid, x, y, length, width, isWater) {
  const axis = riverAxisAt(grid, x, y)
  if (!axis) return false
  const route = routes.get(grid)
  const i = axis === 1 ? x : y
  const a = Math.abs(route[Math.max(0, i - 2)])
  const b = Math.abs(route[Math.min(route.length - 1, i + 2)])
  const slope = ((stripLow(b) + stripWidth(b) / 2) - (stripLow(a) + stripWidth(a) / 2)) / 4
  const inv = 1 / Math.hypot(1, slope)
  const dx = (axis === 1 ? 1 : slope) * inv
  const dy = (axis === 1 ? slope : 1) * inv
  const halfSegment = Math.max(0, (length - width) / 2)
  const side = width * 0.41
  for (let step = -2; step <= 2; step++) {
    for (let edge = -1; edge <= 1; edge++) {
      const px = x + 0.5 + dx * halfSegment * step / 2 - dy * side * edge
      const py = y + 0.5 + dy * halfSegment * step / 2 + dx * side * edge
      if (!isWater(grid, Math.floor(px), Math.floor(py))) return false
    }
  }
  return true
}

export function setRiverRoute(grid, plan) {
  restoreRiverRoute(grid, plan?.strips.map(({ lo, hi }) =>
    (plan.across ? 1 : -1) * ((hi - lo >= 7 ? wide + lo * 16 : lo * 8) + hi - lo + 1)))
}

export function saveRiverRoute(grid) {
  const route = routes.get(grid)
  return route && Array.from(route)
}

export function restoreRiverRoute(grid, codes) {
  routes.delete(grid)
  if (!Array.isArray(codes) || !codes.length) return
  const across = codes[0] > 0
  const height = grid.length
  const width = grid[0]?.length || 0
  if (codes.length !== (across ? width : height)) return
  for (const code of codes) {
    const n = Math.abs(code)
    const size = stripWidth(n)
    if (!Number.isInteger(code) || n > 32767 || (code > 0) !== across ||
        size < 3 || stripLow(n) + size > (across ? height : width)) return
  }
  routes.set(grid, Int16Array.from(codes))
}

// Precompute shared cross sections at tile boundaries. The sign selects
// the downstream axis. Whole quarters encode the half-width, the fraction
// encodes mouth influence in [0,.5]. All values are exact in float32.
export function bakeRiverSections(grid) {
  const route = routes.get(grid)
  if (!route) return null
  const across = route[0] > 0
  const sections = new Float32Array((route.length + 1) * 2)
  for (let i = 0; i <= route.length; i++) {
    const a = Math.abs(route[Math.max(0, i - 1)])
    const b = Math.abs(route[Math.min(route.length - 1, i)])
    const width = stripWidth(a) + stripWidth(b)
    const center = (stripLow(a) + stripLow(b)) / 2 + width / 4
    const fade = Math.min(4, i, route.length - i) / 4
    sections[i * 2] = across ? center : -center
    sections[i * 2 + 1] = width + fade * .5
  }
  return sections
}

export function riverRect(sections, x, y) {
  if (!sections) return [0, 0, 1, 1]
  const across = sections[0] > 0
  const i = (across ? x : y) * 2
  const cross = (across ? y : x) + .5
  // Maximum radius 7.5 plus a tile for the bend and shoreline fringe.
  if (Math.abs(cross - Math.abs(sections[i])) > 10) return [0, 0, 1, 1]
  return [sections[i], sections[i + 2], sections[i + 1], sections[i + 3]]
}

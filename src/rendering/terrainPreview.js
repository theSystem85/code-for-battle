// FEAT-0a09eb999bf5412eae0003d7b348e245 — the contour is a drawing fixture only.
// Live vehicle rendering uses spriteTilt and leaves selection indicators alone.
export function previewRadius(base, origin, sample) {
  const limit = Math.min(1, base / 4)
  return base + Math.max(-limit, Math.min(limit, (origin - sample) * 0.25))
}

function knownLevel(state, x, y, fallback) {
  if (state.shadowOfWarEnabled) {
    const cell = state.visibilityMap?.[y]?.[x]
    if (!cell?.visible || !cell.discovered) return fallback
  }
  const tile = state.mapGrid?.[y]?.[x]
  return tile ? tile.landLevel || 0 : fallback
}

const count = 64
const cosine = new Float64Array(count)
const sine = new Float64Array(count)
const radii = new Float64Array(count)
const xs = new Float64Array(count)
const ys = new Float64Array(count)
const colors = new Array(count)
for (let i = 0; i < count; i++) {
  cosine[i] = Math.cos(i * 2 * Math.PI / count)
  sine[i] = Math.sin(i * 2 * Math.PI / count)
}

export function drawTerrainPreview(ctx, state, unit, cx, cy, size, base, width, height) {
  const outer = (base + 1) * size + 2
  const inner = (base - 1) * size - 2
  if (cx < -outer || cy < -outer || cx > width + outer || cy > height + outer ||
      Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy)) < inner) return

  const x = unit.x / size + 0.5
  const y = unit.y / size + 0.5
  const origin = knownLevel(state, Math.floor(x), Math.floor(y), null)
  if (origin === null) return

  // Sample the nominal rim. Unknown cells contribute no adjustment.
  for (let i = 0; i < count; i++) {
    const sample = knownLevel(state, Math.floor(x + base * cosine[i]), Math.floor(y + base * sine[i]), origin)
    radii[i] = previewRadius(base, origin, sample)
  }

  // Smooth the staircase of tile samples cyclically. Positive weights keep
  // every control point within the same bounds as the original stat.
  for (let i = 0; i < count; i++) {
    const radius = (radii[(i + count - 2) % count] + 4 * radii[(i + count - 1) % count] +
      6 * radii[i] + 4 * radii[(i + 1) % count] + radii[(i + 2) % count]) / 16
    xs[i] = cx + radius * size * cosine[i]
    ys[i] = cy + radius * size * sine[i]
    colors[i] = radius > base ? '#36efa3' : radius < base ? '#ff9060' : '#cce6ff'
  }

  // Shared midpoints give adjacent quadratic arcs identical tangents,
  // including across colour transitions and the wrap back to sample zero.
  ctx.save()
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo((xs[count - 1] + xs[0]) / 2, (ys[count - 1] + ys[0]) / 2)
  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count
    const mx = (xs[i] + xs[next]) / 2
    const my = (ys[i] + ys[next]) / 2
    ctx.quadraticCurveTo(xs[i], ys[i], mx, my)
    if (i === count - 1 || colors[next] !== colors[i]) {
      ctx.strokeStyle = colors[i]
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(mx, my)
    }
  }
  ctx.restore()
}

// Quadratic B-spline gradient at the sprite centre. Use only visible
// neighbours, treating missing samples as a continuation of the centre.
export function spriteTilt(state, unit, size) {
  if (unit.c5Drop || unit.c5Boarding || unit.altitude > 0) return 0
  const x = unit.x / size + 0.5
  const y = unit.y / size + 0.5
  const col = Math.floor(x), row = Math.floor(y)
  const center = knownLevel(state, col, row, null)
  if (center === null) return 0
  const u = x - col, v = y - row
  let dx = 0, dy = 0
  for (let j = -1; j <= 1; j++) {
    const wy = j < 0 ? (1 - v) ** 2 / 2 : j > 0 ? v * v / 2 : 0.5 + v - v * v
    const gy = j < 0 ? v - 1 : j > 0 ? v : 1 - 2 * v
    for (let i = -1; i <= 1; i++) {
      if (!i && !j) continue
      const delta = knownLevel(state, col + i, row + j, center) - center
      if (!delta) continue
      const wx = i < 0 ? (1 - u) ** 2 / 2 : i > 0 ? u * u / 2 : 0.5 + u - u * u
      const gx = i < 0 ? u - 1 : i > 0 ? u : 1 - 2 * u
      dx += delta * gx * wy
      dy += delta * gy * wx
    }
  }
  return Math.max(-0.09, Math.min(0.09, (dy - dx) * 0.1))
}

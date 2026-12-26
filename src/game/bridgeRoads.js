// Only designated crossing planners may replace water. Preserve straight dry roads,
// otherwise search cardinally so a path cannot cut across water diagonally.
export function routeStreet(grid, start, end, radius = 0, allowConflict = false) {
  const w = grid[0].length, h = grid.length
  let encounteredRelief = false
  const blocked = (x, y) => {
    const tile = grid[y][x]
    if (tile.type === 'water') return true
    if (allowConflict || !tile.landLevel) return false
    encounteredRelief = true
    return true
  }
  const stamp = (x, y) => {
    for (let j = Math.max(0, y - radius); j <= Math.min(h - 1, y + radius); j++) {
      for (let i = Math.max(0, x - radius); i <= Math.min(w - 1, x + radius); i++) {
        if (blocked(i, j)) continue
        if (grid[j][i].landLevel) delete grid[j][i].landLevel
        grid[j][i].type = 'street'
      }
    }
  }
  if (grid[start.y][start.x].type === 'water' || grid[end.y][end.x].type === 'water') return false
  if (blocked(start.x, start.y) || blocked(end.x, end.y)) return routeStreet(grid, start, end, radius, true)
  const dx = end.x - start.x, dy = end.y - start.y
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1)
  if (radius) {
    let dry = true
    for (let i = 0; i <= steps && dry; i++) {
      const x = start.x + Math.floor(dx * i / steps)
      const y = start.y + Math.floor(dy * i / steps)
      dry = !blocked(x, y) && !grid[y][x].bridge
    }
    if (dry) {
      for (let i = 0; i <= steps; i++) stamp(start.x + Math.floor(dx * i / steps), start.y + Math.floor(dy * i / steps))
      return true
    }
  }
  const parent = new Int32Array(w * h).fill(-1)
  const queue = new Int32Array(w * h)
  const from = start.y * w + start.x, to = end.y * w + end.x
  queue[0] = parent[from] = from
  let tail = 1
  const visit = (x, y, previous) => {
    const key = y * w + x
    if (parent[key] !== -1 || blocked(x, y)) return
    parent[key] = previous
    queue[tail++] = key
  }
  for (let head = 0; head < tail && parent[to] === -1; head++) {
    const id = queue[head], x = id % w, y = Math.floor(id / w)
    if (x > 0) visit(x - 1, y, id)
    if (x + 1 < w) visit(x + 1, y, id)
    if (y > 0) visit(x, y - 1, id)
    if (y + 1 < h) visit(x, y + 1, id)
  }
  if (parent[to] < 0) return encounteredRelief && routeStreet(grid, start, end, radius, true)
  for (let id = to; id !== from; id = parent[id]) stamp(id % w, Math.floor(id / w))
  stamp(start.x, start.y)
  return true
}

export const BRIDGE_HP = 300
export const collapseTimes = new WeakMap()
const spans = new WeakMap()
const empty = Object.freeze([])

export function bridges(grid) {
  return spans.get(grid) || empty
}

export function eachDeck(span, visit) {
  for (let i = 0; i < span.length; i++) for (let lane = 0; lane < 2; lane++) {
    visit(span.x + (span.vertical ? lane : i), span.y + (span.vertical ? i : lane), i, lane)
  }
}

export function restoreBridges(grid, records = []) {
  for (const old of bridges(grid)) eachDeck(old, (x, y) => {
    if (grid[y]?.[x]?.bridge === old) delete grid[y][x].bridge
    if (grid[y]?.[x]) {
      delete grid[y][x].bridgePier
      delete grid[y][x].bridgeGap
    }
  })
  const list = []
  spans.set(grid, list)
  if (!Array.isArray(records)) return
  for (const record of records.slice(0, 32)) {
    if (!record) continue
    const { x, y, vertical, length, health } = record
    if (![x, y, length].every(Number.isInteger) || typeof vertical !== 'boolean' ||
        length < 3 || length > 7 || !Number.isFinite(health) || health < 0 || health > BRIDGE_HP) continue
    const span = { x, y, vertical, length, health }
    if (record.lake) span.lake = true
    if (!health || (record.broken && health < BRIDGE_HP)) span.broken = true
    let valid = true
    eachDeck(span, (tx, ty) => {
      const tile = grid[ty]?.[tx]
      if (tile?.type !== (span.broken ? 'water' : 'street') || tile.bridge || tile.bridgeGap) valid = false
    })
    if (!valid) continue
    eachDeck(span, (tx, ty, i) => {
      if (span.broken) grid[ty][tx].bridgeGap = true
      else grid[ty][tx].bridge = span
      if (i === 0 || i === length - 1) grid[ty][tx].bridgePier = true
    })
    list.push(span)
  }
  for (const span of list) {
    const next = list.find(b => b.vertical === span.vertical && b.x === span.x + (span.vertical ? 0 : span.length) &&
      b.y === span.y + (span.vertical ? span.length : 0))
    if (next) {
      span.joinEnd = true
      next.joinStart = true
    }
  }
}

export function repairableBridgeAt(grid, x, y) {
  return bridges(grid).find(span => span.health < BRIDGE_HP &&
    x >= span.x && x < span.x + (span.vertical ? 2 : span.length) &&
    y >= span.y && y < span.y + (span.vertical ? span.length : 2))
}

// Divide a crossing evenly so there is never a stub shorter than a hull lane.
export function splitCrossing(x, y, vertical, length, lake = false) {
  const count = Math.ceil(length / 7)
  const sections = []
  for (let i = 0; i < count; i++) {
    const start = Math.round(length * i / count)
    const end = Math.round(length * (i + 1) / count)
    sections.push({ x: x + (vertical ? 0 : start), y: y + (vertical ? start : 0),
      vertical, length: end - start, health: BRIDGE_HP, lake })
  }
  return sections
}

// Only the named central lake is eligible. Rows tagged as open coast or
// outside the original lake footprint cannot be extended into a crossing.
export function addLakeBridge(grid, lake, vertical, protectedTiles) {
  const width = grid[0].length
  const axis = Math.floor((vertical ? width : grid.length) / 2)
  const middle = Math.floor((vertical ? grid.length : width) / 2)
  const tile = (a, b) => vertical ? grid[b]?.[a] : grid[a]?.[b]
  const inside = (a, b) => lake.has(vertical ? b * width + a : a * width + b)
  const banks = (a) => {
    let lo = middle, hi = middle
    while (inside(a, lo - 1)) lo--
    while (inside(a, hi + 1)) hi++
    return { lo, hi }
  }
  for (let d = 2; d <= Math.floor(middle / 3); d++) {
    for (const a of [axis - d - 1, axis + d]) {
      if (!inside(a, middle) || !inside(a + 1, middle)) continue
      const first = banks(a), second = banks(a + 1)
      if (Math.abs(first.lo - second.lo) > 1 || Math.abs(first.hi - second.hi) > 1) continue
      const lo = Math.max(first.lo, second.lo), hi = Math.min(first.hi, second.hi)
      if (hi - lo + 1 < 10) continue
      const safe = [a, a + 1].every(k => {
        for (let j = lo - 1; j <= hi + 1; j++) {
          const t = tile(k, j)
          if (!t || t.bridge || protectedTiles.has(vertical ? `${k},${j}` : `${j},${k}`)) return false
          if (t.type === 'water' && !inside(k, j)) return false
        }
        return true
      })
      if (!safe) continue
      const sections = splitCrossing(vertical ? a : lo, vertical ? lo : a, vertical, hi - lo + 1, true)
      for (let j = lo - 1; j <= hi + 1; j++) tile(a, j).type = tile(a + 1, j).type = 'street'
      restoreBridges(grid, [...bridges(grid), ...sections])
      return
    }
  }
}

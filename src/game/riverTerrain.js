import { splitCrossing, restoreBridges } from './bridgeRoads.js'
// FEAT-d9ea68bcf1fe49e989fe0f510bbc79f2
// A strip per row (or column) keeps generation linear in channel area.
// Stage the whole strip sequence so failed routes leave the original map intact.
export function planRiver(width, height, budget, protectedTiles, random) {
  const horizontal = random() < 0.5
  for (const across of [horizontal, !horizontal]) {
    const length = across ? width : height
    const breadth = across ? height : width
    const maxWidth = Math.min(7, Math.floor(budget / length), Math.floor(breadth / 12))
    if (maxWidth < 3 || length < 24) continue
    const strips = []
    const mid = Math.floor(breadth / 2)
    const amplitude = Math.floor(Math.min(breadth * 0.15, length / 13))
    let sign = random() < 0.5 ? -1 : 1
    let center = mid
    let previous = mid
    for (let section = 1; section <= 6; section++) {
      const start = strips.length
      const end = Math.round(length * section / 6)
      const target = section === 3 ? mid : mid + sign * Math.round(amplitude * (0.5 + random() / 2))
      sign *= -1
      for (let i = start; i < end; i++) {
        const t = (i - start + 1) / (end - start)
        const desired = Math.round(previous + (target - previous) * t * t * (3 - 2 * t))
        center += Math.sign(desired - center)
        const size = maxWidth - Math.round((maxWidth - 3) * t * (1 - t) * 2)
        const lo = center - Math.floor(size / 2)
        strips.push({ lo, hi: lo + size - 1 })
      }
      previous = center
    }
    const blocked = strips.some(({ lo, hi }, i) => {
      for (let j = lo; j <= hi; j++) {
        if (protectedTiles.has(across ? `${i},${j}` : `${j},${i}`)) return true
      }
      return false
    })
    if (blocked) continue
    // An affordable broad reach carries a pair of seven-tile spans.
    // Taper into the original channel and respect the original water budget.
    if (maxWidth === 7 && breadth >= 96 && length >= 36) {
      const first = Math.floor(length / 4)
      const mid = strips[first].lo + 3
      const patch = []
      let total = strips.reduce((n, s) => n + s.hi - s.lo + 1, 0)
      for (let i = first - 8; i <= first + 9; i++) {
        const taper = Math.max(0, first - i - 3, i - first - 4)
        const lo = Math.min(strips[i].lo, mid - 7 + taper)
        const hi = Math.max(strips[i].hi, mid + 6 - taper)
        total += hi - lo - (strips[i].hi - strips[i].lo)
        for (let j = lo; j <= hi; j++) {
          if (protectedTiles.has(across ? `${i},${j}` : `${j},${i}`)) total = Infinity
        }
        patch.push({ lo, hi })
      }
      if (total <= budget && patch.every(s => s.hi - s.lo < 15)) strips.splice(first - 8, patch.length, ...patch)
    }
    return { across, strips }
  }
  return null
}

export function paintRiver(grid, { across, strips }) {
  const open = new Set()
  strips.forEach(({ lo, hi }, i) => {
    for (let j = lo; j <= hi; j++) {
      const tile = across ? grid[j][i] : grid[i][j]
      if (tile.type === 'water') open.add(i)
      tile.type = 'water'
    }
  })
  return open
}

// Reserve two parallel lanes only on matched river strips. Any overlap
// with an existing lake or sea disqualifies the entire cross section.
export function addRiverFords(grid, { across, strips }, open = new Set(), protectedTiles) {
  const tile = (i, j) => across ? grid[j]?.[i] : grid[i]?.[j]
  const spans = []
  for (const fraction of [0.25, 0.75]) {
    const anchor = Math.floor(strips.length * fraction)
    search: for (let delta = 0; delta < strips.length / 4; delta++) {
      for (const i of [anchor - delta, anchor + delta]) {
        if (i < 2 || i + 3 >= strips.length || open.has(i) || open.has(i + 1)) continue
        const { lo, hi } = strips[i]
        if (lo !== strips[i + 1].lo || hi !== strips[i + 1].hi) continue
        if (spans.some(span => Math.abs((across ? span.x : span.y) - i) < 6)) continue
        const dry = j => [i, i + 1].every(k => {
          const t = tile(k, j)
          return t && t.type !== 'water' && !protectedTiles?.has(across ? `${k},${j}` : `${j},${k}`)
        })
        if (!dry(lo - 1) || !dry(hi + 1)) continue
        for (let j = lo - 1; j <= hi + 1; j++) {
          tile(i, j).type = tile(i + 1, j).type = 'street'
        }
        spans.push(...splitCrossing(across ? i : lo, across ? lo : i, across, hi - lo + 1))
        break search
      }
    }
  }
  restoreBridges(grid, spans)
}

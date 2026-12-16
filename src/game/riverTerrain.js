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
    if (!blocked) return { across, strips }
  }
  return null
}

export function paintRiver(grid, { across, strips }) {
  strips.forEach(({ lo, hi }, i) => {
    for (let j = lo; j <= hi; j++) {
      const tile = across ? grid[j][i] : grid[i][j]
      tile.type = 'water'
    }
  })
}

// Find two adjacent short bank-to-bank spans away from the lake and shores.
// Never build a causeway through open sea just to meet a crossing count.
export function addRiverFords(grid, { across, strips }) {
  const tile = (i, j) => across ? grid[j]?.[i] : grid[i]?.[j]
  const limit = Math.min(14, Math.floor((across ? grid.length : grid[0].length) / 4))
  for (const fraction of [0.25, 0.75]) {
    const anchor = Math.floor(strips.length * fraction)
    search: for (let delta = 0; delta <= Math.floor(strips.length / 12); delta++) {
      for (const i of [anchor - delta, anchor + delta]) {
        let left = Math.min(strips[i].lo, strips[i + 1].lo) - 1
        let right = Math.max(strips[i].hi, strips[i + 1].hi) + 1
        const bank = j => tile(i, j)?.type === 'land' && tile(i + 1, j)?.type === 'land'
        while (right - left <= limit && !bank(left)) left--
        while (right - left <= limit && !bank(right)) right++
        if (right - left > limit) continue
        for (let j = left; j <= right; j++) {
          tile(i, j).type = 'street'
          tile(i + 1, j).type = 'street'
        }
        break search
      }
    }
  }
}

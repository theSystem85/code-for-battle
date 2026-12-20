// FEAT-625588329f874b449e6f4cd0bd7c24c4
import { buildCliffDepth, CLIFF_LEVELS } from '../rendering/cliffTerrain.js'

const directions = [[0, 1], [1, 0], [0, -1], [-1, 0]]

// Convert reachable interiors to ordinary land. Closed faces remain solid rock,
// so pathfinding, collision and input all see the same openings.
export function openPlateaus(grid) {
  const height = grid.length
  const width = grid[0].length
  const depth = buildCliffDepth(grid, 0, 0, width, height)
  const at = (x, y) => depth.values[(y - depth.top) * depth.width + x - depth.left]
  const seen = new Uint8Array(width * height)
  for (const level of CLIFF_LEVELS) {
    // At depth five the distance transform saturates. Require a solid
    // neighbourhood there too, so no tile straddles the last cliff face.
    const interior = (x, y) => {
      if (level < 5) return at(x, y) === level + 1
      if (at(x, y) < 5) return false
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (at(x + dx, y + dy) < 5) return false
      }
      return true
    }
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      if (seen[y * width + x] || !interior(x, y)) continue
      const cells = [[x, y]]
      const gates = []
      seen[y * width + x] = 1
      for (const [cx, cy] of cells) {
        for (const [dx, dy] of directions) {
          const nx = cx + dx, ny = cy + dy
          const index = ny * width + nx
          if (interior(nx, ny)) {
            if (!seen[index]) {
              cells.push([nx, ny])
              seen[index] = 1
            }
            continue
          }
          if (at(nx, ny) !== level || grid[ny][nx].type !== 'rock') continue
          const approach = grid[ny + dy]?.[nx + dx]
          if (!approach || approach.ore || approach.seedCrystal || approach.building) continue
          if (approach.type !== 'land' && approach.type !== 'street') continue
          if ((approach.cliffLevel || 0) !== (level - 1) / 2) continue
          gates.push({ x: nx, y: ny, approach })
        }
      }
      if (!gates.length) continue
      for (const [cx, cy] of cells) {
        Object.assign(grid[cy][cx], { type: 'land', cliffLevel: (level + 1) / 2 })
      }
      // Choose opposite ends of long ridges, leaving most of the rim closed.
      const first = gates[0]
      let far = first
      const distance = gate => Math.abs(gate.x - first.x) + Math.abs(gate.y - first.y)
      for (const gate of gates) if (distance(gate) > distance(far)) far = gate
      for (const gate of distance(far) >= 6 ? [first, far] : [first]) {
        Object.assign(grid[gate.y][gate.x], { type: 'land', cliffLevel: level / 2 })
        gate.approach.cliffApproach = true
      }
    }
  }
}

import { areAllied } from '../game/diplomacy.js'
import { hasBuildingFire } from '../game/fireQueries.js'
import { getOilTrailAt } from '../game/oilTrails.js'

// One specialist per classic AI. Evaluate harvesters and structures once per
// decision, independently of map area. Reuse normal attack orders for replay.
export function assignZippoRaid(owner, units, state, grid, now) {
  const zippo = units.find(u => u.owner === owner && u.type === 'flareTank' && u.health > 0 && !u.factoryExit)
  if (!zippo || zippo.isRetreating || zippo.embarkedOnId || zippo.flareJet || now < (zippo.lastDecisionTime || 0) + 600) return
  zippo.lastDecisionTime = now
  let best = null
  let score = Infinity
  if (zippo.ammunition >= 1) {
    for (const unit of units) {
      if (unit.type !== 'harvester' || !unit.harvesting || unit.health <= 0 || !unit.owner ||
          unit.owner === owner || areAllied(state, owner, unit.owner) || unit.embarkedOnId) continue
      const x = unit.tileX, y = unit.tileY
      if (grid[y]?.[x]?.fire || getOilTrailAt(state, x, y)?.litAt != null) continue
      const distance = Math.hypot(x - zippo.tileX, y - zippo.tileY) - 8
      if (distance < score) { best = unit; score = distance }
    }
    for (const b of state.buildings || []) {
      if (!b.owner || b.owner === owner || b.health <= 0 || b.type === 'street' || b.type === 'concreteWall' ||
          areAllied(state, owner, b.owner)) continue
      const distance = Math.hypot(b.x + b.width / 2 - zippo.tileX, b.y + b.height / 2 - zippo.tileY)
      if (distance < score && !hasBuildingFire(grid, b)) { best = b; score = distance }
    }
  }
  if (best === zippo.target) return
  zippo.target = best
  zippo.path = []
  zippo.moveTarget = null
}

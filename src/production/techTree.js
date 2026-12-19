import { productionUnlockRules } from './productionUnlockRules.js'
export { productionUnlockRules } from './productionUnlockRules.js'
import { advancedBuildingTypes, hasBuildingBlueprint } from './advancedBuildingAccess.js'

/** Event-driven tech-tree sync; never called by rendering or simulation updates. */
export function visitProductionUnlocks(playerBuildings, owner, controller) {
  for (const type of advancedBuildingTypes) {
    if (hasBuildingBlueprint(type, owner)) controller.forceUnlockBuildingType(type)
  }
  const counts = Object.create(null)
  const operationalCounts = Object.create(null)
  for (const building of playerBuildings) {
    if (building.owner !== owner || (building.type === 'airstrip' && !(building.health > 0))) continue
    counts[building.type] = (counts[building.type] || 0) + 1
    if (building.health > 0 && !building.isBeingSold) {
      operationalCounts[building.type] = (operationalCounts[building.type] || 0) + 1
    }
  }
  for (const rule of productionUnlockRules) {
    const availableCounts = rule.operational ? operationalCounts : counts
    if (!rule.requires.every(requirement => Array.isArray(requirement)
      ? requirement.some(type => availableCounts[type] > 0)
      : availableCounts[requirement] >= (rule.count || 1))) continue
    if (rule.units) {
      for (const type of rule.units) controller.forceUnlockUnitType(type)
    }
    if (rule.buildings) {
      for (const type of rule.buildings) controller.forceUnlockBuildingType(type)
    }
  }
}

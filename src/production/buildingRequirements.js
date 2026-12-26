import { describeBuildingRequirements } from './buildingPrerequisites.js'
import { buildingData } from '../data/buildingData.js'

// Preserve the sidebar's conditional checks and their requirement-message order.
// Prepared once; both button availability and hover unlock attribution use these.
const requirementsByType = new Map(Object.keys(buildingData).map(type => {
  return [type, describeBuildingRequirements(type)]
}))

export function getBuildingRequirements(type) {
  return requirementsByType.get(type) || []
}

/** Event-driven availability checks, including the original conditional build order. */
export function getMissingBuildingRequirements(type, ownedTypes) {
  const missing = []
  for (const requirement of getBuildingRequirements(type)) {
    const alternatives = [requirement.type].flat()
    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
    // requireAll requirements (civilian orbital payload prerequisites) count as
    // missing until every listed building is owned.
    if (requirement.requireAll) {
      if (alternatives.every(alternative => ownedTypes.has(alternative))) continue
      const name = alternatives.map(alternative => buildingData[alternative].displayName).join(' and ')
      if (!missing.includes(name)) missing.push(name)
      continue
    }
    if (alternatives.some(type => ownedTypes.has(type))) continue
    if (requirement.after && !requirement.after.every(prerequisite => ownedTypes.has(prerequisite))) continue
    const name = alternatives.map(type => buildingData[type].displayName).join(' or ')
    if (!missing.includes(name)) missing.push(name)
  }
  return missing
}

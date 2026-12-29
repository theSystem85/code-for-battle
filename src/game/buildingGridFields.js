import { buildingData } from '../data/buildingData.js'

// Construction yards have a separate factory contribution. Restoring a
// second default building contribution would double that source on old saves.
export function restoredBuildingGridPower(building) {
  if (Number.isFinite(building.power)) return building.power
  return building.type === 'constructionYard' ? undefined : buildingData[building.type]?.power
}

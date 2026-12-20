export const BUILDING_CONSTRUCTION_DURATION_MS = 5000

export function getBuildingConstructionElapsed(building, simulationNow) {
  return Number.isFinite(building.simulationConstructionStartedAt)
    ? Math.max(0, Math.min(BUILDING_CONSTRUCTION_DURATION_MS, simulationNow - building.simulationConstructionStartedAt))
    : 0
}

// Called only by the authoritative simulation. Rendering can be skipped or run
// multiple times per tick and must never complete an in-progress building.
export function advanceBuildingConstruction(building, simulationNow) {
  if (building.constructionFinished !== false || !Number.isFinite(simulationNow)) return false
  if (!Number.isFinite(building.simulationConstructionStartedAt)) {
    building.simulationConstructionStartedAt = simulationNow
  }
  if (getBuildingConstructionElapsed(building, simulationNow) < BUILDING_CONSTRUCTION_DURATION_MS) return false
  building.constructionFinished = true
  return true
}

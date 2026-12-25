// Metadata-only policy checks. Keep this dependency-free for network/replay
// lifecycle gates; geometry and placement stay in ordinaryBlueprintReservation.
export const ORDINARY_CIVILIAN_BUILDING_TYPES = Object.freeze(['powerPlant', 'oreRefinery', 'hospital', 'gasStation', 'vehicleFactory', 'vehicleWorkshop', 'fireDepartment'])
export const ORDINARY_BLUEPRINT_POLICY_VERSION = 1
export function isOrdinaryBlueprintReservation(blueprint) {
  return ORDINARY_CIVILIAN_BUILDING_TYPES.includes(blueprint?.type) && blueprint.reservation?.version === ORDINARY_BLUEPRINT_POLICY_VERSION
}

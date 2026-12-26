// Abstract gameplay wait aligned with the authored launch presentation, not
// a simulation of an actual launch vehicle.
export const ORBITAL_RETURN_SEQUENCE_SECONDS = 218
export const ORBITAL_RETURN_SEQUENCE_MS = ORBITAL_RETURN_SEQUENCE_SECONDS * 1000
export const ORBITAL_RETURN_REQUIREMENT = 'Waiting for Booster and Starship to return'

export function orbitalReturnClock(simulationTime) {
  return Number.isFinite(simulationTime) && simulationTime >= 0 ? simulationTime : 0
}

export function validOrbitalReturnDeadline(value) {
  return Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER
}

export function isOrbitalReturnPending(holdings, simulationTime) {
  const deadline = holdings?.returnReadyAt
  return validOrbitalReturnDeadline(deadline) && deadline > orbitalReturnClock(simulationTime)
}

export function orbitalReturnDeadline(simulationTime) {
  return Math.min(Number.MAX_SAFE_INTEGER, orbitalReturnClock(simulationTime) + ORBITAL_RETURN_SEQUENCE_MS)
}

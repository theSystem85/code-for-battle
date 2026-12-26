import { getCivilianOrbitalOwnedCounts, isCivilianOrbitalLocalScope } from './civilianOrbitalPayloads.js'

const normalizeOwner = owner => owner === 'player' ? 'player1' : owner
const CIVILIAN_POWER_UNITS_PER_ARRAY = 100

/**
 * Standalone fictional civilian utility capacity. Never writes the shared
 * grid, powerSupplyByOwner, production multipliers or other gameplay state.
 * Derived from persisted holdings and ordinary placed building state so no
 * second save ledger or duplicate per-receiver contribution is necessary.
 */
export function getCivilianReceiverCapacity(state) {
  const owned = getCivilianOrbitalOwnedCounts(state).solar
  const installed = Math.min(Number.MAX_SAFE_INTEGER, owned * CIVILIAN_POWER_UNITS_PER_ARRAY)
  const online = Boolean(state?.humanPlayer && isCivilianOrbitalLocalScope(state) &&
    (state.buildings || []).some(building =>
      building?.type === 'civilianReceiverStation' &&
      normalizeOwner(building.owner) === normalizeOwner(state.humanPlayer) &&
      building.health > 0 && !building.isBeingSold &&
      building.constructionFinished !== false && !building.powerDisconnected))
  return { installed, available: online ? installed : 0, online }
}

export function describeCivilianReceiverCapacity(state) {
  const { available, installed, online } = getCivilianReceiverCapacity(state)
  return `Civilian: ${available}/${installed} units · ${online ? 'online' : 'offline'}`
}

import { areAllied, diplomacyOwner } from './diplomacy.js'

// FEAT-5e893f15b54d43b887931d1ac1d9e955: a small abstract game-stat penalty,
// independent of steering, commands, targeting and physical mass.
export const CONTACT_PENALTY_COOLDOWN_MS = 2000

export function readContactPenaltyUntil(unit) {
  return Number.isFinite(unit?.contactPenaltyUntil) && unit.contactPenaltyUntil >= 0
    ? unit.contactPenaltyUntil
    : null
}

export function restoreContactPenaltyUntil(entity, sourceSimulationTime, targetSimulationTime) {
  const until = readContactPenaltyUntil(entity)
  if (until === null || !Number.isFinite(sourceSimulationTime) || !Number.isFinite(targetSimulationTime)) return until
  return Math.max(0, until + Math.floor(targetSimulationTime) - Math.floor(sourceSimulationTime))
}

function eligibleGroundEntity(entity) {
  return entity && !entity.isAirUnit && !entity.isNaval &&
    !entity.embarkedOnId && !entity.factoryExit &&
    Number.isFinite(entity.health) && entity.health > 0 &&
    Number.isFinite(entity.maxHealth) && entity.maxHealth > 0
}

export function applyPassiveContactPenalty(first, second, state, simulationTime, movingContact) {
  if (!movingContact || !Number.isFinite(simulationTime) || simulationTime < 0 ||
      first === second || !eligibleGroundEntity(first) || !eligibleGroundEntity(second)) return false
  const ownerA = diplomacyOwner(first.owner)
  const ownerB = diplomacyOwner(second.owner)
  if (!/^player[1-4]$/.test(ownerA) || !/^player[1-4]$/.test(ownerB) ||
      ownerA === ownerB || areAllied(state, ownerA, ownerB)) return false

  return applyDebouncedPenalty(first, second, simulationTime)
}

// A wreck is an inert neutral prop for this interaction regardless of its
// historic owner metadata, which remains available for existing UI/accounting.
export function applyWreckContactPenalty(entity, wreck, simulationTime, movingContact) {
  if (!movingContact || !Number.isFinite(simulationTime) || simulationTime < 0 ||
      !eligibleGroundEntity(entity) || !eligibleGroundEntity(wreck) || entity === wreck ||
      wreck.towedBy || wreck.isBeingRecycled) return false
  return applyDebouncedPenalty(entity, wreck, simulationTime)
}

function applyDebouncedPenalty(first, second, simulationTime) {
  const now = Math.floor(simulationTime)
  // Both entities share a short cooldown. A continuing or simultaneous contact
  // cannot repeatedly subtract health every frame or from several neighbours.
  if ((readContactPenaltyUntil(first) ?? 0) > now || (readContactPenaltyUntil(second) ?? 0) > now) return false

  // Durability is the existing abstract max-health stat, never a physical mass.
  // The less durable entity loses two game HP; the more durable one loses one.
  // Equally durable entities each lose one. Passive loss alone never destroys.
  const firstLoss = first.maxHealth < second.maxHealth ? 2 : 1
  const secondLoss = second.maxHealth < first.maxHealth ? 2 : 1
  first.health -= Math.min(firstLoss, Math.max(0, first.health - 1))
  second.health -= Math.min(secondLoss, Math.max(0, second.health - 1))
  first.contactPenaltyUntil = now + CONTACT_PENALTY_COOLDOWN_MS
  second.contactPenaltyUntil = now + CONTACT_PENALTY_COOLDOWN_MS
  return true
}

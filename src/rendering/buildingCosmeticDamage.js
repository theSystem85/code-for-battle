// FEAT-8e783c762f2b449f95ed648f0e4ebc4b — cosmetic damaged-building map sprite threshold (no gameplay changes).

/** Strongly damaged map art applies only below 25% of max HP; at exactly 25% and above use intact art. */
export const BUILDING_HEAVILY_DAMAGED_HEALTH_RATIO = 0.25

export function isBuildingHeavilyDamagedForCosmetics(building) {
  if (!building || building.health <= 0) return false
  const maxHealth = building.maxHealth
  if (!Number.isFinite(maxHealth) || maxHealth <= 0) return false
  return building.health / maxHealth < BUILDING_HEAVILY_DAMAGED_HEALTH_RATIO
}

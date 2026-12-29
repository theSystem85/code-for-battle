// A wall pedestal is a single 1×1 structure presentation/health variant.
// The original building's base type and all other behavior remain unchanged.
const WALL_PEDESTAL_TYPES = new Set(['turretGunV1', 'turretGunV2', 'turretGunV3'])
export const WALL_PEDESTAL_HEALTH_MULTIPLIER = 1.2

function normalizedOwner(owner) {
  return owner === 'player' ? 'player1' : owner
}

export function acceptsWallPedestal(type) {
  return WALL_PEDESTAL_TYPES.has(type)
}

export function hasWallPedestal(building) {
  return building?.wallPedestal === true && acceptsWallPedestal(building.type)
}

export function isWallStructure(building) {
  return building?.type === 'concreteWall' || building?.type === 'wallGateHorizontal' || building?.type === 'wallGateVertical' || hasWallPedestal(building)
}

export function eligibleWallPedestal(type, wall, owner) {
  return acceptsWallPedestal(type) && wall?.type === 'concreteWall' &&
    Boolean(owner) && normalizedOwner(wall.owner) === normalizedOwner(owner) &&
    wall.width === 1 && wall.height === 1 && wall.health > 0 &&
    wall.constructionFinished !== false && !wall.isBeingBuilt && !wall.isBeingSold
}

export function structureVariantMaxHealth(building, baseHealth) {
  return hasWallPedestal(building) ? Math.round(baseHealth * WALL_PEDESTAL_HEALTH_MULTIPLIER) : baseHealth
}

// Idempotent for a network/save snapshot which already contains the variant.
export function markWallPedestal(building) {
  if (!acceptsWallPedestal(building?.type) || hasWallPedestal(building)) return false
  building.wallPedestal = true
  if (Number.isFinite(building.maxHealth) && building.maxHealth > 0) {
    const ratio = Math.max(0, Math.min(1, building.health / building.maxHealth))
    building.maxHealth = structureVariantMaxHealth(building, building.maxHealth)
    building.health = Math.round(building.maxHealth * ratio)
  }
  return true
}

const normalizeOwner = owner => owner === 'player' ? 'player1' : owner

export function hasOperationalBuilding(buildings, type, owner, requireCompleted = false) {
  return (buildings || []).some(building => building.type === type && normalizeOwner(building.owner) === normalizeOwner(owner)
    && building.health > 0 && !building.isBeingSold && !building.powerDisconnected
    && (!requireCompleted || building.constructionFinished !== false))
}

// Research requires a completed facility, regardless of who controls the party.
// Older snapshots can omit the construction flag; only an explicit false means
// construction is still in progress. Existing non-research service rules are unchanged.
export function hasOperationalResearchFacility(buildings, type, owner) {
  return hasOperationalBuilding(buildings, type, owner, true)
}

export function hasResearchCenterPrerequisites(buildings, owner) {
  return hasOperationalResearchFacility(buildings, 'radarStation', owner) && hasOperationalResearchFacility(buildings, 'commandCenter', owner)
}

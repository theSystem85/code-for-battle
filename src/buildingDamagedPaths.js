// FEAT-8e783c762f2b449f95ed648f0e4ebc4b — damaged building asset paths (cosmetic only).

export function damagedPublicPathForIntact(intactPublicPath) {
  if (!intactPublicPath) return null
  const base = intactPublicPath.split('/').pop().replace(/\.webp$/i, '')
  return `images/map/buildings/damaged/${base}_damaged.webp`
}

export function getBuildingDamagedImagePath(buildingType, intactMap) {
  if (buildingType === 'mineClearance') {
    return 'images/map/buildings/damaged/mineclearance_map_damaged.webp'
  }
  return damagedPublicPathForIntact(intactMap?.[buildingType])
}

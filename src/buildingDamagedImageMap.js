// FEAT-8e783c762f2b449f95ed648f0e4ebc4b — damaged building map sprite manifest (cosmetic only).
import { buildingImageMap } from './buildingImageMap.js'
import { damagedPublicPathForIntact, getBuildingDamagedImagePath } from './buildingDamagedPaths.js'

export { getBuildingDamagedImagePath }

export const buildingDamagedImageMap = Object.freeze({
  ...Object.fromEntries(
    Object.entries(buildingImageMap)
      .filter(([key]) => key !== 'concreteWall')
      .map(([key, intactPath]) => [key, damagedPublicPathForIntact(intactPath)])
  ),
  mineClearance: 'images/map/buildings/damaged/mineclearance_map_damaged.webp'
})

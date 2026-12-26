import { describe, it, expect } from 'vitest'
import {
  BUILDING_HEAVILY_DAMAGED_HEALTH_RATIO,
  isBuildingHeavilyDamagedForCosmetics
} from '../../src/rendering/buildingCosmeticDamage.js'
import { buildingDamagedImageMap } from '../../src/buildingDamagedImageMap.js'
import { buildingImageMap } from '../../src/buildingImageMap.js'
import fs from 'node:fs'
import path from 'node:path'

describe('building cosmetic damage', () => {
  it('[U09701] treats exactly 25% HP as intact art threshold', () => {
    expect(BUILDING_HEAVILY_DAMAGED_HEALTH_RATIO).toBe(0.25)
    expect(isBuildingHeavilyDamagedForCosmetics({ health: 25, maxHealth: 100 })).toBe(false)
    expect(isBuildingHeavilyDamagedForCosmetics({ health: 24.99, maxHealth: 100 })).toBe(true)
    expect(isBuildingHeavilyDamagedForCosmetics({ health: 0, maxHealth: 100 })).toBe(false)
  })

  it('[U09702] lists damaged map paths for every supported building image key', () => {
    const intactKeys = Object.keys(buildingImageMap).filter(key => key !== 'concreteWall')
    expect(intactKeys.every(key => buildingDamagedImageMap[key])).toBe(true)
    expect(buildingDamagedImageMap.mineClearance).toMatch(/mineclearance_map_damaged\.webp$/)
  })

  it('[U09705] defines five complete 3x3 building rubble tile groups in sheet metadata', () => {
    const meta = JSON.parse(fs.readFileSync('public/images/map/sprite_sheets/building_rubble_3x3.json', 'utf8'))
    const tilesByGroup = new Map()
    for (const tile of Object.values(meta.tiles)) {
      const groupLabel = tile.tags?.find(tag => /^group_\d+$/.test(tag))
      if (!groupLabel || !tile.tags.includes('building_rubble')) continue
      const bucket = tilesByGroup.get(groupLabel) || []
      bucket.push(tile)
      tilesByGroup.set(groupLabel, bucket)
    }
    expect(tilesByGroup.size).toBe(5)
    for (const tiles of tilesByGroup.values()) {
      expect(tiles).toHaveLength(9)
    }
    expect(fs.existsSync('public/images/map/sprite_sheets/building_rubble_3x3.webp')).toBe(true)
  })

  it('[U09704] passes rubble and damaged alpha QA gates for shipped WebP assets', async() => {
    const { qaDamagedBuildings, qaRubbleVariants } = await import('../../scripts/qa-building-damage-art-1419.mjs')
    const damaged = await qaDamagedBuildings()
    const rubble = await qaRubbleVariants()
    expect(damaged.failures, JSON.stringify(damaged.results.filter(r => !r.ok))).toBe(0)
    expect(rubble.failures, JSON.stringify(rubble.variants.filter(v => !v.ok))).toBe(0)
    for (const variant of rubble.variants) {
      expect(variant.gridCellsCovered).toBeGreaterThanOrEqual(8)
      expect(variant.nineSpotPeaks).toBeLessThan(7)
      expect(variant.bakedChecker).toBe(0)
      expect(variant.bakedWhite).toBe(0)
    }
  })

  it('[U09703] ships decodable damaged WebP for every manifest entry', () => {
    const publicRoot = path.resolve('public')
    for (const rel of Object.values(buildingDamagedImageMap)) {
      const file = path.join(publicRoot, rel)
      expect(fs.existsSync(file), rel).toBe(true)
      expect(fs.statSync(file).size).toBeGreaterThan(200)
    }
  })
})

import { describe, it, expect } from 'vitest'
import {
  BUILDING_HEAVILY_DAMAGED_HEALTH_RATIO,
  isBuildingHeavilyDamagedForCosmetics
} from '../../src/rendering/buildingCosmeticDamage.js'
import { buildingDamagedImageMap } from '../../src/buildingDamagedImageMap.js'
import { buildingImageMap } from '../../src/buildingImageMap.js'
import { Buffer } from 'node:buffer'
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
    const { qaDamagedBuildings, qaRubbleVariants, qaPreparedDamagedTiers } = await import('../../scripts/qa-building-damage-art-1419.mjs')
    const damaged = await qaDamagedBuildings()
    const rubble = await qaRubbleVariants()
    expect(damaged.failures, JSON.stringify(damaged.results.filter(r => !r.ok))).toBe(0)
    expect(rubble.failures, JSON.stringify(rubble.variants.filter(v => !v.ok))).toBe(0)
    const prepared = await qaPreparedDamagedTiers()
    expect(prepared.results).toHaveLength(Object.keys(buildingDamagedImageMap).length * 3)
    const receiver = prepared.results.filter(r => r.id === 'building:civilianReceiverStation:damaged')
    expect(receiver.map(r => r.density)).toEqual([1, 2, 3])
    expect(receiver.every(r => r.ok)).toBe(true)
    expect(prepared.failures, JSON.stringify(prepared.results.filter(r => !r.ok))).toBe(0)
    for (const variant of rubble.variants) {
      expect(variant.gridCellsCovered).toBe(9)
      expect(variant.visibleFramePixels).toBe(0)
      expect(variant.hasAlpha).toBe(true)
      expect(variant.preparedOk).toBe(true)
      expect(variant.footprintWidthRatio).toBeGreaterThanOrEqual(0.85)
      expect(variant.footprintHeightRatio).toBeGreaterThanOrEqual(0.8)
      expect(variant.nineSpotPeaks).toBeLessThan(7)
      expect(variant.bakedChecker).toBe(0)
      expect(variant.bakedWhite).toBe(0)
    }
  })

  it('[U09706] ignores faint antialias RGB but rejects a visible matte or underfilled footprint', async() => {
    const { default: sharp } = await import('sharp')
    const { qaOneRubbleImage } = await import('../../scripts/qa-building-damage-art-1419.mjs')
    const width = 192
    async function fixture(opaqueMatte = false, tight = false) {
      const pixels = Buffer.alloc(width * width * 4)
      for (let y = 0; y < width; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4
          const debris = x >= 8 && x < 184 &&
            y >= (tight ? 36 : 8) && y < (tight ? 156 : 184)
          const light = ((x >> 4) + (y >> 4)) & 1 ? 180 : 240
          pixels[i] = debris ? 100 : light
          pixels[i + 1] = debris ? 90 : light
          pixels[i + 2] = debris ? 80 : light
          pixels[i + 3] = debris || opaqueMatte ? 255 : 5
        }
      }
      return sharp(pixels, { raw: { width, height: width, channels: 4 } }).png().toBuffer()
    }
    const clean = await qaOneRubbleImage(await fixture(), 'alpha')
    const matte = await qaOneRubbleImage(await fixture(true), 'alpha')
    const tight = await qaOneRubbleImage(await fixture(false, true), 'alpha')
    expect(clean.ok).toBe(true)
    expect(matte.ok).toBe(false)
    expect(matte.visibleFramePixels).toBeGreaterThan(0)
    expect(tight.ok).toBe(false)
    expect(tight.footprintHeightRatio).toBeLessThan(0.8)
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

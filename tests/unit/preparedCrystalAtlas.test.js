import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TextureManager } from '../../src/rendering/textureManager.js'

// These tests load the REAL prepared gameplay atlas committed under
// public/images/prepared-map-sprites/ so the shipped bytes, not a mock, are
// verified: sulfur (yellow) cells must exist for every density, the decoded
// final atlas must stay under the iPhone memory budget asserted by E2E
// E00316, and sulfur sprite selection must resolve to yellow cells.
const PREPARED_CRYSTAL_ATLAS = 'public/images/prepared-map-sprites/crystals_q90_1024x1024.json'
const CRYSTAL_SHEET_PATH = 'images/map/sprite_sheets/crystals_q90_1024x1024.webp'
const IPHONE_DECODED_BUDGET = 600000

function preparedCrystalManifest() {
  return JSON.parse(readFileSync(PREPARED_CRYSTAL_ATLAS, 'utf8'))
}

function countByFamily(manifest) {
  const counts = { ore: 0, red: 0, yellow: 0 }
  for (const sprite of manifest.sprites) {
    if (sprite.tags.includes('ore')) counts.ore++
    if (sprite.tags.includes('red')) counts.red++
    if (sprite.tags.includes('yellow')) counts.yellow++
  }
  return counts
}

describe('prepared crystal atlas', () => {
  it('[U12011] ships 16 ore, 16 red and 16 yellow sprites with yellow densities 1-5', () => {
    const manifest = preparedCrystalManifest()
    expect(manifest.sprites).toHaveLength(48)
    expect(countByFamily(manifest)).toEqual({ ore: 16, red: 16, yellow: 16 })

    const yellowDensities = new Set()
    for (const sprite of manifest.sprites.filter(entry => entry.tags.includes('yellow'))) {
      expect(sprite.tileKeys).toHaveLength(1)
      expect(sprite.logicalWidth).toBe(62)
      expect(sprite.logicalHeight).toBe(62)
      for (let level = 1; level <= 5; level++) {
        if (sprite.tags.includes(`density_${level}`)) yellowDensities.add(level)
      }
      expect(sprite.sources.some(source => source.tierName === 'final')).toBe(true)
    }
    expect([...yellowDensities].sort()).toEqual([1, 2, 3, 4, 5])
  })

  it('[U12012] keeps the decoded prepared atlases under the iPhone 600,000-byte budget', () => {
    const manifest = preparedCrystalManifest()
    // Owner-approved target with margin below the hard E2E E00316 limit.
    const OWNER_TARGET = 580000
    for (const page of manifest.pages) {
      const decoded = page.width * page.height * 4
      expect(page.decodedBytes).toBe(decoded)
      expect(decoded).toBeLessThan(IPHONE_DECODED_BUDGET)
      expect(decoded).toBeLessThanOrEqual(OWNER_TARGET)
    }
    // The 48 cells keep their full-resolution logical size; only the backing
    // resolution shrinks so the drawn size on the map stays unchanged.
    for (const sprite of manifest.sprites) {
      const finalSource = sprite.sources.find(source => source.tierName === 'final')
      expect(finalSource.width).toBeLessThan(sprite.logicalWidth)
      expect(finalSource.width * finalSource.height).toBeGreaterThan(0)
    }
  })

  it('[U12013] selects yellow sulfur cells and unchanged ore cells from the real prepared atlas', () => {
    const manifest = preparedCrystalManifest()
    const manager = new TextureManager()
    // Mirror TextureManager.loadGameplaySheet: the compact manifest replaces
    // the editor sidecar, then buildPreparedMapSpriteMetadata maps every tile
    // key onto its cell inside the loaded page.
    const tiles = {}
    for (const sprite of manifest.sprites) {
      const key = sprite.tileKeys[0]
      const [col, row] = key.split(',').map(Number)
      tiles[key] = { col, row, tags: sprite.tags }
    }
    const finalPage = manifest.pages.find(page => page.tierName === 'final')
    const metadata = manager.buildPreparedMapSpriteMetadata(
      { tileSize: 64, tiles },
      { manifest, page: finalPage, image: { width: finalPage.width, height: finalPage.height } }
    )
    manager.defaultCrystalTagBuckets = manager.buildIntegratedTagBuckets([{
      sheetPath: CRYSTAL_SHEET_PATH,
      metadata,
      image: { width: finalPage.width, height: finalPage.height },
      blendMode: 'alpha',
      blackKey: null
    }])

    for (let level = 1; level <= 5; level++) {
      for (const [tileX, tileY] of [[0, 0], [7, 13], [31, 2], [64, 64]]) {
        const selected = manager.selectCrystalTileByTags(['yellow', `density_${level}`], tileX, tileY)
        expect(selected).toBeTruthy()
        expect(selected.tags).toContain('yellow')
        expect(selected.tags).toContain(`density_${level}`)
        expect(selected.rect.x).toBeGreaterThanOrEqual(0)
        expect(selected.rect.y).toBeGreaterThanOrEqual(0)
        expect(selected.rect.x + selected.rect.width).toBeLessThanOrEqual(finalPage.width)
        expect(selected.rect.y + selected.rect.height).toBeLessThanOrEqual(finalPage.height)
      }
    }

    // Ore and seed selection against the same real atlas is unchanged.
    for (let level = 1; level <= 5; level++) {
      const ore = manager.selectCrystalTileByTags(['ore', `density_${level}`], 9, 4)
      expect(ore?.tags).toContain('ore')
      expect(ore?.tags).not.toContain('yellow')
      const seed = manager.selectCrystalTileByTags(['red', `density_${level}`], 9, 4)
      expect(seed?.tags).toContain('red')
      expect(seed?.tags).not.toContain('yellow')
    }
  })
})

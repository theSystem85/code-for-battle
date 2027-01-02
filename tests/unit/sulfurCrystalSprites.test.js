import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TILE_COLORS, TILE_SIZE } from '../../src/config.js'
import { MapRenderer } from '../../src/rendering/mapRenderer.js'
import { TextureManager } from '../../src/rendering/textureManager.js'

// FEAT sulfur map rendering: sulfur tiles must use the yellow-tagged cells of
// the existing crystal sprite sheet, exactly like ore and seed crystals, with
// the flat-colour fill only as a fallback while the sheet is unavailable.
const CRYSTAL_SHEET_PATH = 'images/map/sprite_sheets/crystals_q90_1024x1024.webp'

function sourceCrystalMetadata() {
  return JSON.parse(readFileSync('public/images/map/sprite_sheets/crystals_q90_1024x1024.json', 'utf8'))
}

function managerWithSourceCrystalBuckets() {
  const manager = new TextureManager()
  manager.defaultCrystalTagBuckets = manager.buildIntegratedTagBuckets([{
    sheetPath: CRYSTAL_SHEET_PATH,
    metadata: sourceCrystalMetadata(),
    image: { id: 'source-crystals' },
    blendMode: 'alpha',
    blackKey: null
  }])
  return manager
}

function makeSpyContext() {
  return {
    fillStyle: '',
    fillRect: vi_fn(),
    drawImage: vi_fn()
  }
}

function vi_fn() {
  const calls = []
  const fn = (...args) => { calls.push(args) }
  fn.calls = calls
  return fn
}

describe('sulfur crystal sprite rendering', () => {
  it('[U12008] selects yellow-tagged crystal cells for sulfur, varied per tile and density', () => {
    const manager = managerWithSourceCrystalBuckets()
    const yellow = manager.defaultCrystalTagBuckets.yellow || []
    expect(yellow).toHaveLength(16)
    for (let level = 1; level <= 5; level++) {
      expect(yellow.some(tile => tile.tags.includes(`density_${level}`))).toBe(true)
    }

    for (let level = 1; level <= 5; level++) {
      const seen = new Set()
      for (let i = 0; i < 64; i++) {
        const tileX = (i * 7) % 32
        const tileY = (i * 13) % 32
        const selected = manager.selectCrystalTileByTags(['yellow', `density_${level}`], tileX, tileY)
        expect(selected).toBeTruthy()
        expect(selected.tags).toContain('yellow')
        expect(selected.tags).toContain(`density_${level}`)
        // Deterministic per tile coordinate, like ore.
        const again = manager.selectCrystalTileByTags(['yellow', `density_${level}`], tileX, tileY)
        expect(again).toBe(selected)
        seen.add(selected.rect.x)
      }
      // Multiple cells per density are exercised across the map.
      expect(seen.size).toBeGreaterThan(1)
    }

    // Ore selection keeps picking ore cells, never yellow ones.
    for (let level = 1; level <= 5; level++) {
      const selected = manager.selectCrystalTileByTags(['ore', `density_${level}`], 5, 9)
      expect(selected.tags).toContain('ore')
      expect(selected.tags).not.toContain('yellow')
    }
  })

  it('[U12009] draws sulfur tiles from yellow crystal cells and skips them after harvest', () => {
    const manager = managerWithSourceCrystalBuckets()
    const renderer = new MapRenderer(manager)

    const sprite = renderer.getResourceSprite('sulfur', 3, 5, 3)
    expect(sprite?.image).toBeTruthy()
    expect(sprite.rect).toBeTruthy()
    expect(sprite.tags).toContain('yellow')
    expect(sprite.tags).toContain('density_3')
    expect(renderer.getResourceSprite('sulfur', 3, 5, 3)).toBe(sprite)

    const ctx = makeSpyContext()
    renderer.drawSulfurOverlay(ctx, 3, 5, 100, 200, true, 3)
    expect(ctx.drawImage.calls).toHaveLength(1)
    const [image, sx, sy, sw, sh, dx, dy, dw, dh] = ctx.drawImage.calls[0]
    expect(image).toBe(sprite.image)
    expect([sx, sy, sw, sh]).toEqual([sprite.rect.x, sprite.rect.y, sprite.rect.width, sprite.rect.height])
    expect([dx, dy, dw, dh]).toEqual([100, 200, TILE_SIZE + 1, TILE_SIZE + 1])
    expect(ctx.fillRect.calls).toHaveLength(0)

    // A harvested sulfur tile renders nothing, the same way depleted ore does.
    const grid = [[{ type: 'land', biome: 'grass', sulfur: false, sulfurDensity: 0 }]]
    const harvestCtx = makeSpyContext()
    renderer.drawResourceOverlays(harvestCtx, grid, 0, 0, 1, 1, 0, 0, true)
    expect(harvestCtx.drawImage.calls).toHaveLength(0)
    expect(harvestCtx.fillRect.calls).toHaveLength(0)
  })

  it('[U12010] falls back to the flat sulfur fill while the crystal sheet is unavailable', () => {
    const manager = new TextureManager()
    const renderer = new MapRenderer(manager)
    expect(renderer.getResourceSprite('sulfur', 1, 1, 2)).toBeFalsy()

    const ctx = makeSpyContext()
    renderer.drawSulfurOverlay(ctx, 1, 1, 40, 60, true, 2)
    expect(ctx.drawImage.calls).toHaveLength(0)
    expect(ctx.fillRect.calls).toHaveLength(2)
    expect(ctx.fillRect.calls[0]).toEqual([40, 60, TILE_SIZE + 1, TILE_SIZE + 1])
    // The base fill uses the sulfur tile colour; the inset keeps its highlight.
    const styles = []
    const styledCtx = {
      get fillStyle() { return this._fillStyle },
      set fillStyle(value) { styles.push(value); this._fillStyle = value },
      fillRect: vi_fn(),
      drawImage: vi_fn()
    }
    renderer.drawSulfurOverlay(styledCtx, 1, 1, 40, 60, true, 2)
    expect(styles[0]).toBe(TILE_COLORS.sulfur)
    expect(styles[1]).toBe('#C9A227')
  })
})

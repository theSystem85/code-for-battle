import { describe, it, expect, beforeEach, vi } from 'vitest'
import '../setup.js'
import { gameState } from '../../src/gameState.js'
import { generateMap } from '../../src/gameSetup.js'
import {
  generateSulfurFields,
  defaultSulfurSeedCount,
  sanitizeSulfurSeedCount,
  sanitizeSulfurDepositQuantity,
  sulfurSessionSeedSuffix
} from '../../src/game/ammoProduction/sulfur.js'

vi.mock('../../src/rendering.js', () => ({
  preloadTileTextures: vi.fn((callback) => callback && callback())
}))

vi.mock('../../src/buildingImageMap.js', () => ({
  preloadBuildingImages: vi.fn((callback) => callback && callback())
}))

vi.mock('../../src/rendering/turretImageRenderer.js', () => ({
  preloadTurretImages: vi.fn((callback) => callback && callback())
}))

function makeGrid(size) {
  return Array.from({ length: size }, () => Array.from({ length: size }, () => ({
    type: 'land', ore: false, oreDensity: 0, seedCrystal: false, seedCrystalDensity: 0, sulfur: false, sulfurDensity: 0
  })))
}

function seeded(seed) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function sulfurStats(grid) {
  const tiles = grid.flat().filter(tile => tile.sulfur)
  return { tiles: tiles.length, units: tiles.reduce((sum, tile) => sum + (tile.sulfurDensity || 0), 0) }
}

function generate(settings = {}) {
  gameState.mapGrid = []
  gameState.playerCount = 2
  gameState.mapSulfurSeedCount = settings.seeds ?? null
  gameState.mapSulfurDepositQuantity = settings.quantity ?? null
  generateMap('4242', gameState.mapGrid, 64, 64)
  return gameState.mapGrid.map(row => row.map(tile => [tile.type, Boolean(tile.ore), tile.oreDensity || 0, Boolean(tile.sulfur), tile.sulfurDensity || 0]))
}

describe('sulfur map settings', () => {
  beforeEach(() => {
    gameState.mapSulfurSeedCount = null
    gameState.mapSulfurDepositQuantity = null
  })

  it('[U12001] sanitizes sulfur seed and quantity inputs, keeping empty values automatic', () => {
    expect(sanitizeSulfurSeedCount('')).toBeNull()
    expect(sanitizeSulfurSeedCount(null)).toBeNull()
    expect(sanitizeSulfurSeedCount('abc')).toBeNull()
    expect(sanitizeSulfurSeedCount('0')).toBe(0)
    expect(sanitizeSulfurSeedCount(-3)).toBe(0)
    expect(sanitizeSulfurSeedCount('7')).toBe(7)
    expect(sanitizeSulfurSeedCount(999)).toBe(48)
    expect(sanitizeSulfurDepositQuantity('')).toBeNull()
    expect(sanitizeSulfurDepositQuantity('0')).toBe(0)
    expect(sanitizeSulfurDepositQuantity('1250')).toBe(1200)
    expect(sanitizeSulfurDepositQuantity(5000000)).toBe(1000000)
    expect(defaultSulfurSeedCount(64, 64)).toBe(4)
  })

  it('[U12002] keeps the automatic default sulfur generation unchanged', () => {
    const legacy = makeGrid(64)
    const rand = seeded(9)
    let placed = 0
    const clusters = defaultSulfurSeedCount(64, 64)
    for (let cluster = 0; cluster < clusters; cluster++) {
      const cx = 4 + Math.floor(rand() * 56)
      const cy = 4 + Math.floor(rand() * 56)
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const tile = legacy[cy + dy]?.[cx + dx]
          if (!tile || tile.sulfur) continue
          if (Math.hypot(dx, dy) > 2.2) continue
          tile.sulfur = true
          tile.sulfurDensity = 1 + Math.floor(rand() * 3)
          placed++
        }
      }
    }
    const current = makeGrid(64)
    expect(generateSulfurFields(current, seeded(9))).toBe(placed)
    expect(generateSulfurFields(makeGrid(64), seeded(9), { seedCount: null, depositQuantity: null })).toBe(placed)
    const explicit = makeGrid(64)
    generateSulfurFields(explicit, seeded(9), { seedCount: null, depositQuantity: null })
    expect(explicit).toEqual(current)
    expect(current).toEqual(legacy)
  })

  it('[U12003] places no sulfur when seeds or deposit quantity are zero', () => {
    const noSeeds = makeGrid(64)
    expect(generateSulfurFields(noSeeds, seeded(3), { seedCount: 0 })).toBe(0)
    expect(sulfurStats(noSeeds).tiles).toBe(0)
    const noQuantity = makeGrid(64)
    expect(generateSulfurFields(noQuantity, seeded(3), { depositQuantity: 0 })).toBe(0)
    expect(sulfurStats(noQuantity).tiles).toBe(0)
  })

  it('[U12004] scales sulfur with the crystal seed count and deposit quantity', () => {
    const few = makeGrid(64)
    generateSulfurFields(few, seeded(5), { seedCount: 2 })
    const many = makeGrid(64)
    generateSulfurFields(many, seeded(5), { seedCount: 12 })
    expect(sulfurStats(many).tiles).toBeGreaterThan(sulfurStats(few).tiles)

    const small = makeGrid(64)
    generateSulfurFields(small, seeded(5), { seedCount: 6, depositQuantity: 2000 })
    const large = makeGrid(64)
    generateSulfurFields(large, seeded(5), { seedCount: 6, depositQuantity: 8000 })
    expect(sulfurStats(small).units * 40).toBe(2000)
    expect(sulfurStats(large).units * 40).toBe(8000)
    expect(large.flat().every(tile => !tile.sulfur || (tile.sulfurDensity >= 1 && tile.sulfurDensity <= 5))).toBe(true)
  })

  it('[U12005] applies sulfur settings during full map generation deterministically', () => {
    const automatic = generate()
    expect(automatic.flat().filter(tile => tile[3]).length).toBeGreaterThan(0)
    const none = generate({ seeds: 0 })
    expect(none.flat().filter(tile => tile[3]).length).toBe(0)
    const noneByQuantity = generate({ quantity: 0 })
    expect(noneByQuantity.flat().filter(tile => tile[3]).length).toBe(0)
    const first = generate({ seeds: 10, quantity: 6000 })
    const second = generate({ seeds: 10, quantity: 6000 })
    expect(second).toEqual(first)
    const units = first.flat().filter(tile => tile[3]).reduce((sum, tile) => sum + tile[4], 0)
    expect(units * 40).toBe(6000)
    // Terrain and ore stay identical when only sulfur is removed.
    expect(none.map(row => row.map(tile => tile.slice(0, 3)))).toEqual(automatic.map(row => row.map(tile => tile.slice(0, 3))))
  })
})

describe('sulfur session seed suffix', () => {
  it('[U12006] leaves the session seed unchanged while sulfur settings are automatic', () => {
    expect(sulfurSessionSeedSuffix({ mapSulfurSeedCount: null, mapSulfurDepositQuantity: null })).toBe('')
    expect(sulfurSessionSeedSuffix({})).toBe('')
  })

  it('[U12007] separates session seeds for different sulfur settings', () => {
    const a = sulfurSessionSeedSuffix({ mapSulfurSeedCount: 10, mapSulfurDepositQuantity: 8000 })
    const b = sulfurSessionSeedSuffix({ mapSulfurSeedCount: 4, mapSulfurDepositQuantity: 8000 })
    const c = sulfurSessionSeedSuffix({ mapSulfurSeedCount: 10, mapSulfurDepositQuantity: 0 })
    expect(a).toBe(':sulfur:10:8000')
    expect(new Set([a, b, c]).size).toBe(3)
  })
})

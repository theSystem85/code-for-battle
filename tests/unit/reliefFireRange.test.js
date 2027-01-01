import { describe, it, expect } from 'vitest'
import { TILE_SIZE } from '../../src/config.js'
import {
  combatHeightAt,
  getEffectiveFireRange,
  isDefensiveGroundRangeBuilding
} from '../../src/game/unitCombat/fireRange.js'
import { createBuilding } from '../../src/buildings.js'
import { generateMap } from '../../src/gameSetup.js'
import { gameState } from '../../src/gameState.js'
import { resetGameState } from '../testUtils.js'

function landGrid(size) {
  return Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({ type: 'land' })))
}

function tankAt(tileX, tileY) {
  return { type: 'tank', x: tileX * TILE_SIZE, y: tileY * TILE_SIZE, tileX, tileY, level: 0 }
}

describe('relief and plateau fire range', () => {
  it('[U11284] combines cliffLevel and landLevel with half-tier ramps', () => {
    const grid = landGrid(12)
    grid[5][5].cliffLevel = 2
    grid[5][5].landLevel = 3
    grid[4][5].cliffLevel = 0.5
    grid[6][6].landLevel = -2
    const high = tankAt(5, 5)
    const ramp = tankAt(5, 4)
    const low = tankAt(6, 6)
    expect(combatHeightAt(high, grid)).toBe(5)
    expect(combatHeightAt(ramp, grid)).toBe(0.5)
    expect(combatHeightAt(low, grid)).toBe(-2)
    const base = getEffectiveFireRange(low)
    expect(getEffectiveFireRange(high, low, grid)).toBe(base + 7 * TILE_SIZE)
    expect(getEffectiveFireRange(low, high, grid)).toBe(Math.max(0, base - 7 * TILE_SIZE))
    expect(getEffectiveFireRange(high, high, grid)).toBe(base)
    expect(getEffectiveFireRange(ramp, low, grid)).toBe(base + 2.5 * TILE_SIZE)
  })

  it('[U11285] keeps air and naval units on nominal range', () => {
    const grid = landGrid(8)
    grid[4][4].landLevel = 4
    const apache = { type: 'apache', x: 0, y: 0, isAirUnit: true }
    const destroyer = { type: 'destroyer', x: 0, y: 0, isNaval: true }
    const tank = tankAt(4, 4)
    const baseApache = getEffectiveFireRange(apache)
    const baseDestroyer = getEffectiveFireRange(destroyer)
    expect(getEffectiveFireRange(apache, tank, grid)).toBe(baseApache)
    expect(getEffectiveFireRange(destroyer, tank, grid)).toBe(baseDestroyer)
    expect(getEffectiveFireRange(tank, { ...tankAt(0, 0), isAirUnit: true }, grid)).toBe(getEffectiveFireRange(tankAt(0, 0)))
  })

  it('[U11286] applies relief elevation to defensive turrets up and downhill', () => {
    const grid = landGrid(16)
    grid[7][7].landLevel = 2
    grid[12][8].landLevel = 0
    grid[9][9].landLevel = -3
    const hillTurret = createBuilding('turretGunV1', 7, 7)
    const valleyTurret = createBuilding('turretGunV1', 9, 9)
    const target = tankAt(12, 8)
    expect(isDefensiveGroundRangeBuilding(hillTurret)).toBe(true)
    const hillBase = hillTurret.fireRange * TILE_SIZE
    expect(getEffectiveFireRange(hillTurret, target, grid, hillBase)).toBe(hillBase + 2 * TILE_SIZE)
    const valleyBase = valleyTurret.fireRange * TILE_SIZE
    expect(getEffectiveFireRange(valleyTurret, target, grid, valleyBase))
      .toBe(Math.max(0, valleyBase - 3 * TILE_SIZE))
  })

  it('[U11287] generateMap respects mapLandMaxLevel and mapLandDeepLevel without lone spikes', () => {
    resetGameState()
    const size = 96
    const mapGrid = landGrid(size)
    Object.assign(gameState, {
      mapLandFlattening: 0,
      mapLandMaxLevel: 5,
      mapLandDeepLevel: 5,
      mapWaterPercent: 5,
      mapRockPercent: 5,
      mapRiver: false,
      playerCount: 2,
      mapOreFieldCount: 4,
      mapOreTotalValue: 32000
    })
    generateMap(4242, mapGrid, size, size)
    const levels = mapGrid.flat().map(t => t.landLevel).filter(v => typeof v === 'number' && v !== 0)
    expect(levels.length).toBeGreaterThan(10)
    expect(Math.max(...levels)).toBe(5)
    expect(Math.min(...levels)).toBe(-5)
    let loneSpikes = 0
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const z = mapGrid[y][x].landLevel
        if (!z) continue
        const cardinals = [
          mapGrid[y - 1][x].landLevel,
          mapGrid[y + 1][x].landLevel,
          mapGrid[y][x - 1].landLevel,
          mapGrid[y][x + 1].landLevel
        ].filter(v => typeof v === 'number')
        if (cardinals.length === 4 && cardinals.every(v => v !== z)) loneSpikes++
      }
    }
    expect(loneSpikes).toBe(0)
  })
})

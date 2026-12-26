import { describe, it, expect, vi } from 'vitest'
import { TILE_SIZE } from '../../src/config.js'
import { buildDecorationPools, buildDecorationLayout } from '../../src/rendering/decorationLayout.js'
import { registerDecorationLayout } from '../../src/game/decorationLayoutRegistry.js'
import { decorationGroupProvidesCover, findCoverTargetAtTile } from '../../src/game/coverObjects.js'
import {
  canUnitTakeCover,
  isUnitInCoverContact,
  pickCoverApproachTile,
  orderTakeCover,
  updateUnitCoverAssociations,
  applyCoverHitInterception,
  effectiveCoverArmorDivisor
} from '../../src/game/unitCover.js'
import { registerUnitWreck } from '../../src/game/unitWreckManager.js'
import { migrateLiveState } from '../../src/gameStateMigrations.js'
import * as gameRandomModule from '../../src/utils/gameRandom.js'

const grid = (size = 32) => Array.from({ length: size }, () =>
  Array.from({ length: size }, () => ({ type: 'land', biome: 'grass' })))

function group(id, tags = [], width = 1, height = width) {
  const tilesByOffset = {}
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    tilesByOffset[`${x},${y}`] = { sheetPath: 'u.webp', image: {}, rect: { x: x * 64, y: y * 64, width: 64, height: 64 },
      tags: ['universal', 'decorative', ...tags] }
  }
  return { groupLabel: id, width, height, tilesByOffset, tagSet: new Set(['universal', 'decorative', ...tags]) }
}

describe('ground unit cover', () => {
  it('[U11400] classifies decorative cover from real tags', () => {
    expect(decorationGroupProvidesCover(group('wreck', ['roadside', 'passable']))).toBe(true)
    expect(decorationGroupProvidesCover(group('bunker', ['ruins', 'impassable']))).toBe(true)
    expect(decorationGroupProvidesCover(group('bush', ['trees', 'passable']))).toBe(false)
  })

  it('[U11401] finds wreck and impassable ruin cover targets on the map', () => {
    const mapGrid = grid()
    const pools = buildDecorationPools([group('ruined-wall', ['ruins', 'impassable'], 2, 1)])
    const layout = buildDecorationLayout(mapGrid, pools, { salt: 99, citySeeds: 0, ruinSeeds: 8, ruinClusterSize: 20 })
    for (let y = 12; y < 14; y++) for (let x = 12; x < 14; x++) mapGrid[y][x].type = 'land'
    registerDecorationLayout(mapGrid, layout)
    const anchor = layout.cells.find(cell => cell?.group?.groupLabel === 'ruined-wall' && cell.offsetX === 0 && cell.offsetY === 0)
    const gameState = { mapGrid, unitWrecks: [] }
    if (anchor) {
      const decor = findCoverTargetAtTile(gameState, anchor.anchorX, anchor.anchorY, mapGrid)
      expect(decor?.kind).toBe('decoration')
    }
    const wreck = registerUnitWreck({ id: 'dead-1', type: 'tank', owner: 'player1', x: 10 * TILE_SIZE, y: 10 * TILE_SIZE, health: 40, maxHealth: 100 }, gameState)
    const wreckTarget = findCoverTargetAtTile(gameState, Math.floor((wreck.x + TILE_SIZE / 2) / TILE_SIZE), Math.floor((wreck.y + TILE_SIZE / 2) / TILE_SIZE), mapGrid)
    expect(wreckTarget?.kind).toBe('wreck')
  })

  it('[U11402] keeps cover contact adjacent without overlapping impassable footprint', () => {
    const descriptor = { kind: 'wreck', id: 'w1', anchorX: 10, anchorY: 10 }
    const unit = { x: 9 * TILE_SIZE, y: 10 * TILE_SIZE }
    expect(isUnitInCoverContact(unit, descriptor, grid())).toBe(true)
    unit.x = 10 * TILE_SIZE
    expect(isUnitInCoverContact(unit, descriptor, grid())).toBe(false)
  })

  it('[U11403] orders units to reachable approach tiles and clears cover on movement away', () => {
    const mapGrid = grid()
    const occupancyMap = mapGrid.map(row => row.map(() => ({ movable: 0, fixed: 0 })))
    const unit = { id: 'u1', type: 'tank', owner: 'player1', x: 8 * TILE_SIZE, y: 10 * TILE_SIZE, health: 50, maxHealth: 100 }
    const descriptor = { kind: 'wreck', id: 'w1', anchorX: 10, anchorY: 10 }
    const commands = { handleMovementCommand: vi.fn() }
    const gameState = { mapGrid, unitWrecks: [{ id: 'w1', x: 10 * TILE_SIZE, y: 10 * TILE_SIZE, health: 10, maxHealth: 100 }] }
    const ordered = orderTakeCover([unit], descriptor, { mapGrid, occupancyMap, commands, units: [unit], gameState }, 'player1', false)
    expect(ordered).toEqual(['u1'])
    expect(commands.handleMovementCommand).toHaveBeenCalled()
    unit.coverAssociation = { kind: 'wreck', id: 'w1', anchorX: 10, anchorY: 10 }
    unit.x = 20 * TILE_SIZE
    updateUnitCoverAssociations([unit], { unitWrecks: [{ id: 'w1', x: 10 * TILE_SIZE, y: 10 * TILE_SIZE, health: 10, maxHealth: 100 }] }, mapGrid)
    expect(unit.coverAssociation).toBeUndefined()
  })

  it('[U11404] recovery tank stays primary on wrecks while still eligible for menu cover elsewhere', () => {
    expect(canUnitTakeCover({ type: 'recoveryTank', health: 10 })).toBe(true)
    const approach = pickCoverApproachTile({ x: 8 * TILE_SIZE, y: 8 * TILE_SIZE, owner: 'player1' },
      { kind: 'decoration', id: 'd1', anchorX: 10, anchorY: 10, footprintWidth: 2, footprintHeight: 1 }, grid(), null)
    expect(approach).toBeTruthy()
  })

  it('[U11405] applies probabilistic hit interception and wreck armor bonus', () => {
    vi.spyOn(gameRandomModule, 'gameRandom').mockReturnValue(0)
    const unit = { type: 'tank', health: 100, maxHealth: 100, armor: 2,
      coverAssociation: { kind: 'wreck', id: 'w1', anchorX: 5, anchorY: 5 }, x: 4 * TILE_SIZE, y: 5 * TILE_SIZE }
    const wreck = { id: 'w1', x: 5 * TILE_SIZE, y: 5 * TILE_SIZE, health: 30, maxHealth: 100 }
    const gameState = { unitWrecks: [wreck] }
    const remaining = applyCoverHitInterception(unit, 20, { x: 0, y: 0 }, gameState, grid())
    expect(remaining).toBe(0)
    expect(wreck.health).toBeLessThan(30)
    expect(effectiveCoverArmorDivisor(unit)).toBeCloseTo(1.2)
    vi.mocked(gameRandomModule.gameRandom).mockRestore()
  })

  it('[U11406] migrates schema 20 saves with null cover fields', () => {
    const save = { schemaVersion: 20, gameState: {}, units: [{ id: 't1', type: 'tank' }] }
    const migrated = migrateLiveState(save, 20, 21)
    expect(migrated.schemaVersion).toBe(21)
    expect(migrated.units[0].coverAssociation).toBeNull()
    expect(migrated.units[0].coverOrder).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { acceptsWallPedestal, eligibleWallPedestal, hasWallPedestal, isWallStructure, markWallPedestal, structureVariantMaxHealth } from '../../src/game/wallStructureVariant.js'

const wall = { type: 'concreteWall', owner: 'player1', width: 1, height: 1, health: 100, constructionFinished: true }
describe('wall pedestal structural variant', () => {
  it('[U99830] admits only an owned, completed, living, 1×1 wall', () => {
    for (const type of ['turretGunV1', 'turretGunV2', 'turretGunV3']) {
      expect(eligibleWallPedestal(type, wall, 'player')).toBe(true)
      expect(eligibleWallPedestal(type, wall, 'player2')).toBe(false)
    }
    for (const change of [{ constructionFinished: false }, { isBeingSold: true }, { health: 0 }, { width: 2 }]) {
      expect(eligibleWallPedestal('turretGunV1', { ...wall, ...change }, 'player1')).toBe(false)
    }
    expect(acceptsWallPedestal('powerPlant')).toBe(false)
    expect(eligibleWallPedestal('powerPlant', wall, 'player1')).toBe(false)
  })

  it('[U99831] keeps identity, sets the structure HP bonus exactly once, and records the connected presentation', () => {
    const building = { type: 'turretGunV2', health: 150, maxHealth: 300, owner: 'player1' }
    expect(markWallPedestal(building)).toBe(true)
    expect(building).toEqual({ type: 'turretGunV2', health: 180, maxHealth: 360, owner: 'player1', wallPedestal: true })
    expect(markWallPedestal(building)).toBe(false)
    expect(hasWallPedestal(building)).toBe(true)
    expect(isWallStructure(building)).toBe(true)
    expect(isWallStructure(wall)).toBe(true)
    expect(structureVariantMaxHealth(building, 300)).toBe(360)
    expect(structureVariantMaxHealth({ type: 'powerPlant', wallPedestal: true }, 500)).toBe(500)
  })
})

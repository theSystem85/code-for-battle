import { describe, expect, it } from 'vitest'
import { UNIT_PROPERTIES } from '../../src/config.js'
import { canEngageAirborneTarget, getQuadcopterDirectHitDamage } from '../../src/game/aircraftTargeting.js'

describe('quadcopter vulnerability and game counters', () => {
  it('[U07920] permits a light tank to engage only the small airborne types and makes direct rocket hits lethal', () => {
    const lightTank = { type: 'lightTank' }
    for (const type of ['scoutQuadcopter', 'supplyQuadcopter', 'strikeQuadcopter']) {
      const target = { id: type, type, health: UNIT_PROPERTIES[type].maxHealth, maxHealth: UNIT_PROPERTIES[type].maxHealth }
      expect(target.health).toBeLessThan(20)
      expect(canEngageAirborneTarget(lightTank, target)).toBe(true)
      expect(canEngageAirborneTarget({ type: 'tank_v1' }, target)).toBe(false)
      expect(getQuadcopterDirectHitDamage(target, { projectileType: 'rocket' }, 5)).toBe(target.health)
      expect(getQuadcopterDirectHitDamage(target, { projectileType: 'bullet' }, 5)).toBe(5)
      const round = { projectileType: 'bullet', quadCounterRound: true, target }
      const hit = getQuadcopterDirectHitDamage(target, round, 5)
      expect(target.health - hit).toBe(target.maxHealth / 2)
      expect((target.health - hit) - getQuadcopterDirectHitDamage(target, round, 5)).toBe(0)
    }
    for (const type of ['apache', 'f22Raptor', 'f35', 'c5Galaxy']) {
      expect(canEngageAirborneTarget(lightTank, { type })).toBe(false)
    }
    expect(getQuadcopterDirectHitDamage({ type: 'apache', health: 100 }, { projectileType: 'rocket' }, 5)).toBe(5)
  })
})

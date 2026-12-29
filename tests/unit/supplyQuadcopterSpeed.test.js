import { describe, expect, it } from 'vitest'
import { UNIT_PROPERTIES } from '../../src/config.js'
import { createUnit } from '../../src/units.js'

describe('Supply quadcopter movement', () => {
  it('[U98403] spawns the supply quadcopter at twice its former base movement speed', () => {
    const expectedSpeed = 1.92 * 2
    expect(UNIT_PROPERTIES.supplyQuadcopter.speed).toBeCloseTo(expectedSpeed)
    const supply = createUnit({ id: 'player1' }, 'supplyQuadcopter', 7, 4)
    expect(supply.speed).toBeCloseTo(expectedSpeed)
  })
})

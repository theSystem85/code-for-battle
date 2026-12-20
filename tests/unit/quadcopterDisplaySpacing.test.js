import { describe, expect, it } from 'vitest'
import {
  getQuadcopterDisplayCenter, getQuadcopterDisplayOffset, prepareQuadcopterDisplaySpacing, QUADCOPTER_DISPLAY_GAP
} from '../../src/rendering/quadcopterDisplaySpacing.js'
import { unitContainsPoint } from '../../src/input/unitHitTest.js'

const quad = (id, fields = {}) => ({ id, type: 'scoutQuadcopter', flightState: 'airborne', altitude: 35, health: 12, x: 100, y: 120, ...fields })
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

describe('quadcopter display spacing', () => {
  it('[U07985] packs coincident and crossing flight sprites deterministically without moving units', () => {
    const units = [quad('b'), quad('c', { x: 101, altitude: 22 }), quad('a'), quad('d', { y: 121 })]
    const before = units.map(unit => ({ ...unit }))
    prepareQuadcopterDisplaySpacing(units)
    const centers = units.map(getQuadcopterDisplayCenter)
    for (const [i, center] of centers.entries()) {
      for (const other of centers.slice(i + 1)) expect(distance(center, other)).toBeGreaterThanOrEqual(QUADCOPTER_DISPLAY_GAP)
    }
    prepareQuadcopterDisplaySpacing([...units].reverse())
    expect(units.map(getQuadcopterDisplayCenter)).toEqual(centers)
    expect(units).toEqual(before)
  })

  it('[U07988] keeps a crowded common rally spaced without changing its tile', () => {
    const units = Array.from({ length: 60 }, (_, i) => quad(String(i)))
    prepareQuadcopterDisplaySpacing(units)
    const centers = units.map(getQuadcopterDisplayCenter)
    expect(centers.every((center, i) => centers.slice(i + 1)
      .every(other => distance(center, other) >= QUADCOPTER_DISPLAY_GAP))).toBe(true)
    expect(units.every(unit => unit.x === 100 && unit.y === 120)).toBe(true)
  })

  it('[U07986] keeps each displayed drone individually hittable and drops offsets on landing', () => {
    const first = quad('a')
    const second = quad('b')
    prepareQuadcopterDisplaySpacing([first, second])
    const center = getQuadcopterDisplayCenter(second)
    expect(unitContainsPoint(second, center.x, center.y)).toBe(true)
    expect(unitContainsPoint(first, center.x, center.y)).toBe(false)
    second.flightState = 'grounded'
    second.altitude = 0
    expect(getQuadcopterDisplayOffset(second)).toEqual({ x: 0, y: 0 })
    expect(unitContainsPoint(second, 116, 136)).toBe(true)
  })

  it('[U07987] leaves other aircraft, invisible omissions, embarked or cleared drones unshifted', () => {
    const airborne = quad('b')
    const apache = quad('a', { type: 'apache' })
    const carried = quad('aa', { embarkedOnId: 'tank' })
    const grounded = quad('ab', { flightState: 'grounded' })
    prepareQuadcopterDisplaySpacing([airborne, apache], [grounded, carried])
    for (const item of [airborne, apache, carried, grounded]) expect(getQuadcopterDisplayOffset(item)).toEqual({ x: 0, y: 0 })
    const obscured = quad('c')
    prepareQuadcopterDisplaySpacing([airborne, obscured])
    expect(getQuadcopterDisplayOffset(obscured)).not.toEqual({ x: 0, y: 0 })
    prepareQuadcopterDisplaySpacing([airborne])
    expect(getQuadcopterDisplayOffset(obscured)).toEqual({ x: 0, y: 0 })
  })
})

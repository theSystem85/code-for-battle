import { describe, expect, it } from 'vitest'
import { getRescueHelicopterVisual } from '../../src/rendering/rescueHelicopterVisual.js'

describe('rescue helicopter visual pose', () => {
  it('[U08974] transitions visual lift and scale smoothly in both directions without changing game state', () => {
    const unit = { flightState: 'grounded', altitude: 0, health: 100 }
    expect(getRescueHelicopterVisual(unit, 1000).scale).toBe(0.8)
    unit.flightState = 'airborne'; unit.altitude = 32
    expect(getRescueHelicopterVisual(unit, 1001).scale).toBe(0.8)
    expect(getRescueHelicopterVisual(unit, 1131).scale).toBeCloseTo(0.9)
    expect(getRescueHelicopterVisual(unit, 1261).scale).toBe(1)
    unit.flightState = 'grounded'; unit.altitude = 0
    expect(getRescueHelicopterVisual(unit, 1262).scale).toBe(1)
    expect(getRescueHelicopterVisual(unit, 1392).altitudeLift).toBeCloseTo(6.4)
    expect(getRescueHelicopterVisual(unit, 1522).scale).toBe(0.8)
    expect(unit).toEqual({ flightState: 'grounded', altitude: 0, health: 100 })
  })
  it('[U08975] visual removal descends and slows rotor without modifying the logical unit', () => {
    const unit = { flightState: 'airborne', altitude: 32, health: 0, destructionQueuedAt: 1000 }
    expect(getRescueHelicopterVisual(unit, 1000).scale).toBe(1)
    const mid = getRescueHelicopterVisual(unit, 2000)
    expect(mid.altitudeLift).toBeCloseTo(3.2)
    expect(mid.scale).toBeCloseTo(0.85)
    expect(getRescueHelicopterVisual(unit, 3000).altitudeLift).toBe(0)
    expect(unit.altitude).toBe(32)
  })
})

describe('rescue helicopter visual heading', () => {
  it('[U09225] rotates on the shortest arc across the angle wrap, without changing unit direction', () => {
    const unit = { flightState: 'airborne', altitude: 32, health: 100, direction: 170 * Math.PI / 180 }
    const pose = getRescueHelicopterVisual(unit, 1000)
    unit.direction = -170 * Math.PI / 180
    expect(getRescueHelicopterVisual(unit, 1025)).toBe(pose)
    expect(pose.heading).toBeCloseTo(179 * Math.PI / 180)
    expect(getRescueHelicopterVisual(unit, 1025).heading).toBeCloseTo(179 * Math.PI / 180)
    expect(getRescueHelicopterVisual(unit, 1100).heading).toBe(unit.direction)
    expect(unit.direction).toBe(-170 * Math.PI / 180)
  })

  it('[U09226] uses elapsed simulation time, freezes on pause, and resets after rewind', () => {
    const make = () => ({ flightState: 'grounded', health: 100, direction: 0 })
    const fast = make(), slow = make()
    getRescueHelicopterVisual(fast, 0)
    getRescueHelicopterVisual(slow, 0)
    fast.direction = slow.direction = Math.PI / 2
    for (let t = 10; t <= 100; t += 10) getRescueHelicopterVisual(fast, t)
    const target = getRescueHelicopterVisual(slow, 100).heading
    expect(target).toBeCloseTo(Math.PI / 5)
    expect(getRescueHelicopterVisual(fast, 100).heading).toBeCloseTo(target)
    expect(getRescueHelicopterVisual(slow, 100).heading).toBeCloseTo(target)
    expect(getRescueHelicopterVisual(slow, 300).heading).toBe(slow.direction)
    slow.direction = -Math.PI / 2
    expect(getRescueHelicopterVisual(slow, 10).heading).toBe(slow.direction)
  })
})

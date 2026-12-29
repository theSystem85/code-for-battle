import { describe, expect, it } from 'vitest'
import { gridProductionRate, ownerProductionRate, syncProductionClock } from '../../src/production/timing.js'
describe('economy production clocks', () => {
  it('[U09994] scales deficits per owner with a recovery floor', () => {
    expect([100, 50, 25, 0].map(s => gridProductionRate(s, 100))).toEqual([1,0.5,0.25,0.1])
    expect(ownerProductionRate({ productionRateByOwner:{ a: 0.2, b: 0.7 } }, 'b')).toBe(0.7)
  })
  it('[U09995] retains accepted progress across slowdown and recovery', () => {
    const clock = { startTime: 0, duration: 1000, progress: 0.25, powerRate: 1 }
    syncProductionClock(clock, 250, 0.25)
    expect((250 - clock.startTime) / clock.duration).toBe(0.25)
    expect(clock.duration).toBe(4000)
    syncProductionClock(clock, 1250, 1)
    expect((1250 - clock.startTime) / clock.duration).toBe(0.5)
  })
})

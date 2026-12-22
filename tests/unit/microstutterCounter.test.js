import { describe, expect, it } from 'vitest'
import { MicrostutterCounter } from '../../src/performance/microstutterCounter.js'

describe('MicrostutterCounter', () => {
  it('[U08951] counts strictly greater than 33.4 ms and expires each event at ten seconds', () => {
    const counter = new MicrostutterCounter()
    counter.record(0, true)
    counter.record(33.4, true)
    expect(counter.count(33.4)).toBe(0)
    counter.record(70, true)
    counter.record(110, true)
    expect(counter.count(110)).toBe(2)
    expect(counter.count(10069.999)).toBe(2)
    expect(counter.count(10070)).toBe(1)
    expect(counter.count(10110)).toBe(0)
  })

  it('[U08952] excludes inactive intervals and lifecycle gaps, while prior counts age normally', () => {
    const counter = new MicrostutterCounter()
    counter.record(0, false)
    counter.record(5000, true)
    counter.record(5040, true)
    expect(counter.count(5040)).toBe(1)
    counter.record(7000, false)
    counter.record(9000, true)
    expect(counter.count(9000)).toBe(1)
    counter.interrupt()
    counter.record(10000, true)
    counter.record(10041, true)
    expect(counter.count(10041)).toBe(2)
    expect(counter.count(15040)).toBe(1)
    counter.reset()
    expect(counter.count(15041)).toBe(0)
  })

  it('[U08953] remains bounded through persistent slow frames and a clock reset', () => {
    const counter = new MicrostutterCounter()
    for (let i = 0; i < 10000; i++) counter.record(i * 34, true)
    expect(counter.count(9999 * 34)).toBe(295)
    expect(counter.timestamps.length).toBeLessThan(305)
    counter.interrupt()
    counter.record(0, true)
    expect(counter.count(0)).toBe(0)
  })
})

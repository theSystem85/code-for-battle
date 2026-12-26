import { expect, it } from 'vitest'
import { CIVILIAN_VOLUME_PRICING, createCivilianVolumeCounts, quoteCivilianVolumePrice, recordCivilianVolumePurchase } from '../../src/game/civilianVolumePricing.js'

it('[U10050] quotes 2000 initially and applies multiplicative discount with a 500 floor', () => {
  expect(CIVILIAN_VOLUME_PRICING).toEqual({ initial: 2000, multiplier: 0.8, minimum: 500 })
  for (const category of ['solar', 'compute', 'broadband']) {
    let counts = createCivilianVolumeCounts()
    const prices = []
    for (let n = 0; n < 12; n++) {
      prices.push(quoteCivilianVolumePrice(category, counts))
      counts = recordCivilianVolumePurchase(category, counts)
    }
    expect(prices).toEqual([2000, 1600, 1280, 1024, 819, 655, 524, 500, 500, 500, 500, 500])
  }
})

it('[U10051] records separate solar and compute counts without affecting the other category', () => {
  const initial = createCivilianVolumeCounts()
  const solar = recordCivilianVolumePurchase('solar', initial)
  const secondSolar = recordCivilianVolumePurchase('solar', solar)
  const compute = recordCivilianVolumePurchase('compute', secondSolar)
  expect(initial).toEqual({ solar: 0, compute: 0, broadband: 0 })
  expect(secondSolar).toEqual({ solar: 2, compute: 0, broadband: 0 })
  expect(compute).toEqual({ solar: 2, compute: 1, broadband: 0 })
  expect(quoteCivilianVolumePrice('solar', compute)).toBe(1280)
  expect(quoteCivilianVolumePrice('compute', compute)).toBe(1600)
})

it('[U10052] quotes without recording and returns immutable count snapshots', () => {
  const counts = createCivilianVolumeCounts()
  const first = quoteCivilianVolumePrice('solar', counts)
  const repeated = quoteCivilianVolumePrice('solar', counts)
  expect(first).toBe(repeated)
  expect(counts).toEqual({ solar: 0, compute: 0, broadband: 0 })
  expect(Object.isFrozen(counts)).toBe(true)
  expect(Object.isFrozen(recordCivilianVolumePurchase('compute', counts))).toBe(true)
})

it('[U10053] rejects unsupported categories and invalid counts without applying discounts', () => {
  expect(() => quoteCivilianVolumePrice('other', createCivilianVolumeCounts())).toThrow(RangeError)
  for (const counts of [null, {}, { solar: -1, compute: 0 }, { solar: 0.5, compute: 0 }, { solar: 0, compute: NaN }, { solar: Infinity, compute: 0 }, { solar: Number.MAX_SAFE_INTEGER + 1, compute: 0 }]) {
    expect(() => quoteCivilianVolumePrice('solar', counts)).toThrow(TypeError)
    expect(() => recordCivilianVolumePurchase('solar', counts)).toThrow(TypeError)
  }
})

it('[U10054] floor remains valid for large counts and further count overflow is refused', () => {
  const counts = { solar: Number.MAX_SAFE_INTEGER, compute: 0, broadband: 0 }
  expect(quoteCivilianVolumePrice('solar', counts)).toBe(500)
  expect(quoteCivilianVolumePrice('compute', counts)).toBe(2000)
  expect(() => recordCivilianVolumePurchase('solar', counts)).toThrow(RangeError)
})

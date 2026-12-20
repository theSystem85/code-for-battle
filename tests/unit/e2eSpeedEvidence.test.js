import { describe, expect, it } from 'vitest'
import { classifySpeedEvidence, validSpeedEvidence } from '../../scripts/e2e-speed-evidence.mjs'

const contract = 'E00280'
const normal = { schema: 1, contract, mode: 'normal', speed: 1, maximum: 5, elapsedMs: 2000, completedTicks: 99,
  initial: { ammo: 8, x: 10 }, terminal: { x: 40, ammo: 7 } }
const maximum = { ...normal, mode: 'maximum', speed: 5, elapsedMs: 400 }

describe('manual E2E speed evidence', () => {
  it('[U07562] requires fresh matching case evidence with a changed terminal state', () => {
    expect(validSpeedEvidence(undefined, contract, 'normal')).toBe(false)
    expect(validSpeedEvidence({ ...normal, contract: 'E00320' }, contract, 'normal')).toBe(false)
    expect(validSpeedEvidence({ ...normal, terminal: { x: 10, ammo: 8 } }, contract, 'normal')).toBe(false)
    expect(validSpeedEvidence({ ...maximum, speed: 4 }, contract, 'maximum')).toBe(false)
    expect(classifySpeedEvidence(contract, [normal, maximum])).toBe('unverified-case-or-evidence-failed')
  })

  it('[U07563] rejects nondeterminism, checkpoints at different ticks, and terminal drift', () => {
    expect(classifySpeedEvidence(contract, [normal, { ...normal, terminal: { x: 39, ammo: 7 } }, maximum]))
      .toBe('unverified-nondeterministic-control')
    expect(classifySpeedEvidence(contract, [normal, normal, { ...maximum, completedTicks: 98 }])).toBe('not-equivalent')
    expect(classifySpeedEvidence(contract, [normal, normal, { ...maximum, terminal: { x: 40, ammo: 6 } }])).toBe('not-equivalent')
  })

  it('[U07564] offers review only for exact state equivalence and measured speed improvement', () => {
    const reordered = { ...normal, initial: { x: 10, ammo: 8 }, terminal: { ammo: 7, x: 40 } }
    expect(classifySpeedEvidence(contract, [normal, reordered, maximum])).toBe('equivalent-faster-review-required')
    expect(classifySpeedEvidence(contract, [normal, reordered, { ...maximum, elapsedMs: 2500 }])).toBe('equivalent-not-faster')
  })
})

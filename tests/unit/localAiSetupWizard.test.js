import { expect, it } from 'vitest'
import { wizardRoleOptions, wizardSuggestedModel } from '../../src/ui/localAiSetupWizard.js'

const models = [
  { key: 'qwen', model: 'qwen', available: true, capabilities: ['economy', 'commentary', 'aia'] },
  { key: 'jev', model: 'jev', available: true, capabilities: ['economy', 'aia'] },
  { key: 'pups', model: 'pups', available: false, capabilities: ['commentary', 'aia'] }
]

it('[U99880] lists only configured supported model capabilities for each role', () => {
  expect(wizardRoleOptions(models, 'economy').map(entry => entry.key)).toEqual(['qwen', 'jev'])
  expect(wizardRoleOptions(models, 'commentary').map(entry => entry.key)).toEqual(['qwen', 'pups'])
  expect(wizardRoleOptions(models, 'draft')).toEqual([])
})

it('[U99879] suggests reachable model preferences and does not suggest offline models', () => {
  expect(wizardSuggestedModel(models, 'economy')).toBe('jev')
  expect(wizardSuggestedModel(models, 'commentary')).toBe('qwen')
  expect(wizardSuggestedModel(models, 'draft')).toBe('')
  expect(wizardSuggestedModel([{ ...models[0], available: false }], 'aia')).toBe('')
})

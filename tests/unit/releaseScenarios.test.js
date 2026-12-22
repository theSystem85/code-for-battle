import { describe, expect, it, vi } from 'vitest'
vi.mock('virtual:dev-test-scenarios', () => ({
  scenarios: [{ id: 'E08952', title: 'Rescue fixture', todoIds: ['FEAT-rescue'], hash: 'fixture-hash' }],
  scenarioUrls: { E08952: '/__cfb_dev_scenarios/fixture.json.gz' }
}))
import { createReleaseDigest } from '../../src/ui/releaseDigest.js'
import { createReleaseArchive, createReleaseIndex } from '../../src/ui/releaseNotes.js'

describe('scenario buttons use only stable associated release references', () => {
  it('[U09232] shows real associated buttons in archive, index and noncompact digest but not unrelated entries or boot highlights', () => {
    const release = { version: '1.0.1', features: ['Rescue', 'Unrelated'], improvements: ['Settings'], bugfixes: [],
      todoIds: { features: { 0: ['FEAT-rescue'], 1: ['FEAT-other'] } } }
    for (const root of [createReleaseArchive([release]), createReleaseIndex([release]), createReleaseDigest(release).root]) {
      const buttons = root.querySelectorAll('[data-release-scenario]')
      expect(buttons).toHaveLength(1)
      expect(buttons[0].dataset.releaseScenario).toBe('E08952')
    }
    expect(createReleaseDigest(release, { compact: true }).root.querySelector('[data-release-scenario]')).toBeNull()
  })
})

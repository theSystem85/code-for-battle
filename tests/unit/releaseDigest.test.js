import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  releaseEntries, completeBoot, createReleaseDigest, getBootReleaseDigest, getHighlightIndex,
  getLoadingHighlights, getManualReleaseDigest, getReleaseDigest,
  DURATION_HISTORY_KEY, LAST_DURATION_KEY, LAST_VERSION_KEY, buildUnreleasedRelease, getReleaseDelta, mergeReleaseEntries
} from '../../src/ui/releaseDigest.js'
import { APP_VERSION } from '../../src/version.js'

beforeEach(() => localStorage.clear())
const entries = [
  { version: '0.9.0', features: ['Old'] },
  { version: '0.10.0', features: ['First', 'Second'], improvements: ['Faster'], bugfixes: ['Fixed'] },
  { version: '0.11.0', features: ['Third'], bugfixes: ['Another fix'] },
  { version: '0.12.0', features: ['Future'] }
]

describe('release digest', () => {
  it('[U03640] includes all skipped releases, excluding the previous and future versions', () => {
    const digest = getReleaseDigest('0.9.0', '0.11.0', entries)
    expect(digest.features).toEqual(['First', 'Second', 'Third'])
    expect(digest.improvements).toEqual(['Faster'])
    expect(digest.bugfixes).toEqual(['Fixed', 'Another fix'])
  })

  it('[U03641] prioritizes features and falls back to improvements and fixes', () => {
    const digest = getReleaseDigest('0.9.0', '0.11.0', entries)
    expect(getLoadingHighlights(digest)).toEqual(digest.features)
    expect(getLoadingHighlights({ ...digest, features: [] })).toEqual(['Faster', 'Fixed', 'Another fix'])
  })

  it('[U03642] distributes rows evenly over the previous measured loading duration', () => {
    expect([0, 999, 1000, 2000, 3000, 9000].map(ms => getHighlightIndex(ms, 3000, 3))).toEqual([0, 0, 1, 2, 2, 2])
    expect(getHighlightIndex(100, 3000, 0)).toBe(-1)
  })

  it('[U03643] uses the same component for full category lists and a single loading line', () => {
    const digest = getReleaseDigest('0.9.0', '0.11.0', entries)
    const full = createReleaseDigest(digest).root
    expect(full.querySelectorAll('li')).toHaveLength(6)
    expect(full.textContent).toContain('Update v0.9.0 → v0.11.0')
    const compact = createReleaseDigest(digest, { compact: true })
    compact.update(0)
    expect(compact.root.textContent).toContain('3 new features · 1 improvement · 2 bug fixes')
    expect(compact.root.textContent).not.toContain('Faster')
    compact.update(2)
    expect(compact.root.querySelector('.release-digest__highlight').textContent).toBe('Third')
    expect(compact.root.querySelectorAll('li')).toHaveLength(0)
  })

  it('[U09923] omits empty categories and zero counts from both release digest surfaces', () => {
    const empty = { fromVersion: '1.0.0', toVersion: '1.0.1', features: [], improvements: [], bugfixes: [] }
    const samples = [
      [{ ...empty, bugfixes: ['Fixed'] }, '1 bug fix', ['Bugfixes']],
      [{ ...empty, features: ['First'] }, '1 new feature', ['New features']],
      [{ ...empty, improvements: ['Faster', 'Smoother'] }, '2 improvements', ['Improvements']],
      [{ ...empty, features: ['First'], bugfixes: ['Fixed'] }, '1 new feature · 1 bug fix', ['New features', 'Bugfixes']],
      [empty, null, []]
    ]
    for (const [digest, summary, headings] of samples) {
      const full = createReleaseDigest(digest).root
      const compact = createReleaseDigest(digest, { compact: true }).root
      expect(full.querySelector('p')?.textContent ?? null).toBe(summary)
      expect([...full.querySelectorAll('h4')].map(node => node.textContent)).toEqual(headings)
      expect(full.querySelectorAll('ul')).toHaveLength(headings.length)
      expect(full.textContent).not.toContain('None in this update.')
      if (summary) expect(compact.querySelector('p').textContent).toBe(summary)
      else expect(compact.querySelectorAll('p')).toHaveLength(1)
    }
  })

  it('[U03644] records successful device loading duration and retains the diff in the manual', () => {
    localStorage.setItem(LAST_VERSION_KEY, '0.46.0')
    const digest = getBootReleaseDigest()
    expect(digest.fromVersion).toBe('0.46.0')
    completeBoot(4321.4, digest)
    expect(localStorage.getItem(LAST_VERSION_KEY)).toBe(APP_VERSION)
    expect(localStorage.getItem(LAST_DURATION_KEY)).toBe('4321')
    expect(getBootReleaseDigest()).toBeNull()
    expect(getManualReleaseDigest().fromVersion).toBe('0.46.0')
  })

  it('[U03645] works when persistent storage is denied', () => {
    const spy = vi.spyOn(window.Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    expect(() => completeBoot(2000, null)).not.toThrow()
    spy.mockRestore()
  })

  it('[U05251] paces future loads with a rolling average of five successful boots', () => {
    for (const duration of [1000, 2000, 3000, 4000, 5000, 6000]) completeBoot(duration, null)
    expect(JSON.parse(localStorage.getItem(DURATION_HISTORY_KEY))).toEqual([2000, 3000, 4000, 5000, 6000])
    expect(localStorage.getItem(LAST_DURATION_KEY)).toBe('4000')
  })
})

describe('unreleased release-note entries', () => {
  it('[U06525] shows only added notes in same-version builds and newer releases', () => {
    const previous = [{ version: '1.0.0', features: ['Existing'], improvements: [], bugfixes: [] }]
    const sameVersion = [{ version: '1.0.0', features: ['Existing'], improvements: ['New polish'], bugfixes: [] }]
    expect(getReleaseDelta(previous, sameVersion, { fromVersion: '1.0.0', toVersion: '1.0.0' }).improvements).toEqual(['New polish'])

    const newer = [...sameVersion, { version: '1.1.0', features: ['New mode'], improvements: [], bugfixes: ['Fixed save'] }]
    const newerDigest = getReleaseDelta(previous, newer, { fromVersion: '1.0.0', toVersion: '1.1.0' })
    expect(newerDigest.features).toEqual(['New mode'])
    expect(newerDigest.bugfixes).toEqual(['Fixed save'])

    const unchanged = getReleaseDelta(sameVersion, sameVersion, { fromVersion: '1.0.0', toVersion: '1.0.0' })
    expect(unchanged.features).toEqual([])
    expect(unchanged.improvements).toEqual([])
  })

  it('[U07358] carries installed notes across version bumps and release rollups while preserving duplicate counts', () => {
    const previous = [
      { version: '1.0.0', bugfixes: ['Shared description'] },
      { version: '1.0.1', bugfixes: ['Already installed', 'Shared description'] }
    ]
    const next = [
      previous[0],
      { version: '1.1.0', features: ['New mode'], bugfixes: ['Already installed', 'Shared description'] },
      { version: '1.1.1', bugfixes: ['Shared description'] },
      { version: '1.1.2', bugfixes: ['Future'] }
    ]
    const digest = getReleaseDelta(previous, next, { fromVersion: '1.0.1', toVersion: '1.1.1' })
    expect(digest.features).toEqual(['New mode'])
    expect(digest.bugfixes).toEqual(['Shared description'])
    expect(getReleaseDelta(previous, next.slice(0, 2)).bugfixes).toEqual([])
  })

  it('[U05185] collects one file per change into the build version by category', () => {
    const release = buildUnreleasedRelease({
      '../../features/unreleased/improvements/b.json': { description: 'Second' },
      '../../features/unreleased/improvements/a.json': { description: 'First' },
      '../../features/unreleased/bugfixes/c.json': { description: ' Fix ' },
      '../../features/unreleased/other/d.json': { description: 'Ignored' }
    }, '0.62.1')
    expect(release).toEqual({ version: '0.62.1', features: [], improvements: ['First', 'Second'], bugfixes: ['Fix'] })
    expect(buildUnreleasedRelease({}, '0.62.1')).toBeNull()
  })

  it('[U05186] shows released plus unreleased notes in the update digest', () => {
    const merged = mergeReleaseEntries(entries.slice(0, 3), { version: '0.11.1', features: [], improvements: ['Unreleased'], bugfixes: [] })
    const digest = getReleaseDigest('0.10.0', '0.11.1', merged)
    expect(digest.features).toEqual(['Third'])
    expect(digest.improvements).toEqual(['Unreleased'])
    const sameVersion = mergeReleaseEntries(entries, { version: '0.12.0', features: ['Extra'], improvements: [], bugfixes: [] })
    expect(sameVersion.find(entry => entry.version === '0.12.0').features).toEqual(['Future', 'Extra'])
    expect(mergeReleaseEntries(entries, null)).toBe(entries)
  })
})

describe('deployment loading notes', () => {
  it('[U07175] shows only new notes across deployments sharing a version and keeps the manual diff', () => {
    const before = releaseEntries
    const after = mergeReleaseEntries(before, { version: APP_VERSION, features: ['New mode'], improvements: ['Faster'], bugfixes: ['Fixed'] })
    completeBoot(100, null, before)
    const digest = getBootReleaseDigest(after)
    expect(digest).toMatchObject({ features: ['New mode'], improvements: ['Faster'], bugfixes: ['Fixed'] })
    completeBoot(100, digest, after)
    expect(getBootReleaseDigest(after)).toBeNull()
    expect(getManualReleaseDigest()).toEqual(digest)
  })

  it('[U07176] does not repeat notes moved into a release and tolerates corrupt snapshots', () => {
    const before = [{ version: '0.1.0', features: ['Existing'], improvements: [], bugfixes: [] }]
    completeBoot(100, null, before, '0.1.0')
    expect(getBootReleaseDigest([{ ...before[0], version: '0.2.0' }], '0.2.0')).toBeNull()
    localStorage.setItem('cfb-last-loaded-releases', '[null]')
    expect(() => getBootReleaseDigest()).not.toThrow()
  })
})

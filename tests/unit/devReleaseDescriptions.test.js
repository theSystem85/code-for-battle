import { describe, expect, it } from 'vitest'
import { fillMissingDeploymentDescriptions, historicalDeploymentDescriptions } from '../../scripts/dev-release-descriptions.mjs'
import { createReleaseIndex, createReleaseArchive } from '../../src/ui/releaseNotes.js'
import { createReleaseDigest } from '../../src/ui/releaseDigest.js'

const empty = commit => ({ version: '0.135.210', commit, features: [], improvements: [], bugfixes: [] })

describe('descriptions of otherwise empty deployment notes', () => {
  it('[U11200] backfills all 27 known empty deployed records with substantive summaries', () => {
    const history = Object.keys(historicalDeploymentDescriptions).map(empty)
    const fixed = fillMissingDeploymentDescriptions(history)
    expect(fixed).toHaveLength(27)
    expect(fixed.every(entry => entry.description?.length > 20)).toBe(true)
    expect(fixed.map(entry => entry.commit)).toEqual(history.map(entry => entry.commit))
    expect(fixed.every(entry => !entry.features.length && !entry.improvements.length && !entry.bugfixes.length)).toBe(true)
  })

  it('[U11201] preserves categorized descriptions and TODO links while dropping blank rows', () => {
    const entry = { ...empty('abc12345'), features: [' ', 'Real feature'], todoIds: { features: { 1: ['FEAT-test'] } } }
    const [fixed] = fillMissingDeploymentDescriptions([entry])
    expect(fixed.features).toEqual(['Real feature'])
    expect(fixed.todoIds.features[0]).toEqual(['FEAT-test'])
    expect(fixed.description).toBeUndefined()
  })

  it('[U11202] uses the verified commit subject on future deployments or a truthful unavailable fallback', () => {
    const [known, unknown] = fillMissingDeploymentDescriptions([empty('abc12345'), empty('abc12346')], commit => commit === 'abc12345' ? 'Deployment commit: Improved settings layout' : null)
    expect(known.description).toContain('Improved settings layout')
    expect(unknown.description).toContain('no recorded categorized change details')
    expect(fillMissingDeploymentDescriptions([known])[0]).toEqual(known)
  })

  it('[U11203] displays summaries in index, full archive and compact loading digest without zero counts', () => {
    const entry = { ...empty('f0cc367e'), description: historicalDeploymentDescriptions.f0cc367e }
    for (const node of [createReleaseIndex([entry]), createReleaseArchive([entry])]) {
      expect(node.textContent).toContain('Oil tracks follow')
      expect(node.textContent).not.toContain('0 bug fix')
    }
    const compact = createReleaseDigest({ ...entry, toVersion: entry.version }, { compact: true })
    compact.update(0)
    expect(compact.root.textContent).toContain('Oil tracks follow')
  })

  it('[U11204] shows a summary and unavailable history notice without inventing categories', () => {
    const [entry] = fillMissingDeploymentDescriptions([{ ...empty('311aa3b0'), historyUnavailable: true }])
    const archive = createReleaseArchive([entry])
    expect(archive.textContent).toContain('quadcopter cursor feedback')
    expect(archive.textContent).toContain('Previous Dev deployment details unavailable.')
    expect(archive.querySelectorAll('ul[data-release-category]')).toHaveLength(0)
  })
})

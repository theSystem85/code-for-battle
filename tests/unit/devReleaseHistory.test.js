import { describe, expect, it, vi } from 'vitest'
import { computeJsSignature } from '../../scripts/liveUpdateBuildInfo.mjs'
import { buildDevHistory, devDeploymentDelta, devReleaseHistoryPlugin, prepareDevReleaseHistory } from '../../scripts/dev-release-history.mjs'
import { createReleaseArchive, createReleaseIndex, orderedReleaseEntries } from '../../src/ui/releaseNotes.js'

const release = (version, features = [], improvements = [], bugfixes = [], todoIds = {}) => ({ version, features, improvements, bugfixes, todoIds })
const main = release('0.65.1', ['Production feature'])
const before = { version: '0.123.170', commit: 'abc12345', liveUpdate: true, releases: [main, release('0.123.170', ['Previously deployed'], ['Old improvement'])] }
const after = { version: '0.123.170', commit: 'def67890', releases: [main, release('0.123.170', ['Previously deployed'], ['Old improvement', 'New improvement'], [], { improvements: { 1: ['IMP-00560dbd7c7e4c26b74d02db41d9a977'] } })] }

describe('channel-specific deployment history', () => {
  it('[U08001] computes only added notes across same-version deployments and preserves TODO links', () => {
    const delta = devDeploymentDelta(before, after)
    expect(delta).toMatchObject({
      version: after.version, commit: after.commit, previousVersion: before.version, previousCommit: before.commit,
      features: [], improvements: ['New improvement'], bugfixes: [], todoIds: { improvements: { 0: ['IMP-00560dbd7c7e4c26b74d02db41d9a977'] } }
    })
  })

  it('[U08002] keeps Dev publish order and anchors distinct even with identical versions', () => {
    const history = buildDevHistory(before, after, [])
    expect(orderedReleaseEntries(history).map(entry => entry.commit)).toEqual([after.commit, before.commit])
    const host = document.createElement('div')
    host.append(createReleaseIndex(history), createReleaseArchive(history))
    const links = [...host.querySelectorAll('.release-notes__index-list > li > a')]
    expect(links).toHaveLength(2)
    expect(links[0].hash).not.toEqual(links[1].hash)
    expect(host.querySelector(links[0].hash).textContent).toContain('New improvement')
    expect(host.querySelector(links[1].hash).textContent).toContain('Previous Dev deployment details unavailable.')
    expect(host.textContent).not.toContain('Production feature')
    expect(host.textContent).not.toContain('Old improvement')
  })

  it('[U08003] carries recorded history and does not invent an extra deployment for a rebuilt commit', () => {
    const history = buildDevHistory(before, after, [])
    expect(buildDevHistory({ ...after, liveUpdate: true, devReleaseHistory: history }, after, [])).toEqual(history)
    const next = { ...after, version: '0.124.1', commit: 'ace01234', releases: [main, release('0.124.1', ['Previously deployed'], ['Old improvement', 'New improvement'], ['Newest'])] }
    const nextHistory = buildDevHistory({ ...after, liveUpdate: true, devReleaseHistory: history }, next, [])
    expect(nextHistory.slice(1)).toEqual(history)
    expect(nextHistory[0].bugfixes).toEqual(['Newest'])
  })

  it('[U08004] does not claim Main, missing, or malformed manifests as Dev predecessors', () => {
    for (const previous of [undefined, { ...before, liveUpdate: false }, { ...before, releases: [], commit: 'unknown' }]) {
      const history = buildDevHistory(previous, after, [])
      expect(history).toEqual([{ version: after.version, commit: after.commit, historyUnavailable: true, features: [], improvements: [], bugfixes: [] }])
    }
  })

  it('[U08005] only fetches the published branch snapshot for the Dev branch build, never Main', async() => {
    const fetchManifest = vi.fn(async() => ({ ok: true, json: async() => before }))
    expect(await prepareDevReleaseHistory(after, { CONTEXT: 'production', BRANCH: 'main' }, fetchManifest)).toBeNull()
    expect(await prepareDevReleaseHistory(after, { CONTEXT: 'deploy-preview', BRANCH: 'dev' }, fetchManifest)).toBeNull()
    expect(fetchManifest).not.toHaveBeenCalled()
    const history = await prepareDevReleaseHistory(after, { CONTEXT: 'branch-deploy', BRANCH: 'dev' }, fetchManifest)
    expect(fetchManifest.mock.calls[0][0]).toMatch(/^https:\/\/dev--code-for-battle.netlify.app\/build-info.json\?history=/)
    expect(history[0].improvements).toEqual(['New improvement'])
  })

  it('[U08006] production archives continue to render only their own explicitly released entries', () => {
    const host = document.createElement('div')
    host.append(createReleaseIndex([main]), createReleaseArchive([main]))
    expect(host.textContent).toContain('Production feature')
    expect(host.textContent).not.toContain('0.123.170')
  })

  it('[U08007] keeps metadata-only changes outside the runtime JS signature', () => {
    const oldPlugin = devReleaseHistoryPlugin([before])
    const newPlugin = devReleaseHistoryPlugin([after])
    const id = oldPlugin.resolveId('virtual:dev-release-history')
    const bundle = code => ({ js: { type: 'chunk', name: 'main', modules: { [id]: { code } } } })
    expect(oldPlugin.load(id)).not.toEqual(newPlugin.load(id))
    expect(computeJsSignature(bundle(oldPlugin.load(id)))).toEqual(computeJsSignature(bundle(newPlugin.load(id))))
  })

  it('[U08008] carries verified Dev deployment entries including both fire deltas', () => {
    const prior = { ...before, version: '0.123.172', commit: '14d9a3ff' }
    const history = buildDevHistory(prior, { ...after, version: '0.123.173' })
    expect(history.slice(1).map(entry => entry.version)).toEqual(['0.123.172', '0.123.171', '0.123.170', '0.123.169'])
    expect(history[1].previousVersion).toBe('0.123.171')
    expect(history[1].bugfixes).toEqual(['Reload now and Load show the loading screen immediately while an update is prepared.'])
    expect(history[2].previousVersion).toBe('0.123.170')
    expect(history[3].previousVersion).toBe('0.123.169')
    expect(history[2].improvements).toEqual(['Feathered flame roots, broader ground glow and staggered fire animation phases.'])
    expect(history[3].improvements).toEqual(['Fire now has soft irregular bases and fewer per-flame Canvas state operations.'])
    expect(history[4].historyUnavailable).toBe(true)
  })
})

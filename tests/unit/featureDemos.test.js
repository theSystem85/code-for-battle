import { expect, it, vi } from 'vitest'
import { readScenarioManifest, validateScenarioManifest, validateGuidedScenarioSave } from '../../scripts/dev-test-scenarios.mjs'
import { claimOffer, demoRows, offerDemos } from '../../src/ui/featureDemos.js'
import { getReleaseDelta } from '../../src/ui/releaseData.js'

const registry = readScenarioManifest('.')
const service = registry.find(entry => entry.id === 'E09227')
const [bars, demo] = service.todoIds
const release = { version: '1.2.3', features: ['existing', 'demos', 'other'], improvements: ['bars'],
  todoIds: { features: { 1: [demo, demo, 'bad-id'], 2: [registry[0].todoIds[0]] }, improvements: { 0: [bars] } } }
const delta = getReleaseDelta([{ features: ['existing'] }], [release])

it('[U98981] maps only changed notes by canonical ID, preserving unsupported rows', () => {
  expect(demoRows(delta, registry)).toEqual([
    { text: 'demos', id: demo, scenario: service },
    { text: 'other', id: registry[0].todoIds[0], scenario: undefined },
    { text: 'bars', id: bars, scenario: service }
  ])
  expect(demoRows({ features: ['unlinked'] }, registry)).toEqual([{ text: 'unlinked' }])
})

it('[U98982] rejects unsafe paths, conflicting mappings and unapproved tutorial steps', () => {
  for (const patch of [{ fixture: '../E09227.cfbz' }, { demo: { ...service.demo, steps: ['script'], hints: ['run'] } },
    { todoIds: [demo, demo] }, { demo: { ...service.demo, steps: [], hints: [] } }]) {
    expect(() => validateScenarioManifest([{ ...service, ...patch }])).toThrow()
  }
  expect(validateScenarioManifest([{ ...service, fixture: 'E09227.json.gz' }])).toHaveLength(1)
})

it('[U98987] permits own ordinary service subjects only for guided saves', () => {
  const state = { gameState: { humanPlayer: 'player1' }, units: [{ id: service.demo.focusUnit, owner: 'player1', type: 'tankerTruck' }], bullets: [] }
  expect(() => validateGuidedScenarioSave(service, { state: JSON.stringify(state) })).not.toThrow()
  for (const patch of [{ units: [{ ...state.units[0], owner: 'player2' }] },
    { units: [{ ...state.units[0], type: 'unreviewed' }] }, { bullets: [{}] },
    { gameState: { ...state.gameState, mapEditMode: true } }]) {
    expect(() => validateGuidedScenarioSave(service, { state: JSON.stringify({ ...state, ...patch }) })).toThrow()
  }
})

it('[U98983] deduplicates by build across storage and same-version deployments', () => {
  const storage = { getItem: vi.fn().mockReturnValueOnce('1'), setItem: vi.fn() }
  const build = { version: '1.0.0', commit: 'aaaaaaaa' }
  expect(claimOffer(build, storage)).toBe(false)
  const next = { ...build, commit: 'bbbbbbbb' }
  expect(claimOffer(next, storage)).toBe(true)
  expect(claimOffer(next, storage)).toBe(false)
  expect(claimOffer({ ...build, commit: 'unknown' }, storage)).toBe(false)
  expect(storage.setItem).toHaveBeenCalledTimes(1)
})

it('[U98984] ignores multiplayer and empty deltas without consuming the offer', () => {
  const build = { version: '1.0.1', commit: 'abcd1234' }
  offerDemos(build, delta, {}, () => true)
  offerDemos(build, {}, {}, () => false)
  expect(document.querySelector('#featureDemos')).toBeNull()
  expect(claimOffer(build, window.localStorage)).toBe(true)
})

it('[U98986] keeps a unique offer on duplicate applied callbacks for the same build', () => {
  const build = { version: '1.0.2', commit: 'abc98986' }
  offerDemos(build, delta, {}, () => false)
  const panel = document.getElementById('featureDemos')
  expect(panel).not.toBeNull()
  offerDemos(build, delta, {}, () => false)
  expect(document.getElementById('featureDemos')).toBe(panel)
  panel.remove()
})

it('[U98985] hands the delta to demos only after matching build and successful resume', async() => {
  const { createUpdateNoticeUi, announceAppliedUpdate, LIVE_UPDATE_APPLIED_KEY } = await import('../../src/pwa/liveUpdate.js')
  const { APP_VERSION } = await import('../../src/version.js')
  const { default: version } = await import('../../src/version.json')
  const onApplied = vi.fn()
  const ui = createUpdateNoticeUi(document, onApplied)
  const running = { version: APP_VERSION, commit: version.commit, releases: [{ ...release, version: APP_VERSION }] }
  const attempt = (patch, restoredCheckpoint) => {
    window.sessionStorage.setItem(LIVE_UPDATE_APPLIED_KEY, JSON.stringify({
      version: APP_VERSION, commit: version.commit, expectsResume: true, previousReleases: [], ...patch
    }))
    announceAppliedUpdate({ running, ui, win: { sessionStorage: window.sessionStorage, gameInstance: { restoredCheckpoint } } })
  }
  attempt({}, false)
  attempt({ version: '0.0.1' }, true)
  attempt({ commit: 'wrong' }, true)
  expect(onApplied).not.toHaveBeenCalled()
  attempt({}, true)
  expect(onApplied).toHaveBeenCalledTimes(1)
  expect(onApplied.mock.calls[0][1].todoIds.features[1]).toContain(demo)
  document.getElementById('liveUpdateBubble')?.remove()
})

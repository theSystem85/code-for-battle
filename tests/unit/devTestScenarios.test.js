import { describe, expect, it, vi } from 'vitest'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devTestScenariosPlugin, isDevScenarioBuild, readScenarioManifest } from '../../scripts/dev-test-scenarios.mjs'
import { getReleaseDelta } from '../../src/ui/releaseData.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
describe('development-only world-state QA scenarios', () => {
  it('[U09230] emits unique lazy compressed assets in Dev and none in production/preview', () => {
    const dev = devTestScenariosPlugin({ root, enabled: true })
    dev.configResolved({ command: 'build' })
    const manifest = readScenarioManifest(root)
    const count = new Set(manifest.map(entry => entry.fixture)).size
    const emitFile = vi.fn(() => 'fixtureRef')
    const moduleId = dev.resolveId('virtual:dev-test-scenarios')
    const result = dev.load.call({ emitFile }, moduleId)
    expect(emitFile).toHaveBeenCalledTimes(count)
    expect(emitFile.mock.calls[0][0].source.subarray(0, 4).toString()).toBe('CFBZ')
    expect(result).toContain('import.meta.ROLLUP_FILE_URL_fixtureRef')
    expect(result).toContain('E09225')
    expect(manifest.find(entry => entry.id === 'E09225').fixture).toBe('E08952.cfbz')
    expect(result).not.toContain('mapTileState')
    const prod = devTestScenariosPlugin({ root, enabled: false })
    prod.configResolved({ command: 'build' })
    expect(prod.load.call({ emitFile }, prod.resolveId('virtual:dev-test-scenarios'))).toBe('export const scenarios=[]; export const scenarioUrls={};')
    expect(emitFile).toHaveBeenCalledTimes(count)
  })
  it('[U09233] never enables a deployed Main or preview fixture even when the generic override is set', () => {
    expect(isDevScenarioBuild({ CONTEXT: 'production', BRANCH: 'main', CFB_LIVE_UPDATE: '1' })).toBe(false)
    expect(isDevScenarioBuild({ CONTEXT: 'deploy-preview', BRANCH: 'dev', CFB_LIVE_UPDATE: '1' })).toBe(false)
    expect(isDevScenarioBuild({ CONTEXT: 'branch-deploy', BRANCH: 'dev' })).toBe(true)
    expect(isDevScenarioBuild({ CFB_LIVE_UPDATE: '1' })).toBe(true)
  })
  it('[U09231] retains the stable task reference for a changed release entry without adding links to unrelated entries', () => {
    const [scenario] = readScenarioManifest(root)
    const previous = [{ version: '1.0.0', features: ['old'], improvements: [], bugfixes: [] }]
    const current = [{ version: '1.0.1', features: ['old', 'rescue'], improvements: ['sidebar'], bugfixes: [],
      todoIds: { features: { 1: scenario.todoIds } } }]
    const result = getReleaseDelta(previous, current, { fromVersion: '1.0.0', toVersion: '1.0.1' })
    expect(result.features).toEqual(['rescue'])
    expect(result.todoIds.features[0]).toEqual(scenario.todoIds)
    expect(result.todoIds.improvements).toBeUndefined()
  })
})

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  E2E_DEFAULT_TIMEOUT_MS,
  E2E_SLOW_TIMEOUT_MS
} from '../../playwright.config.js'
import {
  buildGrep,
  formatPlan,
  isExcluded,
  parseSpecTests,
  planAffected,
  sourceKeywords,
  specFilenameMatches,
  specImportsSource,
  specMatchesSource
} from '../../scripts/e2e-affected.mjs'

const smokeSpec = `
test('[E00007] skirmish map loads', { tag: ['@smoke'] }, async({ page }) => {})
test('[E00008] long battle', { tag: ['@slow'] }, async({ page }) => {})
test('[E00009] gpu bench', { tag: '@perf' }, async({ page }) => {})
`

const cheatSpec = `
import { fillPlaceholder } from '../../src/input/cheatPlaceholders.js'
test('[E00304] inserts a cheat template', { tag: ['@slow'] }, async({ page }) => {
  void fillPlaceholder
})
// Quarantine: picker layout is still red on mobile. TODO: BUG-0123456789abcdef0123456789abcdef
test('[E00305] placeholder layout', { tag: ['@quarantine', '@flaky'] }, async({ page }) => {})
`

describe('e2e affected mapping', () => {
  it('[U07472] keeps distinctive source keywords and drops generic ones', () => {
    expect(sourceKeywords('src/input/cheatPlaceholders.js')).toEqual(['cheat', 'placeholders'])
    expect(sourceKeywords('src/ui/todoPanel.js')).toEqual([])
    expect(sourceKeywords('src/gameState.js')).toEqual([])
  })

  it('[U07473] matches a spec filename from the source basename or a distinctive part', () => {
    expect(specFilenameMatches('tests/e2e/oceanWaterRendering.test.js', 'src/rendering/oceanWater.js')).toBe(true)
    expect(specFilenameMatches('tests/e2e/factoryExitCapture.test.js', 'src/buildings/vehicleFactory.js')).toBe(true)
    expect(specFilenameMatches('tests/e2e/basicGameFlow.test.js', 'src/ui/todoPanel.js')).toBe(false)
    expect(specFilenameMatches('tests/e2e/basicGameFlow.test.js', 'src/gameState.js')).toBe(false)
  })

  it('[U07474] matches a spec that imports the changed module', () => {
    const source = 'import { fill } from \'../../src/input/cheatPlaceholders.js\'\n'
    expect(specImportsSource(source, 'src/input/cheatPlaceholders.js')).toBe(true)
    expect(specMatchesSource('tests/e2e/cheatConsoleHistory.test.js', source, 'src/input/cheatPlaceholders.js')).toBe(true)
    expect(specImportsSource('no import here', 'src/input/cheatPlaceholders.js')).toBe(false)
    expect(specMatchesSource('tests/e2e/cheatConsoleHistory.test.js', source, 'docs/e2e-strategy.md')).toBe(false)
  })

  it('[U07475] reads Playwright tag options and title tags', () => {
    const tests = parseSpecTests(smokeSpec + '\ntest(\'[E00010] load sensitive @flaky\', async() => {})\n')
    expect(tests.map(test => [test.id, test.tags])).toEqual([
      ['E00007', ['@smoke']],
      ['E00008', ['@slow']],
      ['E00009', ['@perf']],
      ['E00010', ['@flaky']]
    ])
    expect(isExcluded(['@perf'])).toBe(true)
    expect(isExcluded(['@smoke'])).toBe(false)
  })

  it('[U07476] always adds smoke tests, maps src changes, and drops quarantine and perf', () => {
    const plan = planAffected({
      changedFiles: ['src/input/cheatPlaceholders.js', 'docs/e2e-strategy.md'],
      specs: [
        { file: 'tests/e2e/basicGameFlow.test.js', source: smokeSpec },
        { file: 'tests/e2e/cheatConsoleHistory.test.js', source: cheatSpec }
      ]
    })
    expect(plan.tests.map(test => test.id)).toEqual(['E00007', 'E00304'])
    expect(plan.files).toEqual([
      'tests/e2e/basicGameFlow.test.js',
      'tests/e2e/cheatConsoleHistory.test.js'
    ])
    expect(plan.tests[0].reason).toBe('@smoke')
    expect(plan.tests[1].reason).toContain('src/input/cheatPlaceholders.js')
    expect(formatPlan(plan)).toContain('E00007')
    expect(buildGrep(plan.tests.map(test => test.id))).toBe('\\[E00007\\]|\\[E00304\\]')
  })

  it('[U07477] includes a changed e2e spec and reports an empty selection', () => {
    const changed = planAffected({
      changedFiles: ['tests/e2e/cheatConsoleHistory.test.js'],
      specs: [{ file: 'tests/e2e/cheatConsoleHistory.test.js', source: cheatSpec }]
    })
    expect(changed.tests.map(test => test.id)).toEqual(['E00304'])

    const empty = planAffected({
      changedFiles: ['README.md'],
      specs: [{ file: 'tests/e2e/cheatConsoleHistory.test.js', source: cheatSpec }]
    })
    expect(empty.tests).toEqual([])
    expect(formatPlan(empty)).toContain('no specs selected')
  })

  it('[U07478] keeps the smoke, changed, and nightly scripts and the 60s default timeout', () => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'))
    expect(pkg.scripts['test:e2e']).toBe('playwright test')
    expect(pkg.scripts['test:e2e:regressions']).toContain('buildingLineOfSightRegression.test.js')
    expect(pkg.scripts['test:e2e:smoke']).toContain('--grep @smoke')
    expect(pkg.scripts['test:e2e:smoke']).toContain('--grep-invert @quarantine')
    expect(pkg.scripts['test:e2e:changed']).toBe('node scripts/e2e-affected.mjs')
    expect(pkg.scripts['test:e2e:nightly']).toContain('@quarantine|@perf')
    expect(E2E_DEFAULT_TIMEOUT_MS).toBe(60000)
    expect(E2E_SLOW_TIMEOUT_MS).toBe(120000)
  })
})

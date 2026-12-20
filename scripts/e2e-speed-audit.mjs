#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifySpeedEvidence, validSpeedEvidence } from './e2e-speed-evidence.mjs'

const args = process.argv.slice(2)
const selected = args[0] === '--run' && /^E\d+$/.test(args[1] || '') ? args[1] : null
const batchIds = args[0] === '--batch' ? (args.length === 1 ? ['E00280', 'E00320'] : args.slice(1)) : []
const batch = args[0] === '--batch' && batchIds.length <= 2 && batchIds.every(id => /^E\d+$/.test(id)) && new Set(batchIds).size === batchIds.length
if (args.length && !batch && (!selected || args.length !== 2)) {
  console.error('Usage: npm run test:e2e:speed-audit [-- --run E00321 | --batch [CASE_ID CASE_ID]]')
  process.exit(2)
}

function playwright(extra, execute = false, overrides = {}, timeout = 530_000) {
  const result = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--reporter=json', ...extra], {
    env: { ...process.env, CFB_SPEED_PARITY_AUDIT: execute ? '1' : '0',
      CFB_SPEED_CASE_MODE: '', CFB_SPEED_CASE_CONTRACT: '', ...overrides },
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout
  })
  if (result.error) throw result.error
  try { return { report: JSON.parse(result.stdout), status: result.status } } catch {
    throw Error((result.stderr || result.stdout || 'Playwright returned no report').slice(0, 2000))
  }
}

function collect(suites, parents = []) {
  return suites.flatMap(suite => {
    const titles = suite.title ? [...parents, suite.title] : parents
    return [
      ...(suite.specs || []).flatMap(spec => spec.tests.map(variant => ({
        id: spec.title.match(/\[(E\d+)\]/)?.[1] ?? null,
        title: [...titles, spec.title].join(' › '),
        file: spec.file,
        project: variant.projectName,
        // Projects, repeat variants and parameterized titles are separate cases.
        variant: variant.repeatEachIndex ?? 0,
        playwrightId: spec.id,
        results: variant.results
      }))),
      ...collect(suite.suites || [], titles)
    ]
  })
}

function git(args) {
  const result = spawnSync('git', args, { maxBuffer: 32 * 1024 * 1024 })
  if (result.status !== 0) throw Error('Could not fingerprint the local checkout')
  return result.stdout
}

function fingerprint(entry) {
  const hash = createHash('sha256')
  hash.update(git(['rev-parse', 'HEAD']))
  hash.update(git(['diff', '--binary', 'HEAD']))
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z']).toString().split('\0').filter(Boolean)
  for (const path of untracked.sort()) {
    hash.update(JSON.stringify(path))
    hash.update(readFileSync(path))
  }
  hash.update(JSON.stringify([entry.id, entry.title, entry.file, entry.project, entry.variant, entry.profile]))
  return hash.digest('hex')
}

const instruments = new Map([['E00321', 'speed-parity-results']])
const registry = new Map([
  ['E00042', { file: 'f22RunwayRobustness.test.js', project: 'chromium-slow' }],
  ['E00043', { file: 'f22SequentialAirstripCycle.test.js', project: 'chromium-slow', timeoutMs: 260_000 }],
  ['E00016', { file: 'buildingLineOfSightRegression.test.js', project: 'chromium' }],
  ['E00030', { file: 'enemyHospitalCrewRegression.test.js', project: 'chromium' }],
  ['E00280', { file: 'rocketTankAirAndMoveRegression.test.js', project: 'chromium' }],
  ['E00105', { file: 'serviceBuildingRangeParity.test.js', project: 'chromium-slow' }],
  ['E00279', { file: 'planeFactoryDelivery.test.js', project: 'chromium' }],
  ['E00320', { file: 'rocketTankAirAndMoveRegression.test.js', project: 'chromium' }]
])
const discoveryProfiles = [
  { profile: 'standard', config: 'playwright.config.js' },
  { profile: 'headless-multiplayer', config: 'playwright.multiplayer.config.js', mode: 'headless' },
  { profile: 'headed-multiplayer', config: 'playwright.multiplayer.config.js', mode: 'headed' },
  { profile: 'narration', config: 'playwright.narration.config.js' }
]
if (batchIds.some(id => !registry.has(id))) {
  throw Error('Select at most two explicitly registered batch cases.')
}
const inventory = discoveryProfiles.flatMap(({ profile, config, mode }) => {
  const listed = playwright(['--list', '--config', config], false, {
    PLAYWRIGHT_MULTIPLAYER_MODE: mode || '',
    PLAYWRIGHT_NETLIFY_DEV: mode === 'headed' ? '1' : '0',
    PLAYWRIGHT_HEADED: mode === 'headed' ? '1' : '0'
  })
  if (listed.status !== 0) throw Error(`Could not discover Playwright profile: ${profile}`)
  return collect(listed.report.suites).map(row => ({ ...row, profile }))
})
const knownSensitive = /multiplayer|webRTC|lockstep|audio|speech|narrat|video|animation|timer|deadline|performance|frame cadence|game speed control|render cadence/i
const candidates = inventory.filter(row => batch ? registry.has(row.id) && (!batchIds.length || batchIds.includes(row.id)) : !selected || row.id === selected)
const executes = batch || (selected && (instruments.has(selected) || registry.has(selected)))
const endpoint = new URL(process.env.PLAYWRIGHT_BASE_URL || (batch || registry.has(selected) ? 'http://127.0.0.1:5187' : 'http://127.0.0.1:5173'))
if (executes && (!['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname) ||
    !['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
    process.env.PLAYWRIGHT_HEADED === '1' || process.env.PLAYWRIGHT_NETLIFY_DEV === '1')) {
  throw Error('Run the parity audit in headless mode against an isolated loopback app.')
}

function isRegistered(entry) {
  const item = registry.get(entry.id)
  return item?.file === entry.file && item.project === entry.project && entry.variant === 0 &&
    entry.profile === 'standard' && !knownSensitive.test(entry.title) && inventory.filter(row => row.id === entry.id).length === 1
}

function attachmentEvidence(final, expectedName) {
  const attachment = final?.attachments.find(item => item.name === expectedName)
  try {
    return attachment && JSON.parse(attachment.path ? readFileSync(attachment.path, 'utf8') : Buffer.from(attachment.body, 'base64').toString('utf8'))
  } catch { return null }
}

function runRegistered(entry) {
  // Start a new browser/test runner and isolated Vite server for every sample.
  // Never reuse a pre-existing endpoint, user context, hosted app or override command.
  if (endpoint.protocol !== 'http:' || endpoint.pathname !== '/' || endpoint.search || endpoint.hash || !endpoint.port) {
    throw Error('Use an unoccupied local HTTP port for registered speed audits.')
  }
  const output = mkdtempSync(join(tmpdir(), 'cfb-speed-audit-'))
  const sample = []
  const before = fingerprint(entry)
  try {
    for (const [index, mode] of ['normal', 'normal', 'maximum'].entries()) {
      if (fingerprint(entry) !== before) return { status: 'unverified-source-changed' }
      const result = playwright([entry.file, '--project', entry.project, '--grep', '\\[' + entry.id + '\\]',
        '--workers=1', '--retries=0', '--output', join(output, String(index))], false, {
        CI: '1',
        PLAYWRIGHT_BASE_URL: `http://127.0.0.1:${endpoint.port}`,
        PLAYWRIGHT_NETLIFY_DEV: '0',
        PLAYWRIGHT_HEADED: '0',
        IOS_EMULATOR_BENCHMARK: '0',
        PLAYWRIGHT_SKIP_WEB_SERVER: '0',
        PLAYWRIGHT_WEB_SERVER_COMMAND: `VITE_HEADLESS_E2E_MUTE_AUDIO=1 npm run dev -- --host 127.0.0.1 --port ${endpoint.port} --strictPort`,
        CFB_SPEED_CASE_MODE: mode,
        CFB_SPEED_CASE_CONTRACT: entry.id
      }, registry.get(entry.id)?.timeoutMs ?? 120_000)
      const rows = collect(result.report.suites)
      const matching = rows.find(row => row.playwrightId === entry.playwrightId && row.project === entry.project && row.variant === entry.variant)
      const final = matching?.results.at(-1)
      const recorded = attachmentEvidence(final, 'speed-parity-case-v1')
      const valid = validSpeedEvidence(recorded, entry.id, mode)
      if (result.status !== 0 || final?.status !== 'passed' || rows.length !== 1 || !valid) {
        return { status: 'unverified-case-or-evidence-failed', failedMode: mode,
          failure: final?.errors?.[0]?.message?.slice(0, 240) || 'Missing exact passing case and terminal evidence', sample }
      }
      sample.push({ ...recorded, playwrightDurationMs: final.duration })
    }
    if (fingerprint(entry) !== before) return { status: 'unverified-source-changed', sample }
    return { fingerprint: before, sample, status: classifySpeedEvidence(entry.id, sample) }
  } catch (error) {
    return { status: 'unverified-run-error', failure: error.message.slice(0, 240), sample }
  } finally {
    rmSync(output, { recursive: true, force: true })
  }
}
const run = selected && instruments.has(selected)
  ? playwright(['--grep', '\\[' + selected + '\\]', '--workers=1'], true)
  : null
const results = run ? collect(run.report.suites) : []

const rows = candidates.map(({ results: ignored, ...entry }) => {
  if (registry.has(entry.id)) {
    if (!isRegistered(entry)) return { ...entry, status: 'unverified-registered-identity-changed' }
    return { ...entry, ...(batch || selected ? runRegistered(entry) : { status: 'instrumented-not-run' }) }
  }
  if (!instruments.has(entry.id)) {
    return { ...entry, status: entry.profile !== 'standard' || knownSensitive.test(entry.title) ? 'keep-1x-review-sensitive' : 'unverified-no-state-instrument' }
  }
  if (!run) return { ...entry, status: 'instrumented-not-run' }
  const outcome = results.find(result => result.playwrightId === entry.playwrightId && result.project === entry.project && result.variant === entry.variant)
  const final = outcome?.results.at(-1)
  const evidence = attachmentEvidence(final, instruments.get(entry.id))
  const complete = Array.isArray(evidence) && evidence.length === 3 && evidence[0].speed === 1 && evidence[1].speed === 1 && evidence[2].speed > 1 &&
    evidence.every(item => Number.isFinite(item.elapsedMs) && Array.isArray(item.result) && item.result.length >= 2 && item.result.every(point => point && Object.keys(point).length))
  const control = complete && JSON.stringify(evidence[0].result) === JSON.stringify(evidence[1].result)
  const parity = control && JSON.stringify(evidence[0].result) === JSON.stringify(evidence[2].result)
  const firstDifference = run => {
    const fields = {}
    evidence[0].result.forEach((point, index) => {
      for (const [field, expected] of Object.entries(point)) {
        if (!(field in fields) && JSON.stringify(expected) !== JSON.stringify(run.result[index]?.[field])) {
          fields[field] = run.points?.[index] ?? index
        }
      }
    })
    return fields
  }
  return {
    ...entry,
    fingerprint: fingerprint(entry),
    status: !complete ? 'unverified-no-complete-evidence' : !control ? 'unverified-nondeterministic-control' : final.status !== 'passed' || !parity ? 'not-equivalent' :
      evidence[2].elapsedMs < Math.min(evidence[0].elapsedMs, evidence[1].elapsedMs) ? 'equivalent-faster-review-required' : 'equivalent-not-faster',
    ...(complete ? {
      sample: evidence.map(({ speed, elapsedMs, initialSimulationTime }) => ({ speed, elapsedMs, initialSimulationTime })),
      firstDivergence: { normalControl: firstDifference(evidence[1]), maximum: firstDifference(evidence[2]) }
    } : {})
  }
})
console.log(JSON.stringify({ policy: 'report-only; no changes to Nightly or speed defaults', cases: rows }, null, 2))
if (run && (run.status !== 0 || !rows.some(row => row.status.startsWith('equivalent-')))) process.exitCode = 1
if ((batch || registry.has(selected)) && (!rows.length || rows.some(row => !row.status.startsWith('equivalent-')))) process.exitCode = 1
if (selected && !rows.length) process.exitCode = 2

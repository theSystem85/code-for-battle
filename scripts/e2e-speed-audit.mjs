#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const selected = args[0] === '--run' && /^E\d+$/.test(args[1] || '') ? args[1] : null
if (args.length && (!selected || args.length !== 2)) {
  console.error('Usage: npm run test:e2e:speed-audit [-- --run E00321]')
  process.exit(2)
}

function playwright(extra, execute = false) {
  const result = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--reporter=json', ...extra], {
    env: { ...process.env, CFB_SPEED_PARITY_AUDIT: execute ? '1' : '0' },
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 530_000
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
  hash.update(JSON.stringify([entry.id, entry.title, entry.file, entry.project, entry.variant]))
  return hash.digest('hex')
}

const instruments = new Map([['E00321', 'speed-parity-results']])
const inventory = collect(playwright(['--list']).report.suites)
const knownSensitive = /multiplayer|webRTC|lockstep|audio|speech|narrat|video|animation|timer|deadline|performance|frame cadence|game speed control|render cadence/i
const candidates = inventory.filter(row => !selected || row.id === selected)
if (selected && instruments.has(selected)) {
  const endpoint = new URL(process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:5173')
  if (!['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname) ||
      !['http:', 'https:'].includes(endpoint.protocol) ||
      process.env.PLAYWRIGHT_HEADED === '1' || process.env.PLAYWRIGHT_NETLIFY_DEV === '1') {
    throw Error('Run the parity pilot in headless mode against an isolated loopback app.')
  }
}
const run = selected && instruments.has(selected)
  ? playwright(['--grep', '\\[' + selected + '\\]', '--workers=1'], true)
  : null
const results = run ? collect(run.report.suites) : []

const rows = candidates.map(({ results: ignored, ...entry }) => {
  if (!instruments.has(entry.id)) {
    return { ...entry, status: knownSensitive.test(entry.title) ? 'keep-1x-review-sensitive' : 'unverified-no-state-instrument' }
  }
  if (!run) return { ...entry, status: 'instrumented-not-run' }
  const outcome = results.find(result => result.playwrightId === entry.playwrightId && result.project === entry.project && result.variant === entry.variant)
  const final = outcome?.results.at(-1)
  const attachment = final?.attachments.find(item => item.name === instruments.get(entry.id))
  const evidence = attachment && JSON.parse(attachment.path ? readFileSync(attachment.path, 'utf8') : Buffer.from(attachment.body, 'base64').toString('utf8'))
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
if (selected && !rows.length) process.exitCode = 2

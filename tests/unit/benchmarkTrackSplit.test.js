/* global Buffer */
/**
 * Fake-only end-to-end checks for the protocol 4 track-split controller.
 * Every run uses the fixed protocol double in a temporary sandbox; no real
 * model, media, broker, network or browser is involved and no output ever
 * lands inside the repository.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { buildLock } from '../../benchmark/v4/pack.mjs'

const REPO = process.cwd()
const sha256 = buf => createHash('sha256').update(buf).digest('hex')
const IMG = 'sha256:' + '2'.repeat(64)

/* ---------- synthetic neutral media builders (not real assets) ---------- */

const u32le = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
const u16le = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }
function vint(size) {
  for (const len of [1, 2, 3, 4]) {
    const max = (1 << (8 * len - 1)) - 1
    if (size <= max) {
      const marker = 0x100 >> len
      const out = [marker | (size >> (8 * (len - 1)))]
      for (let i = len - 2; i >= 0; i--) out.push((size >> (8 * i)) & 0xff)
      return Buffer.from(out)
    }
  }
  throw new Error('vint too big')
}
function ebml(idHex, payload) {
  return Buffer.concat([Buffer.from(idHex, 'hex'), vint(payload.length), payload])
}
function fakeMedia(kind, fill) {
  if (kind === 'image') {
    const payload = Buffer.concat([Buffer.from('VP8 '), Buffer.alloc(fill.length, 7)])
    return Buffer.concat([Buffer.from('RIFF'), u32le(payload.length + 4), Buffer.from('WEBP'), payload])
  }
  if (kind === 'video') {
    return Buffer.concat([
      ebml('1a45dfa3', ebml('4282', Buffer.from('webm'))),
      ebml('18538067', ebml('1654ae6b', ebml('ae', Buffer.concat([ebml('83', Buffer.from([1])), ebml('86', Buffer.from('V_VP8'))]))))
    ])
  }
  const chunk = (id, payload) => Buffer.concat([Buffer.from(id), u32le(payload.length), payload])
  const fmt = Buffer.concat([u16le(1), u16le(1), u32le(44100), u32le(88200), u16le(2), u16le(16)])
  const body = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), chunk('data', Buffer.from(fill))])
  return Buffer.concat([Buffer.from('RIFF'), u32le(body.length), body])
}

const SANDBOX = mkdtempSync(join(tmpdir(), 'cfb-track-split-'))
const SB_BENCH = join(SANDBOX, 'benchmark')
const SB_RUNS = join(SB_BENCH, 'runs')
let LIB_ROOT
let LOCK_PATH

function run(...args) {
  return spawnSync(process.execPath, [join(SB_BENCH, 'v4/run.mjs'), ...args], {
    cwd: SB_BENCH,
    encoding: 'utf8',
    timeout: 25000,
    env: { ...process.env, TOKEN: 'secret-canary' }
  })
}

const runDir = name => join(SB_RUNS, name)
const readManifest = name => JSON.parse(readFileSync(join(runDir(name), 'manifest.json'), 'utf8'))
const readQuality = name => JSON.parse(readFileSync(join(runDir(name), 'quality.json'), 'utf8'))

/** Order-independent shared track B demo run: created on first use. */
function demoB() {
  if (!existsSync(runDir('b-demo'))) {
    const r = run('--track', 'B', '--fixture', 'demo', '--out', 'b-demo', '--seconds', '6')
    expect(r.status).toBe(0)
  }
  return readManifest('b-demo')
}

function judgeVerify(name) {
  const requireJudge = createRequire(join(SB_BENCH, 'v4/judge/', 'x.cjs'))
  const { verify } = requireJudge(join(SB_BENCH, 'v4/judge/browser.cjs'))
  return verify(runDir(name))
}

function listRunFiles(name) {
  const out = []
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else out.push(full)
    }
  }
  walk(runDir(name))
  return out
}

beforeAll(() => {
  cpSync(join(REPO, 'benchmark/v4'), join(SB_BENCH, 'v4'), { recursive: true })
  // Protocol 4 transparently reuses the byte-identical v3 inputs by hash.
  cpSync(join(REPO, 'benchmark/v3/input'), join(SB_BENCH, 'v3/input'), { recursive: true })
  cpSync(join(REPO, 'benchmark/.gitignore'), join(SB_BENCH, '.gitignore'))
  cpSync(join(REPO, 'benchmark/baseline.txt'), join(SB_BENCH, 'baseline.txt'))
  LIB_ROOT = join(SANDBOX, 'library')
  mkdirSync(join(LIB_ROOT, 'town'), { recursive: true })
  const media = {
    'town/harbor.webp': fakeMedia('image', [1]),
    'town/bay.webm': fakeMedia('video', [2]),
    'town/cart-click.wav': fakeMedia('sfx', [3, 1, 4, 1]),
    'town/welcome.wav': fakeMedia('voice', [1, 5, 9, 2])
  }
  const kinds = { 'town/harbor.webp': ['image', 'harbor'], 'town/bay.webm': ['video', 'bay'], 'town/cart-click.wav': ['sfx', 'cart-click'], 'town/welcome.wav': ['voice', 'welcome'] }
  for (const [rel, data] of Object.entries(media)) writeFileSync(join(LIB_ROOT, rel), data)
  const manifestPath = join(SANDBOX, 'manifest.json')
  writeFileSync(manifestPath, JSON.stringify({
    version: 1,
    libraryRoot: LIB_ROOT,
    review: { reviewer: 'unit-test', date: '2026-12-30', note: 'synthetic neutral media for track-split controller checks' },
    assets: Object.entries(media).map(([rel, data]) => ({
      path: rel, kind: kinds[rel][0], sha256: sha256(data), logicalName: kinds[rel][1],
      license: { id: 'CC0-1.0', approved: true, origin: 'original-neutral' }
    }))
  }))
  LOCK_PATH = join(SANDBOX, 'lock.json')
  writeFileSync(LOCK_PATH, JSON.stringify(buildLock(manifestPath)))
})

afterAll(() => {
  rmSync(SANDBOX, { recursive: true, force: true })
})

describe('protocol 4 track split', () => {
  it('[U97020] track A runs exactly one model call with no broker and materializes verified supplied assets', () => {
    const r = run('--track', 'A', '--fixture', 'demo', '--out', 'a-demo', '--seconds', '6', '--pack', LOCK_PATH)
    expect(r.status).toBe(0)
    const m = readManifest('a-demo')
    expect(m.protocol).toBe(4)
    expect(m.stop).toBe('submitted')
    expect(m.model_calls).toBe(1)
    expect(m.broker_calls).toBe(0)
    expect(m.calls).toHaveLength(1)
    expect(m.calls[0].role).toBe('orchestrator')
    expect(m.calls.every(c => c.role !== 'assets')).toBe(true)
    expect(m.assets).toHaveLength(4)
    expect(m.assets.every(x => x.source === 'supplied' && x.mock === true)).toBe(true)
    for (const a of m.assets) {
      expect(a.provider).toBeUndefined()
      expect(a.generation).toBeUndefined()
      expect(sha256(readFileSync(join(runDir('a-demo'), 'project', a.file)))).toBe(a.sha256)
    }
    expect(m.config.mode.assetWorkload).toBe('supplied-library')
    expect(m.config.mode.safetyWallSeconds).toBe(6)
    expect(m.config.mode.finalizationReserveSeconds).toBe(0)
    expect(m.config.mode.attempt).toBe(1)
    expect(m.config.mode.reruns).toBe('forbidden')
    expect(m.pack.entries.map(e => e.logicalName).sort()).toEqual(['bay', 'cart-click', 'harbor', 'welcome'])
    expect(m.compatibility.supersedes).toBe(3)
    expect(judgeVerify('a-demo')).toBeTruthy()
  })

  it('[U97021] track A refuses delegation, broker use, a second call and unsafe answers', () => {
    const cases = [['delegateA', 'invalid'], ['escape', 'invalid'], ['overspend', 'overflow'],
      ['wrongorch', 'identity-error'], ['supplied-unknown', 'invalid']]
    for (const [mode, stop] of cases) {
      const name = `a-${mode}`
      const r = run('--track', 'A', '--fixture', mode, '--out', name, '--seconds', '6', '--pack', LOCK_PATH)
      expect(r.status, mode).toBe(1)
      const m = readManifest(name)
      expect(m.stop, mode).toBe(stop)
      expect(m.model_calls, mode).toBe(1) // exactly one attempt, never a retry
      expect(m.broker_calls, mode).toBe(0)
    }
    const broker = run('--track', 'A', '--fixture', 'demo', '--out', 'a-broker', '--seconds', '6', '--broker', IMG, '--pack', LOCK_PATH)
    expect(broker.status).toBe(2)
    expect(existsSync(runDir('a-broker'))).toBe(false)
    const noPack = run('--track', 'A', '--fixture', 'demo', '--out', 'a-nopack', '--seconds', '6')
    expect(noPack.status).not.toBe(0)
    expect(existsSync(runDir('a-nopack'))).toBe(false)
    expect(existsSync(join(SB_RUNS, 'a-delegateA', 'project', 'outside.js'))).toBe(false)
  })

  it('[U97022] track B receives no supplied manifest or files', () => {
    const rejected = run('--track', 'B', '--fixture', 'demo', '--out', 'b-pack', '--seconds', '6', '--pack', LOCK_PATH)
    expect(rejected.status).toBe(2)
    expect(rejected.stderr).toContain('no supplied asset manifest')
    expect(existsSync(runDir('b-pack'))).toBe(false)
    const r = run('--track', 'B', '--fixture', 'demo', '--out', 'b-demo', '--seconds', '6')
    expect(r.status).toBe(0)
    const m = readManifest('b-demo')
    expect(m.pack).toBeNull()
    expect(m.config.mode.suppliedAssets).toBe(false)
    expect(m.config.mode.assetWorkload).toBe('generated-broker')
    expect(m.assets).toHaveLength(6)
    expect(m.assets.every(x => x.source === 'broker' && x.mock === true)).toBe(true)
    // The fixed double asserts track B never sees supplied_assets metadata.
    expect(judgeVerify('b-demo')).toBeTruthy()
  })

  it('[U97023] track B keeps the bounded orchestration, grouped batches and receipt rules', () => {
    const m = demoB()
    expect(m.model_calls).toBe(4)
    expect(m.broker_calls).toBe(5)
    expect(m.calls.filter(c => c.role === 'assets').map(c => c.count)).toEqual([2, 1, 1, 1, 1])
    expect(m.totals).toEqual({ input: 400, output: 160, reasoning: 20, total: 560 })
    const conflict = run('--track', 'B', '--fixture', 'conflict', '--out', 'b-conflict', '--seconds', '6')
    expect(conflict.status).toBe(0)
    expect(readFileSync(join(runDir('b-conflict'), 'project/same.txt'), 'utf8')).toBe('one')
    const bad = run('--track', 'B', '--fixture', 'badasset', '--out', 'b-badasset', '--seconds', '6')
    expect(bad.status).toBe(0)
    const mb = readManifest('b-badasset')
    expect(mb.assets).toEqual([])
    expect(mb.calls.filter(c => c.role === 'assets').every(c => c.status === 'invalid')).toBe(true)
  })

  it('[U97024] mode labels separate the asset workloads and mark conditions not identical', () => {
    const a = run('--track', 'A', '--fixture', 'demo', '--out', 'a-labels', '--seconds', '6', '--pack', LOCK_PATH)
    expect(a.status).toBe(0)
    const ma = readManifest('a-labels')
    const mb = demoB()
    expect(ma.config.mode.assetWorkload).toBe('supplied-library')
    expect(mb.config.mode.assetWorkload).toBe('generated-broker')
    expect(ma.config.mode.mediaGenerator).toBe('absent')
    expect(mb.config.mode.mediaGenerator).toBe('broker')
    expect(ma.config.mode.delegation).toBe('none')
    expect(mb.config.mode.delegation).toBe('bounded-same-model')
    expect(ma.config.mode.feedback).toBe('none')
    expect(mb.config.mode.feedback).toBe('task-receipts-only')
    for (const m of [ma, mb]) {
      expect(m.config.mode.competitiveConditions).toBe('not-identical')
      expect(m.config.mode.reruns).toBe('forbidden')
    }
    expect(ma.config.mode.safetyWallSeconds).toBe(ma.config.seconds)
    expect(mb.config.mode.safetyWallSeconds).toBeNull()
    const qa = readQuality('a-labels')
    expect(qa.mode).toEqual(ma.config.mode)
    expect(qa.track).toBe('A')
  })

  it('[U97025] deadlines stay fixed, monotonic and shared across every call', () => {
    const slow = run('--track', 'A', '--fixture', 'slow', '--out', 'a-slow', '--seconds', '1', '--pack', LOCK_PATH)
    expect(slow.status).toBe(1)
    const m = readManifest('a-slow')
    expect(m.stop).toBe('timeout')
    expect(m.elapsed_seconds).toBeLessThan(3)
    expect(m.calls.every(c => c.status === 'timeout')).toBe(true)
    expect(Object.keys(m.files)).toHaveLength(0)
    const mb = demoB()
    expect(mb.deadline_ms - mb.utc_ms).toBe(6000)
    expect(mb.calls.every(c => c.deadline_ms === mb.deadline_ms)).toBe(true)
    expect(mb.calls.every(c => c.start_ms >= 0 && c.start_ms < 6000)).toBe(true)
    const _slowBroker = run('--track', 'B', '--fixture', 'slowbroker', '--out', 'b-slowbroker', '--seconds', '2')
    expect(readManifest('b-slowbroker').stop).toBe('timeout')
    const _slowAgent = run('--track', 'B', '--fixture', 'slowagent', '--out', 'b-slowagent', '--seconds', '2')
    const ma = readManifest('b-slowagent')
    expect(ma.stop).toBe('timeout')
    expect(ma.calls.filter(c => c.role === 'delegate').every(c => c.status === 'timeout')).toBe(true)
  })

  it('[U97026] track B reserves the final integration window and rejects late media atomically', () => {
    const r1 = run('--track', 'B', '--fixture', 'reserve', '--out', 'b-reserve', '--seconds', '6', '--finalization-reserve-seconds', '5')
    expect(r1.status).toBe(0)
    const m1 = readManifest('b-reserve')
    expect(m1.model_calls).toBe(3)
    expect(m1.broker_calls).toBe(0)
    expect(m1.calls.map(c => c.phase)).toEqual(['work', 'work', 'finalize'])
    expect(m1.calls.map(c => c.status)).toEqual(['ok', 'timeout', 'ok'])
    expect(readFileSync(join(runDir('b-reserve'), 'project/note.txt'), 'utf8')).toBe('finalized without new work')
    const r2 = run('--track', 'B', '--fixture', 'reserve-reject', '--out', 'b-reserve-reject', '--seconds', '6', '--finalization-reserve-seconds', '5')
    expect(r2.status).toBe(0)
    const m2 = readManifest('b-reserve-reject')
    expect(m2.model_calls).toBe(4)
    expect(m2.calls.map(c => c.phase)).toEqual(['work', 'work', 'finalize', 'finalize'])
    expect(m2.calls.map(c => c.status)).toEqual(['ok', 'timeout', 'invalid', 'ok'])
    expect(m2.files['bad.txt']).toBeUndefined()
    expect(m2.files['index.html']).toBeDefined()
    expect(m2.assets).toEqual([])
  })

  it('[U97027] the judge rejects protocol mismatches, forged hashes, unsafe paths and mixed provenance', () => {
    const base = run('--track', 'A', '--fixture', 'demo', '--out', 'a-judge', '--seconds', '6', '--pack', LOCK_PATH)
    expect(base.status).toBe(0)
    expect(() => judgeVerify('a-judge')).not.toThrow()
    const mutate = name => {
      const dir = join(SANDBOX, `tamper-${name}`)
      // Reset first: a previous mutation may leave symlinks whose targets
      // (library files) cpSync would otherwise overwrite through.
      rmSync(dir, { recursive: true, force: true })
      cpSync(runDir(name), dir, { recursive: true })
      return dir
    }
    const requireJudge = createRequire(join(SB_BENCH, 'v4/judge/', 'x.cjs'))
    const { verify } = requireJudge(join(SB_BENCH, 'v4/judge/browser.cjs'))
    // Tampered project bytes.
    let dir = mutate('a-judge')
    writeFileSync(join(dir, 'project/main.js'), 'tamper')
    expect(() => verify(dir)).toThrow()
    // Protocol 3 manifest.
    dir = mutate('a-judge')
    let meta = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    meta.protocol = 3
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(meta))
    expect(() => verify(dir)).toThrow(/protocol 4/)
    // Traversal entry.
    dir = mutate('a-judge')
    meta = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    meta.files['../evil.js'] = 'a'.repeat(64)
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(meta))
    expect(() => verify(dir)).toThrow()
    // Symlinked project file.
    dir = mutate('a-judge')
    rmSync(join(dir, 'project/style.css'))
    symlinkSync(join(LIB_ROOT, 'town/harbor.webp'), join(dir, 'project/style.css'))
    expect(() => verify(dir)).toThrow()
    // Forged asset digest.
    dir = mutate('a-judge')
    meta = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    meta.assets[0].sha256 = '0'.repeat(64)
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(meta))
    expect(() => verify(dir)).toThrow()
    // Mixed provenance: a supplied receipt pretending to be broker-generated.
    dir = mutate('a-judge')
    meta = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    meta.assets[0].source = 'broker'
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(meta))
    expect(() => verify(dir)).toThrow()
    // Track B manifest carrying supplied receipts.
    demoB()
    const bDir = mutate('b-demo')
    meta = JSON.parse(readFileSync(join(bDir, 'manifest.json'), 'utf8'))
    meta.assets[0].source = 'supplied'
    writeFileSync(join(bDir, 'manifest.json'), JSON.stringify(meta))
    expect(() => verify(bDir)).toThrow()
  })

  it('[U97028] telemetry stays separate from the score and carries no private data', () => {
    const r = run('--track', 'A', '--fixture', 'issues', '--out', 'a-issues', '--seconds', '6', '--pack', LOCK_PATH)
    expect(r.status, `stderr=${r.stderr} stdout=${r.stdout}`).toBe(0)
    const dir = runDir('a-issues')
    const events = readFileSync(join(dir, 'events.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    const issues = events.filter(e => e.type === 'issue')
    const quarantined = events.filter(e => e.type === 'issue-quarantined')
    expect(issues).toHaveLength(1)
    expect(issues[0].event.specId).toBe('TASK-3')
    expect(issues[0].event.category).toBe('ambiguity')
    expect(quarantined).toHaveLength(1)
    expect(quarantined[0].reason).toBe('redaction')
    const q = readQuality('a-issues')
    expect(q.issues).toEqual({ accepted: 1, quarantined: 1 })
    expect(q.calls.total).toBe(1)
    expect(q.tokens.missing.cached_input).toBe(1)
    expect(q.timing).toHaveProperty('waitMs')
    expect(q.timing).toHaveProperty('integrationMs')
    expect(q.coverage.assetsMaterialized).toBe(4)
    // Private data exclusion: the secret canary and the quarantined note never
    // appear in any artifact; the accepted public issue stays out of the manifest.
    const manifestRaw = readFileSync(join(dir, 'manifest.json'), 'utf8')
    const eventsRaw = readFileSync(join(dir, 'events.jsonl'), 'utf8')
    for (const file of listRunFiles('a-issues')) {
      const content = readFileSync(file).toString('utf8')
      expect(content).not.toContain('secret-canary')
      expect(content).not.toContain('sk-ABCDEFG')
      expect(content).not.toContain('connector failed')
    }
    expect(manifestRaw).not.toContain('tile palette')
    expect(manifestRaw).not.toContain('Build an original playable')
    expect(eventsRaw).not.toContain('Build an original playable')
    expect(eventsRaw).toContain('TASK-3') // the accepted public event is recorded
    // Score separation: the judge verifies without any telemetry files.
    rmSync(join(dir, 'quality.json'))
    rmSync(join(dir, 'events.jsonl'))
    expect(() => judgeVerify('a-issues')).not.toThrow()
  })

  it('[U97031] malformed diagnostic metadata cannot invalidate the scored answer', () => {
    const r = run('--track', 'A', '--fixture', 'issues-malformed', '--out', 'a-malformed-issue', '--seconds', '6', '--pack', LOCK_PATH)
    expect(r.status).toBe(0)
    const m = readManifest('a-malformed-issue')
    expect(m.stop).toBe('submitted')
    expect(m.model_calls).toBe(1)
    expect(m.files['index.html']).toBeTruthy()
    expect(readQuality('a-malformed-issue').issues.quarantined).toBe(1)
    expect(judgeVerify('a-malformed-issue')).toBeTruthy()
  })

  it('[U97032] real mode cannot start until the dedicated relay is qualified', () => {
    const r = run('--track', 'A', '--out', 'a-real-blocked', '--seconds', '60', '--pack', LOCK_PATH,
      '--worker', IMG, '--model', 'Qwen4', '--quant', 'Q4', '--engine', 'local', '--hardware', 'test')
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('dedicated isolated VM relay')
    expect(existsSync(runDir('a-real-blocked'))).toBe(false)
  })

  it('[U97029] run names are never reused and every attempt is recorded as first and only', () => {
    const first = run('--track', 'A', '--fixture', 'demo', '--out', 'a-rerun', '--seconds', '6', '--pack', LOCK_PATH)
    expect(first.status, `stderr=${first.stderr} stdout=${first.stdout}`).toBe(0)
    const second = run('--track', 'A', '--fixture', 'demo', '--out', 'a-rerun', '--seconds', '6', '--pack', LOCK_PATH)
    expect(second.status).not.toBe(0)
    const m = readManifest('a-rerun')
    expect(m.config.mode.attempt).toBe(1)
    expect(m.config.mode.reruns).toBe('forbidden')
    expect(m.stop).toBe('submitted')
  })

  it('[U97030] distribution bundles are deterministic, disjoint and match the committed sums', () => {
    const dist1 = join(SANDBOX, 'pkg1')
    const dist2 = join(SANDBOX, 'pkg2')
    const build1 = spawnSync(process.execPath, [join(REPO, 'benchmark/v4/package_v4.mjs'), dist1], { encoding: 'utf8', timeout: 25000 })
    const build2 = spawnSync(process.execPath, [join(REPO, 'benchmark/v4/package_v4.mjs'), dist2], { encoding: 'utf8', timeout: 25000 })
    expect(build1.status).toBe(0)
    expect(build2.status).toBe(0)
    for (const name of ['controller-v4.tar', 'judge-v4.tar']) {
      const a = readFileSync(join(dist1, name))
      const b = readFileSync(join(dist2, name))
      expect(sha256(a)).toBe(sha256(b))
      const sums = readFileSync(join(REPO, 'benchmark/v4/SHA256SUMS'), 'utf8').trim().split('\n')
      const line = sums.find(s => s.endsWith(`  ${name}`))
      expect(line).toBeDefined()
      expect(line.split('  ')[0]).toBe(sha256(a))
    }
    const listing = spawnSync('tar', ['-tf', join(dist1, 'controller-v4.tar')], { encoding: 'utf8' })
    const entries = listing.stdout.trim().split('\n')
    expect(entries.some(e => e.includes('judge'))).toBe(false)
    expect(entries.some(e => e.includes('fixtures'))).toBe(false)
    expect(entries.some(e => e.includes('runs/'))).toBe(false)
    expect(entries).toContain('v4/run.mjs')
    expect(entries).toContain('v4/input/worker-v4.md')
    const judgeListing = spawnSync('tar', ['-tf', join(dist1, 'judge-v4.tar')], { encoding: 'utf8' })
    expect(judgeListing.stdout.trim().split('\n').sort()).toEqual(['v4/inputs.json', 'v4/judge/browser.cjs'])
    // Extracted members match the checkout bytes.
    const extract = join(SANDBOX, 'extract')
    mkdirSync(extract)
    expect(spawnSync('tar', ['-xf', join(dist1, 'controller-v4.tar'), '-C', extract], { encoding: 'utf8' }).status).toBe(0)
    expect(readFileSync(join(extract, 'v4/run.mjs'), 'utf8')).toBe(readFileSync(join(REPO, 'benchmark/v4/run.mjs'), 'utf8'))
  })
})

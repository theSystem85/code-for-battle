/* global Buffer, console, performance, process */
/**
 * Trusted Civic Harbor controller, protocol 4 (track split). Never evaluates
 * generated code.
 *
 * Track A: one single model response, a read-only reviewed supplied asset
 * library (metadata in the prompt, verified bytes materialized by the host),
 * no broker, no delegation, no feedback loop and no media generator. The
 * deadline is an explicitly recorded safety wall, not a competitive limit.
 *
 * Track B: the frozen protocol 3 orchestration (bounded same-model delegates,
 * grouped broker asset batches) over a 3600-second budget with a 600-second
 * finalization reserve. Track B receives no supplied manifest or files.
 *
 * Both tracks share the same judge categories. The manifests and quality
 * telemetry label the different asset workloads and mark the competitive
 * conditions as not identical. Telemetry never feeds the score.
 */
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, lstatSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as os from 'node:os'

import { batches, canonicalJson, receipt, sha256, validate, MAX_MEDIA } from './assets.mjs'
import { buildQuality, EventLog, modeLabels, validateIssues } from './telemetry.mjs'
import { materialize, verifyLock, PackError, KINDS } from './pack.mjs'
import { invoke, InvokeTimeout, InvokeOverflow, InvokeEngine, InvokeInvalid } from './runtime.mjs'

export const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = dirname(HERE)
export const PROJECT_LIMIT = 2 * 1024 * 1024
export const MAX_JOBS = 16
export const FIXTURE_MODES = ['demo', 'slow', 'slowagent', 'slowbroker', 'wrong', 'wrongorch', 'escape', 'conflict',
  'badasset', 'delegateA', 'overspend', 'reserve', 'reserve-reject', 'issues', 'issues-malformed', 'supplied-unknown']

export class IdentityError extends Error {}
export class TimeoutError extends Error {}
export class OverflowError extends Error {}
export class ArgumentError extends Error {}

export function runDirectory(root, label) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/.test(label)) throw new Error('use a fresh run name, not a path')
  const runs = join(root, 'runs')
  mkdirSync(runs, { mode: 0o700, recursive: true })
  if (lstatSync(runs).isSymbolicLink()) throw new Error('unsafe runs directory')
  if (realpathSync(runs) !== join(realpathSync(root), 'runs')) throw new Error('unsafe runs directory')
  const out = join(runs, label)
  mkdirSync(out, { mode: 0o700 }) // fails when the name exists: no reruns under one name
  return out
}

const INPUT_PATHS = {
  'task.md': ['..', 'v3', 'input', 'task.md'],
  'assets.schema.json': ['..', 'v3', 'input', 'assets.schema.json'],
  'worker-v4.md': ['input', 'worker-v4.md'],
  'supplied.schema.json': ['input', 'supplied.schema.json']
}

export function frozen() {
  const sources = {}
  const lock = {}
  for (const [name, parts] of Object.entries(INPUT_PATHS)) {
    const path = resolve(HERE, ...parts)
    if (resolve(path) !== path) throw new Error('input path')
    const raw = readFileSync(path)
    sources[name] = raw.toString('utf8')
    lock[name] = sha256(raw)
  }
  const expected = JSON.parse(readFileSync(resolve(HERE, 'inputs.json'), 'utf8'))
  const expectedKeys = Object.keys(expected)
  if (expectedKeys.length !== Object.keys(lock).length || expectedKeys.some(k => expected[k] !== lock[k])) {
    throw new Error('input hash mismatch')
  }
  return [sources, lock]
}

export function textFiles(patch, existing) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) throw new TypeError('patch')
  const merged = { ...existing, ...patch }
  if (Object.keys(merged).length > 128) throw new TypeError('file count')
  const seen = new Set()
  let bytes = 0
  for (const [name, data] of Object.entries(merged)) {
    const parts = name.split('/')
    if (name.length > 180 || typeof data !== 'string' || parts[0].toLowerCase() === 'assets'
        || !/\.(html|css|m?js|json|md|txt)$/.test(name)
        || !parts.every(p => /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(p))
        || seen.has(name.toLowerCase())) throw new TypeError('file fields')
    seen.add(name.toLowerCase())
    bytes += Buffer.byteLength(data)
  }
  for (const n of seen) {
    const parts = n.split('/')
    for (let i = 1; i < parts.length; i++) if (seen.has(parts.slice(0, i).join('/'))) throw new TypeError('file nesting')
  }
  if (bytes > PROJECT_LIMIT) throw new TypeError('project size')
  return merged
}

export function validateSupplied(requests, lock) {
  if (!Array.isArray(requests) || requests.length > MAX_JOBS) throw new TypeError('supplied count')
  const ids = new Set()
  const byName = new Map(lock.assets.map(a => [a.logicalName, a]))
  return requests.map(r => {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) throw new TypeError('supplied entry')
    const keys = Object.keys(r)
    if (keys.length !== 3 || !['id', 'kind', 'logicalName'].every(k => keys.includes(k))) throw new TypeError('supplied keys')
    if (typeof r.id !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(r.id) || ids.has(r.id)) throw new TypeError('supplied id')
    if (!KINDS.includes(r.kind)) throw new TypeError('supplied kind')
    const entry = byName.get(r.logicalName)
    if (!entry || entry.kind !== r.kind) throw new TypeError('supplied library reference')
    ids.add(r.id)
    return { id: r.id, kind: r.kind, logicalName: r.logicalName }
  })
}

function timingFields(endMono, deadlineMs, nowMono, reserveMs, role, track) {
  const remaining = Math.max(0, Math.floor(endMono - nowMono))
  const finalizing = track === 'B' && remaining <= reserveMs
  const limit = track !== 'B' || (finalizing && role === 'orchestrator') ? remaining : Math.max(0, remaining - reserveMs)
  return {
    current_utc_ms: Date.now(),
    deadline_ms: deadlineMs,
    remaining_ms: remaining,
    finalization_reserve_ms: track === 'B' ? reserveMs : 0,
    phase: finalizing ? 'finalize' : 'work',
    work_limit_ms: limit
  }
}

function loadPack(a) {
  if (!a.pack) throw new PackError('track A requires --pack (reviewed supplied library lock)')
  const path = resolve(a.pack)
  const st = lstatSync(path)
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1) throw new PackError('pack: not a regular file')
  if (st.size > 1024 * 1024) throw new PackError('pack: too large')
  const raw = readFileSync(path)
  const lock = verifyLock(JSON.parse(raw.toString('utf8')))
  return { lock, sha: sha256(raw) }
}

export class Trial {
  constructor(a) {
    this.a = a
    ;[this.inputs, this.lock] = frozen()
    if (a.track === 'A') {
      const pack = loadPack(a)
      this.packLock = pack.lock
      this.packSha = pack.sha
    }
    this.out = runDirectory(ROOT, a.out)
    this.files = {}
    this.media = {}
    this.jobs = []
    this.calls = []
    this.pending = []
    this.feedback = []
    this.issues = { accepted: 0, quarantined: 0 }
    this.startMono = performance.now()
    this.utc = Date.now()
    this.endMono = this.startMono + a.seconds * 1000
    this.deadlineMs = this.utc + a.seconds * 1000
    this.runNonce = randomBytes(16).toString('hex')
    this.reserveMs = a.track === 'B' ? a.finalizationReserveSeconds * 1000 : 0
    this.events = new EventLog(this.out)
    this.inputTexts = (a.track === 'A'
      ? [this.inputs['task.md'], this.inputs['worker-v4.md'], this.inputs['supplied.schema.json']]
      : [this.inputs['task.md'], this.inputs['worker-v4.md'], this.inputs['assets.schema.json']])
  }

  sentInputs() {
    if (this.a.track === 'A') {
      return { 'task.md': this.inputs['task.md'], 'worker-v4.md': this.inputs['worker-v4.md'], 'supplied.schema.json': this.inputs['supplied.schema.json'] }
    }
    return { 'task.md': this.inputs['task.md'], 'worker-v4.md': this.inputs['worker-v4.md'], 'assets.schema.json': this.inputs['assets.schema.json'] }
  }

  async call(role, payload) {
    const start = performance.now()
    const broker = role === 'assets'
    const a = this.a
    const log = { role, start_ms: Math.round(start - this.startMono), deadline_ms: this.deadlineMs, status: 'failed', usage: {} }
    if (start >= this.endMono) {
      this.events.event('call', { role, phase: null, status: 'timeout', elapsed_ms: 0, usage_known: [] })
      return [null, 'timeout']
    }
    const fields = timingFields(this.endMono, this.deadlineMs, start, this.reserveMs, role, a.track)
    if (fields.work_limit_ms <= 0) {
      log.status = 'reserve'
      this.events.event('call', { role, phase: fields.phase, status: 'reserve', elapsed_ms: 0, usage_known: [] })
      return [null, 'reserve']
    }
    this.calls.push(log)
    const req = { protocol: 4, role, track: a.track, run_nonce: this.runNonce, ...fields, ...payload }
    log.phase = fields.phase
    log.remaining_ms = fields.remaining_ms
    log.work_limit_ms = fields.work_limit_ms
    if (!broker) {
      const sent = this.sentInputs()
      req.model = a.model
      req.inputs = sent
      req.input_hashes = Object.fromEntries(Object.keys(sent).map(k => [k, this.lock[k]]))
      req.project = this.files
      req.max_output_tokens = a.tokens
      req.max_response_bytes = a.bytes
      req.asset_receipts = Object.values(this.media).map(m => m.meta)
      if (a.track === 'A') {
        // Pre-declared supplied library: metadata only, never bytes or paths.
        req.supplied_assets = this.packLock.assets.map(e => ({
          logicalName: e.logicalName, kind: e.kind, bytes: e.bytes, sha256: e.sha256, licenseId: e.licenseId
        }))
      }
      log.model = a.model
    } else {
      log.kind = payload.batch[0].kind
      log.count = payload.batch.length
    }
    try {
      const cap = broker ? Math.floor((MAX_MEDIA * payload.batch.length * 4) / 3) + 65536 : a.bytes
      let reply = await invoke(req, broker ? a.broker : a.worker, a.fixture, this.endMono, cap,
        Math.min(this.endMono, start + fields.work_limit_ms))
      if (!broker) {
        const usage = reply.usage
        if (usage === null || typeof usage !== 'object' || Array.isArray(usage)) throw new TypeError('usage')
        for (const k of ['input', 'output', 'reasoning', 'cached_input', 'total']) {
          if (k in usage) {
            if (!Number.isInteger(usage[k]) || usage[k] < 0) throw new TypeError('usage counter')
            log.usage[k] = usage[k]
          }
        }
        if (reply.model !== a.model || !Number.isInteger(reply.calls) || reply.calls !== 1) {
          log.status = 'identity-error'
          this.events.event('call', { role, phase: log.phase, status: 'identity-error', elapsed_ms: Math.round(performance.now() - start), usage_known: Object.keys(log.usage) })
          throw new IdentityError()
        }
        if ((usage.output ?? 0) > a.tokens) throw new OverflowError()
        const answer = reply.answer
        if (answer === null || typeof answer !== 'object' || Array.isArray(answer)) throw new TypeError('answer')
        const issueResult = validateIssues(answer.issues, this.inputTexts)
        if (issueResult.structural) {
          this.issues.quarantined++
          this.events.event('issue-quarantined', { role, track: a.track, reason: 'structure' })
        }
        for (const event of issueResult.accepted) {
          this.issues.accepted++
          this.events.event('issue', { role, track: a.track, event })
        }
        for (const q of issueResult.quarantined) {
          this.issues.quarantined++
          this.events.event('issue-quarantined', { role, track: a.track, reason: q.reason })
        }
        reply = answer
      }
      log.status = 'ok'
      this.events.event('call', { role, phase: log.phase, status: 'ok', elapsed_ms: Math.round(performance.now() - start), usage_known: Object.keys(log.usage) })
      return [reply, 'ok']
    } catch (err) {
      if (err instanceof IdentityError) throw err // status already recorded; the whole run is invalidated
      const elapsed = Math.round(performance.now() - start)
      if (err instanceof InvokeTimeout) {
        log.status = 'timeout'
        this.events.event('call', { role, phase: log.phase, status: 'timeout', elapsed_ms: elapsed, usage_known: Object.keys(log.usage) })
        if (log.phase === 'work' && a.track === 'B' && this.reserveMs > 0 && performance.now() < this.endMono) {
          return [null, 'reserve']
        }
        return [null, 'timeout']
      }
      if (err instanceof OverflowError || err instanceof InvokeOverflow) log.status = 'overflow'
      else if (err instanceof InvokeEngine) log.status = 'engine-error'
      else if (err instanceof InvokeInvalid || err instanceof TypeError || err instanceof SyntaxError || err instanceof RangeError) log.status = 'invalid'
      else log.status = 'invalid'
      this.events.event('call', { role, phase: log.phase, status: log.status, elapsed_ms: elapsed, usage_known: Object.keys(log.usage) })
      return [null, log.status]
    } finally {
      log.elapsed_ms = Math.round(performance.now() - start)
    }
  }

  turnValidation(answer, child) {
    if (answer === null || typeof answer !== 'object' || Array.isArray(answer)) throw new TypeError('answer')
    const allowed = new Set(['files', 'assets', 'feedback', 'delegates', 'final', 'issues'])
    for (const k of Object.keys(answer)) if (!allowed.has(k)) throw new TypeError('answer keys')
    const patch = answer.files ?? {}
    const delegates = answer.delegates ?? []
    const feedback = answer.feedback ?? ''
    const final = answer.final ?? false
    if (typeof final !== 'boolean' || !Array.isArray(delegates) || typeof feedback !== 'string' || feedback.length > 2000
        || (delegates.length > 0 && (child || final))
        || delegates.some(x => typeof x !== 'string' || x.length < 1 || x.length > 2000)) throw new TypeError('answer fields')
    const assets = answer.assets ?? []
    let normalized
    if (this.a.track === 'A') normalized = validateSupplied(assets, this.packLock)
    else { validate(assets, this.jobs); normalized = assets }
    const files = textFiles(patch, this.files)
    return [files, feedback, delegates, final, normalized]
  }

  accept(answer, child = false) {
    const [files, note, delegates, final, assets] = this.turnValidation(answer, child)
    if (performance.now() >= this.endMono) throw new TimeoutError()
    this.files = files
    if (this.a.track === 'A') this.jobs = assets
    else {
      this.pending.push(...assets)
      this.jobs.push(...assets)
    }
    return [note, delegates, final]
  }

  inReserve() {
    return this.a.track === 'B' && this.endMono - performance.now() <= this.reserveMs
  }

  async group(tasks) {
    // Each wave sees one immutable snapshot. Merge in issue order.
    const taken = new Set()
    for (let i = 0; i < tasks.length; i += this.a.parallel) {
      if (performance.now() >= this.endMono) throw new TimeoutError()
      const wave = tasks.slice(i, i + this.a.parallel)
      if (this.inReserve()) {
        for (const task of tasks.slice(i)) {
          this.feedback.push({ task, status: 'reserve', note: 'Final integration reserve: new delegation refused.' })
        }
        return
      }
      const replies = await Promise.all(wave.map(task => this.call('delegate', { task })))
      for (let j = 0; j < wave.length; j++) {
        const task = wave[j]
        const [answer, status0] = replies[j]
        let status = status0
        let note = ''
        if (status === 'ok') {
          try {
            const names = new Set(Object.keys(answer.files ?? {}))
            if ([...names].some(n => taken.has(n))) status = 'conflict'
            else {
              const accepted = this.accept(answer, true)
              note = accepted[0]
              names.forEach(n => taken.add(n))
            }
          } catch {
            status = 'invalid'
          }
        }
        this.feedback.push({ task, status, note })
        if (status === 'timeout') throw new TimeoutError()
      }
    }
  }

  async assetsPhase() {
    const groups = batches(this.pending, this.a.units)
    if (groups.length === 0) return
    // All groups form one exact ordered plan; the adapter knows the complete immutable handoff.
    const planHash = sha256(Buffer.from(canonicalJson(groups), 'utf8'))
    for (let index = 0; index < groups.length; index++) {
      const batch = groups[index]
      if (this.inReserve()) {
        for (const pending of groups.slice(index)) {
          this.feedback.push({ asset_ids: pending.map(r => r.id), status: 'reserve' })
        }
        break
      }
      const [response, status0] = await this.call('assets', {
        batch, units: this.a.units, asset_plan: groups, asset_plan_sha256: planHash,
        asset_batch_index: index, asset_batch_count: groups.length
      })
      let status = status0
      if (status === 'ok') {
        try {
          const outputs = receipt(batch, response, Boolean(this.a.fixture))
          if (performance.now() >= this.endMono) throw new TimeoutError()
          for (const { meta, data } of outputs) {
            this.media[meta.file] = { meta, data }
            this.events.event('asset', { id: meta.id, kind: meta.kind, source: 'broker', status: 'ok', mock: meta.mock })
          }
        } catch (err) {
          if (err instanceof TimeoutError) throw err
          status = 'invalid'
          this.calls[this.calls.length - 1].status = 'invalid'
          this.events.event('reject', { stage: 'receipt' })
        }
      }
      if (status === 'timeout') throw new TimeoutError()
      this.feedback.push({ asset_ids: batch.map(r => r.id), status })
    }
    this.pending.length = 0
  }

  async runA() {
    const [answer, status] = await this.call('orchestrator', { feedback: [] })
    if (status !== 'ok') return status
    if (Array.isArray(answer.delegates) && answer.delegates.length > 0) {
      this.events.event('reject', { stage: 'answer', reason: 'delegates-on-track-a' })
      return 'invalid'
    }
    try {
      this.accept(answer)
    } catch {
      this.events.event('reject', { stage: 'answer' })
      return 'invalid'
    }
    return 'submitted'
  }

  async runB() {
    let finalizationRejections = 0
    while (performance.now() < this.endMono) {
      const [answer, status] = await this.call('orchestrator', { feedback: this.feedback })
      if (status === 'reserve') {
        this.feedback.push({ status: 'reserve', scope: 'orchestrator', note: 'Work cutoff reached; preserve last accepted project. Finalization only.' })
        continue
      }
      if (status !== 'ok') return status
      this.feedback = []
      // Finalization is an integration-only phase. Reject the entire answer
      // before any files, pending assets or delegation requests can mutate state.
      if (this.inReserve() && (Array.isArray(answer.assets) && answer.assets.length > 0
          || Array.isArray(answer.delegates) && answer.delegates.length > 0)) {
        finalizationRejections++
        this.calls[this.calls.length - 1].status = 'invalid'
        this.events.event('reject', { stage: 'finalization', reason: 'new-media-or-delegates' })
        this.feedback.push({ status: 'finalization-rejected', note: 'Entire answer rejected: submit only final integration patches, no new media or delegates.' })
        if (finalizationRejections >= 2) return 'invalid'
        continue
      }
      let tasks
      let final
      try {
        [, tasks, final] = this.accept(answer)
      } catch {
        return 'invalid'
      }
      if (tasks.length > 0) await this.group(tasks)
      await this.assetsPhase()
      if (final) return 'submitted'
    }
    return 'timeout'
  }

  async run() {
    return this.a.track === 'A' ? this.runA() : this.runB()
  }

  materializeSupplied() {
    const outputs = []
    for (const job of this.jobs) {
      const { data, meta } = materialize(this.packLock, job)
      meta.mock = Boolean(this.a.fixture)
      this.media[meta.file] = { meta, data }
      outputs.push(meta)
      this.events.event('asset', { id: job.id, kind: job.kind, source: 'supplied', status: 'ok', mock: meta.mock })
    }
    return outputs
  }

  finish(stop) {
    const a = this.a
    const elapsed = performance.now() - this.startMono
    let suppliedRecords = []
    if (a.track === 'A' && stop !== 'pack-error') {
      try {
        suppliedRecords = this.materializeSupplied()
      } catch (err) {
        if (!(err instanceof PackError)) throw err
        stop = 'pack-error'
        this.events.event('reject', { stage: 'materialize', reason: 'verification-failed' })
      }
    }
    const mediaRecords = Object.values(this.media).map(m => m.meta)
    const files = { ...this.files }
    const hashes = {}
    if (stop !== 'pack-error') {
      const project = join(this.out, 'project')
      mkdirSync(project)
      for (const name of [...Object.keys(files), ...Object.keys(this.media)].sort()) {
        const data = name in files ? Buffer.from(files[name], 'utf8') : this.media[name].data
        const path = join(project, name)
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, data)
        hashes[name] = sha256(data)
      }
    }
    // Exact prompts belong only in this private, ignored artifact.
    const jobs = Buffer.from(JSON.stringify(this.jobs, null, 2) + '\n')
    writeFileSync(join(this.out, 'requests.json'), jobs)
    const turns = this.calls.filter(c => c.role !== 'assets')
    const tokenKeys = ['input', 'output', 'reasoning', 'cached_input', 'total']
    const config = {
      track: a.track,
      fixture: a.fixture || null,
      model: a.model,
      quant: a.quant || null,
      hardware: a.hardware || null,
      engine: a.engine || null,
      worker: a.worker || null,
      broker: a.broker || null,
      seconds: a.seconds,
      parallel: a.parallel,
      units: a.units,
      tokens: a.tokens,
      bytes: a.bytes,
      finalizationReserveSeconds: a.track === 'A' ? 0 : a.finalizationReserveSeconds,
      mode: modeLabels(a.track, a)
    }
    const controllerFiles = ['run.mjs', 'runtime.mjs', 'assets.mjs', 'pack.mjs', 'telemetry.mjs']
    const meta = {
      protocol: 4,
      baseline: readFileSync(join(ROOT, 'baseline.txt'), 'utf8').trim(),
      compatibility: {
        protocol: 4,
        supersedes: 3,
        reusedV3Inputs: { 'task.md': this.lock['task.md'], 'assets.schema.json': this.lock['assets.schema.json'] },
        tiers: { v2: 'benchmark/SPEC.md', v3: 'benchmark/v3/PROTOCOL.md' },
        note: 'Protocol 4 manifests are rejected by the v3 judge; v2/v3 remain independently versioned inputs.'
      },
      inputs: this.lock,
      pack: a.track === 'A'
        ? {
            lockSha256: this.packSha,
            reviewSha256: sha256(Buffer.from(JSON.stringify(this.packLock.review))),
            entries: this.packLock.assets.map(e => ({
              logicalName: e.logicalName, kind: e.kind, sha256: e.sha256, bytes: e.bytes,
              licenseId: e.licenseId, licenseOrigin: e.licenseOrigin
            }))
          }
        : null,
      judge: { file: 'v4/judge/browser.cjs', sha256: sha256(readFileSync(resolve(HERE, 'judge/browser.cjs'))) },
      controller: Object.fromEntries(controllerFiles.map(name => [name, sha256(readFileSync(resolve(HERE, name)))])),
      config,
      host: `${process.platform}-${process.arch} ${os.version()}`,
      utc_ms: this.utc,
      deadline_ms: this.deadlineMs,
      elapsed_seconds: elapsed / 1000,
      stop,
      files: hashes,
      requests_sha256: sha256(jobs),
      assets: mediaRecords,
      calls: this.calls,
      model_calls: turns.length,
      broker_calls: this.calls.length - turns.length,
      totals: Object.fromEntries(tokenKeys.filter(k => turns.some(c => k in c.usage)).map(k => [k, turns.reduce((s, c) => s + (c.usage[k] ?? 0), 0)])),
      missing: Object.fromEntries(tokenKeys.map(k => [k, turns.filter(c => !(k in c.usage)).length]))
    }
    writeFileSync(join(this.out, 'manifest.json'), JSON.stringify(meta, null, 2) + '\n')
    const quality = buildQuality({
      track: a.track,
      config,
      calls: this.calls,
      files,
      media: mediaRecords,
      jobs: this.jobs,
      materialized: a.track === 'A' ? suppliedRecords : mediaRecords.filter(m => m.source === 'broker'),
      startMono: this.startMono,
      endMono: performance.now(),
      deadlineMs: this.deadlineMs,
      reserveMs: this.reserveMs,
      issues: this.issues,
      stop
    })
    writeFileSync(join(this.out, 'quality.json'), JSON.stringify(quality, null, 2) + '\n')
    this.events.event('run-end', { stop, elapsed_ms: Math.round(elapsed), model_calls: turns.length, broker_calls: this.calls.length - turns.length })
    this.events.close()
    console.log(stop, turns.length, 'model turns,', this.calls.length - turns.length, 'broker batches')
    return stop !== 'pack-error' && ['submitted', 'timeout'].includes(stop) && 'index.html' in hashes ? 0 : 1
  }
}

function parseInt10(value, name) {
  if (!/^-?[0-9]+$/.test(String(value))) throw new ArgumentError(`${name}: expected an integer`)
  return Number(value)
}

export async function main(argv) {
  const args = {}
  const known = new Set(['track', 'out', 'fixture', 'worker', 'broker', 'model', 'quant', 'hardware', 'engine',
    'seconds', 'parallel', 'units', 'tokens', 'bytes', 'pack', 'finalization-reserve-seconds'])
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) throw new ArgumentError(`unexpected argument ${arg}`)
    const key = arg.slice(2)
    if (!known.has(key)) throw new ArgumentError(`unknown option --${key}`)
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new ArgumentError(`--${key} needs a value`)
    if (key in args) throw new ArgumentError(`duplicate option --${key}`)
    args[key] = argv[++i]
  }
  const fail = message => {
    console.error(message)
    return 2
  }
  const a = {
    track: args.track,
    out: args.out,
    fixture: args.fixture || null,
    worker: args.worker || null,
    broker: args.broker || null,
    model: args.model || null,
    quant: args.quant || null,
    hardware: args.hardware || null,
    engine: args.engine || null,
    pack: args.pack || null,
    seconds: args.seconds === undefined ? null : parseInt10(args.seconds, 'seconds'),
    parallel: args.parallel === undefined ? 2 : parseInt10(args.parallel, 'parallel'),
    units: args.units === undefined ? 4 : parseInt10(args.units, 'units'),
    tokens: args.tokens === undefined ? 32768 : parseInt10(args.tokens, 'tokens'),
    bytes: args.bytes === undefined ? 3145728 : parseInt10(args.bytes, 'bytes'),
    finalizationReserveSeconds: args['finalization-reserve-seconds'] === undefined ? null : parseInt10(args['finalization-reserve-seconds'], 'finalization-reserve-seconds')
  }
  if (!['A', 'B'].includes(a.track)) return fail('--track must be A or B')
  if (!a.out) return fail('--out is required')
  if (a.fixture && !FIXTURE_MODES.includes(a.fixture)) return fail(`--fixture must be one of ${FIXTURE_MODES.join(',')}`)
  if (a.seconds === null) a.seconds = a.fixture ? 30 : (a.track === 'A' ? 1800 : 3600)
  if (a.finalizationReserveSeconds === null) a.finalizationReserveSeconds = !a.fixture && a.track === 'B' ? 600 : 0
  if (a.track === 'A' && a.finalizationReserveSeconds !== 0) return fail('track A has no finalization reserve')
  if (a.track === 'B' && a.finalizationReserveSeconds >= a.seconds) return fail('invalid finalization reserve')
  if (a.track === 'A' && a.broker) return fail('track A has no media generator')
  if (a.track === 'B' && a.pack) return fail('track B receives no supplied asset manifest or files')
  if (a.fixture) {
    if ([a.worker, a.broker, a.model, a.quant, a.hardware, a.engine].some(Boolean)) return fail('fixture identity fixed')
    a.model = 'synthetic'
    if (!(1 <= a.seconds && a.seconds <= 3600)) return fail('invalid budget')
  } else {
    if (a.track === 'A') {
      if (!(60 <= a.seconds && a.seconds <= 3600)) return fail('real track A safety wall must be between 60 and 3600 seconds')
      if (![a.worker, a.model, a.quant, a.hardware, a.engine].every(Boolean)) return fail('real runs require pinned worker image and complete metadata')
      if (!a.pack) return fail('real track A requires --pack (reviewed supplied library lock)')
    } else {
      if (a.seconds !== 3600 || a.finalizationReserveSeconds !== 600) return fail('real track B requires 3600 seconds and a 600-second reserve')
      if (![a.worker, a.broker, a.model, a.quant, a.hardware, a.engine].every(Boolean)) return fail('real runs require pinned local images and complete metadata')
    }
    for (const image of [a.worker, a.broker]) {
      if (image && !/^sha256:[a-f0-9]{64}$/.test(image)) return fail('images must be pinned sha256 IDs')
    }
    return fail('real protocol 4 requires qualification of the dedicated isolated VM relay')
  }
  if (!(1 <= a.parallel && a.parallel <= 16 && 4 <= a.units && a.units <= 16
        && 1 <= a.tokens && a.tokens <= 1000000 && 1 <= a.bytes && a.bytes <= 8 * 1024 ** 2)) {
    return fail('invalid budget')
  }
  let trial
  try {
    trial = new Trial(a)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    return 1
  }
  let stop
  try {
    stop = await trial.run()
  } catch (err) {
    if (err instanceof IdentityError) stop = 'identity-error'
    else if (err instanceof TimeoutError) stop = 'timeout'
    else if (err instanceof PackError) stop = 'pack-error'
    else {
      console.error(`controller: unexpected ${err?.name}: ${err?.message}`)
      return 1
    }
  }
  return trial.finish(stop)
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(code => {
    process.exitCode = code
  }).catch(err => {
    if (err instanceof ArgumentError) {
      console.error(err.message)
      process.exitCode = 2
      return
    }
    console.error(`controller: unexpected ${err?.name}: ${err?.message}`)
    process.exitCode = 1
  })
}

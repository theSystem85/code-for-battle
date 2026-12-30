/* global Buffer, clearTimeout, performance, process, setTimeout */
/**
 * One isolated Pi or broker invocation (protocol 4). Only JSON crosses the
 * boundary. The container profile matches the frozen protocol 3 runtime in
 * ../v3/runtime.py exactly: pinned local images only, no network, read-only
 * root filesystem, dropped capabilities, no privilege escalation, non-root
 * user, private tmpfs work dir, bounded pipes and an external timeout.
 * Fixture mode runs the trusted fixed double and cannot select a model.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const DOCKER = ['docker', '--host', 'unix:///var/run/docker.sock']
const HERE = dirname(fileURLToPath(import.meta.url))

export class InvokeTimeout extends Error {
  constructor() { super('invoke: deadline'); this.name = 'InvokeTimeout' }
}
export class InvokeOverflow extends Error {
  constructor() { super('invoke: response cap'); this.name = 'InvokeOverflow' }
}
export class InvokeEngine extends Error {
  constructor() { super('invoke: engine failure'); this.name = 'InvokeEngine' }
}
export class InvokeInvalid extends Error {
  constructor() { super('invoke: invalid reply'); this.name = 'InvokeInvalid' }
}

export function container(image, name, seconds) {
  return [...DOCKER, 'run', '--name', name, '--pull=never', '--rm', '-i',
    '--network=none', '--read-only', '--cap-drop=ALL',
    '--security-opt=no-new-privileges', '--pids-limit=128',
    '--user=65534:65534', '--tmpfs=/work:rw,nosuid,nodev,size=128m,mode=1777',
    '--workdir=/work', '--env=HOME=/work', '--env=TMPDIR=/work',
    '--entrypoint=/usr/bin/timeout', image, '-k', '1s', `${seconds.toFixed(3)}s`,
    '/opt/lab/turn']
}

const mono = () => performance.now()

/**
 * Run one request through the isolated boundary and return the parsed reply.
 * end/workEnd are absolute monotonic milliseconds. cap bounds the reply bytes.
 * Throws InvokeTimeout/InvokeOverflow/InvokeEngine/InvokeInvalid. Never falls
 * back to unrestricted execution and never retries.
 */
export async function invoke(request, image, fixture, end, cap, workEnd = null) {
  if (!fixture) throw new InvokeEngine() // dedicated credential-free v4 VM relay not yet qualified
  const effectiveEnd = workEnd == null ? end : Math.min(end, workEnd)
  request.remaining_ms = Math.max(0, Math.floor(end - mono()))
  request.current_utc_ms = Date.now()
  request.work_limit_ms = Math.max(0, Math.floor(effectiveEnd - mono()))
  if (request.remaining_ms <= 0 || request.work_limit_ms <= 0) throw new InvokeTimeout()
  const remaining = effectiveEnd - mono()
  if (remaining < 1) throw new InvokeTimeout()

  const work = mkdtempSync(resolve(tmpdir(), 'civic-'))
  const name = 'civic-' + Math.random().toString(16).slice(2) + Date.now().toString(16)
  const env = { PATH: '/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin', HOME: work, DOCKER_CONFIG: work, TMPDIR: work }
  const argv = fixture
    ? [process.execPath, resolve(HERE, 'fixtures/worker.mjs'), fixture]
    : container(image, name, remaining / 1000)
  const data = []
  let size = 0
  let timedOut = false
  let overflowed = false
  try {
    const proc = spawn(argv[0], argv.slice(1), {
      cwd: work, env, stdio: ['pipe', 'pipe', 'ignore'], detached: process.platform !== 'win32'
    })
    const kill = () => {
      if (proc.exitCode === null) {
        try { process.kill(-proc.pid, 'SIGKILL') } catch { try { proc.kill('SIGKILL') } catch { /* already gone */ } }
      }
    }
    const timer = setTimeout(() => { timedOut = true; kill() }, Math.max(1, Math.ceil(effectiveEnd - mono())))
    try {
      await new Promise((resolvePromise, rejectPromise) => {
        proc.stdout.on('data', chunk => {
          size += chunk.length
          if (size > cap) {
            overflowed = true
            kill()
            rejectPromise(new InvokeOverflow())
            return
          }
          data.push(chunk)
        })
        proc.stdout.on('error', () => { /* handled by close */ })
        proc.stdin.on('error', () => { /* child may exit before reading everything */ })
        proc.stdin.write(JSON.stringify(request))
        proc.stdin.end()
        proc.on('error', () => rejectPromise(new InvokeEngine()))
        proc.on('close', code => {
          if (timedOut) { rejectPromise(new InvokeTimeout()); return }
          if (overflowed) { rejectPromise(new InvokeOverflow()); return }
          if (code !== 0) rejectPromise(new InvokeEngine())
          else resolvePromise()
        })
      })
    } finally {
      clearTimeout(timer)
      kill()
    }
    if (!fixture) {
      // Killing the client alone need not stop the daemon's job.
      await new Promise(res => {
        let done = false
        const finish = () => { if (!done) { done = true; res() } }
        const child = spawn(DOCKER[0], [...DOCKER.slice(1), 'rm', '-f', name], { env, cwd: work, stdio: 'ignore' })
        const t = setTimeout(() => { try { child.kill('SIGKILL') } catch { /* gone */ } finish() }, 5000)
        child.on('close', () => { clearTimeout(t); finish() })
        child.on('error', () => { clearTimeout(t); finish() })
      })
    }
    if (timedOut || mono() >= effectiveEnd) throw new InvokeTimeout()
    let result
    try {
      result = JSON.parse(Buffer.concat(data).toString('utf8'))
    } catch {
      throw new InvokeInvalid()
    }
    if (result === null || typeof result !== 'object' || Array.isArray(result)) throw new InvokeInvalid()
    return result
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

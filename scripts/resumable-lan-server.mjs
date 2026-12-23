// Explicit local-only prospective resumable CFB server. Do not run during a
// live session or on public interfaces. This uses no hosted signalling service.
import { readFileSync, lstatSync, realpathSync, existsSync } from 'node:fs'
import { resolve, relative, isAbsolute, sep, dirname, basename, join } from 'node:path'
import { Readable } from 'node:stream'
import { createServer } from 'vite'
import { handleResumableSessionRequest, RESUME_ROUTE } from '../netlify/functions/lib/resumableSessions.mjs'
import { createLocalResumableStore } from './lib/resumableSqliteStore.mjs'

const options = Object.fromEntries(process.argv.slice(2).map(argument => {
  if (!argument.startsWith('--') || !argument.includes('=')) throw new Error('Use named options --host= --port= --storage= --origin= --cert= --key=')
  const split = argument.indexOf('=')
  return [argument.slice(2, split), argument.slice(split + 1)]
}))
const host = options.host || '127.0.0.1'
const port = Number(options.port || 4330)
const loopback = host === '127.0.0.1' || host === '::1'
const privateIPv4 = /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/.test(host) && host.split('.').every(part => Number(part) <= 255)
if ((!loopback && !privateIPv4) || !Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error('Bind a specific loopback or private LAN IP, never a wildcard or public interface')
if (!options.storage || !isAbsolute(options.storage)) throw new Error('Set --storage to an absolute, owner-only directory outside the web root and repository')
const repo = realpathSync(process.cwd())
function canonicalPath(path) {
  let current = resolve(path)
  const suffix = []
  while (!existsSync(current)) { suffix.unshift(basename(current)); current = dirname(current) }
  return join(realpathSync(current), ...suffix)
}
const storage = canonicalPath(options.storage)
const outside = path => { const rel = relative(repo, canonicalPath(path)); return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) }
if (!outside(storage)) throw new Error('Private session storage cannot be under the web root or repository')
const tls = Boolean(options.cert && options.key)
if (!loopback && !tls) throw new Error('LAN resume requires a trusted HTTPS certificate and key; plain HTTP is not supported')
if (Boolean(options.cert) !== Boolean(options.key)) throw new Error('Supply both --cert and --key')
const origin = new URL(options.origin || `http://127.0.0.1:${port}`)
if (origin.origin !== origin.href.replace(/\/$/, '') || Number(origin.port || (origin.protocol === 'https:' ? 443 : 80)) !== port || (tls ? origin.protocol !== 'https:' : origin.protocol !== 'http:')) throw new Error('The explicit origin must match the server protocol and port')
if (!tls && origin.hostname !== '127.0.0.1' && origin.hostname !== 'localhost' && origin.hostname !== '[::1]') throw new Error('Plain HTTP is allowed only on loopback')
let https
if (tls) {
  if (!outside(options.cert) || !outside(options.key)) throw new Error('Keep TLS files outside the repository')
  const keyInfo = lstatSync(options.key)
  if (!keyInfo.isFile() || keyInfo.isSymbolicLink() || (keyInfo.mode & 0o077) !== 0 || (typeof process.getuid === 'function' && keyInfo.uid !== process.getuid())) throw new Error('TLS private key must be owner-only')
  https = { cert: readFileSync(options.cert), key: readFileSync(options.key) }
}
// Do not inherit any hosted TURN/Redis/signalling endpoints or credentials.
for (const name of Object.keys(process.env)) if (name.startsWith('VITE_') || /^(?:UPSTASH_|TURN_|ICE_SERVERS$|STUN_HOST$)|^NETLIFY_BLOBS_CONTEXT$|^CFB_LIVE_UPDATE$/.test(name)) delete process.env[name]
delete process.env.CONTEXT
delete process.env.BRANCH
process.env.VITE_CFB_RESUMABLE_MULTIPLAYER = '1'
process.env.VITE_CFB_RESUMABLE_LOCAL_ONLY = '1'
const store = createLocalResumableStore({ directory: storage })
let server
let closed = false
async function close() {
  if (closed) return
  closed = true
  await server?.close()
  store.close()
}
try {
  server = await createServer({ envDir: false, server: { host, port, strictPort: true, ...(https ? { https } : {}), fs: { strict: true, allow: [repo] } }, plugins: [{ name: 'cfb-private-resumable-lan', configureServer(vite) {
    vite.middlewares.use(async(req, res, next) => {
      if (req.headers.host !== origin.host) { res.statusCode = 403; res.end('Unexpected origin'); return }
      if (!req.url?.startsWith('/api/')) return next()
      try {
        const path = new URL(req.url, origin).pathname
        if (path !== `/api${RESUME_ROUTE}`) { res.statusCode = 404; res.setHeader('Content-Type', 'application/json'); res.end('{}'); return }
        const request = new Request(new URL(req.url, origin), { method: req.method, headers: req.headers, ...(req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}) })
        const response = await handleResumableSessionRequest(request, store)
        res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(await response.text())
      } catch { res.statusCode = 500; res.end('Private session request unavailable') }
    })
  } }] })
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void close() })
  await server.listen()
  console.log(`Private resumable Code for Battle server running at ${origin.origin}. No hosted signalling or TURN service.`)
} catch (error) { await close(); throw error }

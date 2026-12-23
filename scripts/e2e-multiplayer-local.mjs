/* global Request */
import process from 'node:process'
import { Buffer } from 'node:buffer'
import { URL } from 'node:url'
import console from 'node:console'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createServer as createHttpServer } from 'node:http'
import { BlobsServer } from '@netlify/blobs/server'
import { createServer } from 'vite'
import handleApi from '../netlify/functions/api.js'

if (process.env.PLAYWRIGHT_MULTIPLAYER_MODE !== 'headless') {
  throw new Error('The local multiplayer server is reserved for the dedicated headless test')
}

const port = Number(process.env.CFB_LOCAL_MULTIPLAYER_TEST_PORT || 4191)
if (!Number.isInteger(port) || port < 4191 || port > 4399 || port === 4192) throw new Error('Invalid isolated test port')

// Use the real Netlify function and Blob SDK with isolated temporary storage.
// Avoid inheriting hosted endpoints or keys from a developer's shell or CI.
for (const name of Object.keys(process.env)) {
  if (/^(?:VITE_)?(?:UPSTASH_|TURN_|ICE_SERVERS$|STUN_HOST$)|^NETLIFY_BLOBS_CONTEXT$/.test(name)) {
    delete process.env[name]
  }
}
delete process.env.CFB_RESUMABLE_MULTIPLAYER
delete process.env.VITE_CFB_RESUMABLE_MULTIPLAYER
delete process.env.VITE_CFB_RESUMABLE_LOCAL_ONLY
process.env.REDIS_KEY_PREFIX = 'e2e:'
process.env.VITE_HEADLESS_E2E_MUTE_AUDIO = '1'
const root = await mkdtemp(join(tmpdir(), 'cfb-e2e-blobs-'))
const token = randomUUID()
const blobs = new BlobsServer({ directory: root, token })
// The Blob SDK's built-in start() binds all interfaces. Keep this isolated
// test harness loopback-only while preserving the original real SDK handler.
let blobHttp
let vite
let closing
const cleanup = () => {
  closing ??= (async() => {
    try {
      await vite?.close()
    } finally {
      try {
        if (blobHttp?.listening) await new Promise((resolve, reject) => blobHttp.close(error => error ? reject(error) : resolve()))
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  })()
  return closing
}

try {
  blobHttp = createHttpServer(async(req, res) => {
    try {
      const method = req.method ?? 'GET'
      const request = new Request(new URL(req.url, blobs.address), {
        method, headers: req.headers,
        ...(method === 'GET' || method === 'HEAD' ? {} : { body: Readable.toWeb(req), duplex: 'half' })
      })
      const response = await blobs.handleRequest(request)
      res.writeHead(response.status, Object.fromEntries(response.headers))
      if (response.body) Readable.fromWeb(response.body).pipe(res)
      else res.end()
    } catch { res.writeHead(500).end() }
  })
  await new Promise((resolve, reject) => {
    blobHttp.once('error', reject)
    blobHttp.listen(0, '127.0.0.1', resolve)
  })
  const address = 'http://127.0.0.1:' + blobHttp.address().port
  blobs.address = address
  process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({
    siteID: 'cfb-local-e2e', token, apiURL: address
  })).toString('base64')

  vite = await createServer({
    envDir: false,
    server: { host: '127.0.0.1', port, strictPort: true },
    plugins: [{
      name: 'cfb-local-multiplayer-functions',
      configureServer(server) {
        server.middlewares.use(async(req, res, next) => {
          if (!req.url?.startsWith('/api/')) return next()
          try {
            const method = req.method ?? 'GET'
            const request = new Request(new URL(req.url, `http://127.0.0.1:${port}`), {
              method,
              headers: req.headers,
              ...(method === 'GET' || method === 'HEAD' ? {} : { body: Readable.toWeb(req), duplex: 'half' })
            })
            const response = await handleApi(request)
            res.writeHead(response.status, Object.fromEntries(response.headers))
            if (response.body) Readable.fromWeb(response.body).pipe(res)
            else res.end()
          } catch (error) {
            next(error)
          }
        })
      }
    }]
  })
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => cleanup().catch(error => {
      console.error(error)
      process.exitCode = 1
    }))
  }
  await vite.listen()
} catch (error) {
  await cleanup()
  throw error
}

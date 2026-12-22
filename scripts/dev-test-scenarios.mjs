import process from 'node:process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

const VIRTUAL = 'virtual:dev-test-scenarios'
const RESOLVED = '\0cfb-dev-test-scenarios'
const SERVE_PREFIX = '/__cfb_dev_scenarios/'
const ID = /^E\d{5}$/
const TODO_ID = /^(FEAT|IMP|BUG|TEST|PERF|REF|DOC)-[a-f0-9]{32}$/

// A hosted production or preview build cannot be opted into fixture assets by
// the generic live-update override. The override is only for local testing.
export function isDevScenarioBuild(env = process.env) {
  if (env.CONTEXT) return env.CONTEXT === 'branch-deploy' && env.BRANCH === 'dev' && env.CFB_LIVE_UPDATE !== '0'
  return env.CFB_LIVE_UPDATE === '1' && (!env.BRANCH || env.BRANCH === 'dev')
}

export function readScenarioManifest(root) {
  const entries = JSON.parse(readFileSync(resolve(root, 'tests/fixtures/dev-scenarios/manifest.json'), 'utf8'))
  if (!Array.isArray(entries)) throw new Error('Invalid development scenario manifest')
  const ids = new Set()
  for (const entry of entries) {
    if (!ID.test(entry.id) || ids.has(entry.id) || typeof entry.title !== 'string' || !entry.title.trim() ||
        !Array.isArray(entry.todoIds) || !entry.todoIds.length || !entry.todoIds.every(id => TODO_ID.test(id)) ||
        !/^E\d{5}\.json\.gz$/.test(entry.fixture)) throw new Error('Invalid development scenario entry')
    ids.add(entry.id)
  }
  if (entries.some(entry => !entries.some(source => source.id + '.json.gz' === entry.fixture && source.fixture === entry.fixture))) {
    throw new Error('Development scenario alias must reference a canonical fixture')
  }
  return entries
}

// Fixtures are never placed under public/. Production and previews receive an
// empty virtual module, so neither the bytes nor a URL to them are emitted.
export function devTestScenariosPlugin({ root, enabled = false, includeServe = true }) {
  let entries = []
  let serve = false
  let byHash = new Map()
  return {
    name: 'cfb-dev-test-scenarios',
    configResolved(config) {
      serve = includeServe && config.command === 'serve'
      entries = enabled || serve ? readScenarioManifest(root) : []
      byHash = new Map()
      for (const entry of entries) {
        const bytes = readFileSync(resolve(root, 'tests/fixtures/dev-scenarios', entry.fixture))
        const data = JSON.parse(gunzipSync(bytes, { maxOutputLength: 32 * 1024 * 1024 }).toString('utf8'))
        if (typeof data.label !== 'string' || !Number.isFinite(data.time) || typeof data.state !== 'string') throw new Error('Invalid synthetic save')
        const hash = createHash('sha256').update(bytes).digest('hex')
        entry.hash = hash
        if (!byHash.has(hash)) byHash.set(hash, bytes)
      }
    },
    configureServer(server) {
      server.middlewares.use(SERVE_PREFIX, (req, res, next) => {
        const hash = String(req.url || '').split('?')[0].replace(/^\//, '').replace(/\.json\.gz$/, '')
        const bytes = byHash.get(hash)
        if (!bytes) return next()
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/gzip')
        res.end(bytes)
      })
    },
    resolveId(id) { return id === VIRTUAL ? RESOLVED : null },
    load(id) {
      if (id !== RESOLVED) return null
      const references = new Map()
      for (const [hash, bytes] of byHash) {
        const url = serve ? JSON.stringify(SERVE_PREFIX + hash + '.json.gz') :
          'import.meta.ROLLUP_FILE_URL_' + this.emitFile({ type: 'asset', name: 'dev-scenario-' + hash + '.json.gz', source: bytes })
        references.set(hash, url)
      }
      const manifest = entries.map(({ fixture: _fixture, ...entry }) => entry)
      const urls = entries.map(entry => JSON.stringify(entry.id) + ':' + references.get(entry.hash)).join(',')
      return 'export const scenarios=' + JSON.stringify(manifest) + '; export const scenarioUrls={' + urls + '};'
    }
  }
}

import process from 'node:process'
import { lstatSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { unpackBytes, decodeText, wrapGzip } from '../src/saveEnvelope.js'

const VIRTUAL = 'virtual:dev-test-scenarios'
const RESOLVED = '\0cfb-dev-test-scenarios'
const SERVE_PREFIX = '/__cfb_dev_scenarios/'
const ID = /^E\d{5}$/
const TODO_ID = /^(FEAT|IMP|BUG|TEST|PERF|REF|DOC)-[a-f0-9]{32}$/
// Guided walkthroughs are currently limited to reviewed ordinary civilian
// service/transport objects. Other existing fixtures remain unchanged.
const GUIDED_SERVICE_TYPES = new Set(['ambulance', 'tankerTruck', 'harvester', 'fireEngine', 'rescueHelicopter', 'c5Galaxy', 'supplyShip'])

// A hosted production or preview build cannot be opted into fixture assets by
// the generic live-update override. The override is only for local testing.
export function isDevScenarioBuild(env = process.env) {
  if (env.CONTEXT) return env.CONTEXT === 'branch-deploy' && env.BRANCH === 'dev' && env.CFB_LIVE_UPDATE !== '0'
  return env.CFB_LIVE_UPDATE === '1' && (!env.BRANCH || env.BRANCH === 'dev')
}

export function readScenarioManifest(root) {
  const entries = JSON.parse(readFileSync(resolve(root, 'tests/fixtures/dev-scenarios/manifest.json'), 'utf8'))
  return validateScenarioManifest(entries)
}

export function validateScenarioManifest(entries) {
  const guided = new Set()
  if (!Array.isArray(entries)) throw new Error('Invalid development scenario manifest')
  const ids = new Set()
  for (const entry of entries) {
    if (!ID.test(entry.id) || ids.has(entry.id) || typeof entry.title !== 'string' || !entry.title.trim() ||
        !Array.isArray(entry.todoIds) || !entry.todoIds.length || !entry.todoIds.every(id => TODO_ID.test(id)) ||
        !/^E\d{5}\.(cfbz|json\.gz)$/.test(entry.fixture)) throw new Error('Invalid development scenario entry')
    if (entry.demo !== undefined) {
      const { steps, hints, focusUnit } = entry.demo || {}
      if (typeof focusUnit !== 'string' || !focusUnit.trim() ||
          !Array.isArray(steps) || !steps.length || steps.length > 10 ||
          !steps.every(id => ['select-single', 'deselect'].includes(id)) ||
          !Array.isArray(hints) || hints.length !== steps.length ||
          !hints.every(text => typeof text === 'string' && text.trim()) ||
          !entry.fixture.startsWith(entry.id + '.')) throw new Error('Invalid guided scenario')
      for (const id of entry.todoIds) {
        if (guided.has(id)) throw new Error('Duplicate guided TODO')
        guided.add(id)
      }
    }
    ids.add(entry.id)
  }
  if (entries.some(entry => !entries.some(source => entry.fixture.startsWith(source.id + '.') && source.fixture === entry.fixture))) {
    throw new Error('Development scenario alias must reference a canonical fixture')
  }
  return entries
}

export function validateGuidedScenarioSave(entry, data) {
  if (!entry.demo) return
  const state = JSON.parse(data.state)
  const owner = state.gameState?.humanPlayer
  const units = state.units
  if (typeof owner !== 'string' || !Array.isArray(units) || !units.length ||
      !units.every(unit => unit.owner === owner && GUIDED_SERVICE_TYPES.has(unit.type)) ||
      !units.some(unit => unit.id === entry.demo.focusUnit) || (state.bullets || []).length ||
      state.gameState?.multiplayerSession?.isRemote || state.gameState?.replayMode || state.gameState?.mapEditMode) {
    throw new Error('Invalid ordinary guided fixture')
  }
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
        const path = resolve(root, 'tests/fixtures/dev-scenarios', entry.fixture)
        const stat = lstatSync(path)
        if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw new Error('Invalid fixture file')
        const raw = readFileSync(path)
        const bytes = entry.fixture.endsWith('.gz') ? wrapGzip(raw, raw.readUInt32LE(raw.length - 4)) : raw
        const data = JSON.parse(decodeText(unpackBytes(bytes)))
        if (typeof data.label !== 'string' || !Number.isFinite(data.time) || typeof data.state !== 'string') throw new Error('Invalid synthetic save')
        validateGuidedScenarioSave(entry, data)
        const hash = createHash('sha256').update(bytes).digest('hex')
        entry.hash = hash
        if (!byHash.has(hash)) byHash.set(hash, bytes)
      }
    },
    configureServer(server) {
      server.middlewares.use(SERVE_PREFIX, (req, res, next) => {
        const hash = String(req.url || '').split('?')[0].replace(/^\//, '').replace(/\.cfbz$/, '')
        const bytes = byHash.get(hash)
        if (!bytes) return next()
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/octet-stream')
        res.end(bytes)
      })
    },
    resolveId(id) { return id === VIRTUAL ? RESOLVED : null },
    load(id) {
      if (id !== RESOLVED) return null
      const references = new Map()
      for (const [hash, bytes] of byHash) {
        const url = serve ? JSON.stringify(SERVE_PREFIX + hash + '.cfbz') :
          'import.meta.ROLLUP_FILE_URL_' + this.emitFile({ type: 'asset', name: 'dev-scenario-' + hash + '.cfbz', source: bytes })
        references.set(hash, url)
      }
      const manifest = entries.map(entry => {
        const published = { ...entry }
        delete published.fixture
        return published
      })
      const urls = entries.map(entry => JSON.stringify(entry.id) + ':' + references.get(entry.hash)).join(',')
      return 'export const scenarios=' + JSON.stringify(manifest) + '; export const scenarioUrls={' + urls + '};'
    }
  }
}

/* global fetch, AbortSignal, console */
// Dev release history records published branch deployments, not arbitrary
// commits. The previous branch alias is still live while Netlify builds.
// IMP-ca2df82a374d45358b1eef6a0c852ceb
import process from 'node:process'
import { execFileSync } from 'node:child_process'
import { qualifyRelease } from './dev-release-scope.mjs'
import historicalExclusions from './dev-release-exclusions.json' with { type: 'json' }
import { fillMissingDeploymentDescriptions } from './dev-release-descriptions.mjs'
import { appendReleaseNote, buildUnreleasedRelease, mergeReleaseEntries, RELEASE_CATEGORIES } from '../src/ui/releaseData.js'

const DEV_MANIFEST = 'https://dev--code-for-battle.netlify.app/build-info.json'
const validCommit = value => typeof value === 'string' && /^[a-f0-9]{7,40}$/.test(value)
const validVersion = value => typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value)
const sameCommit = (a, b) => validCommit(a) && validCommit(b) && (a.startsWith(b) || b.startsWith(a))
const emptyNote = (version, commit) => ({ version, commit, features: [], improvements: [], bugfixes: [] })

// Verified successful Netlify Dev deployments, in deployment order.
// The first historical snapshot marks a boundary; its own predecessor is
// unknown. Deltas are backed by the difference in release files.
const seed = [
  // Netlify 6b2a4a889ab3341a39979ceb
  { ...emptyNote('0.123.172', '14d9a3ff23fec32f4028dceb3ef183ba30f88595'),
    previousVersion: '0.123.171', previousCommit: '213e0f5f8fa1f5b83ee850ebfadc2368fd5611f8',
    bugfixes: ['Reload now and Load show the loading screen immediately while an update is prepared.'],
    todoIds: { bugfixes: { 0: ['BUG-8b95cda726f24643b71c37ff5507bc36'] } } },
  // Netlify 6b2a491387582ef9b264a2f6
  { ...emptyNote('0.123.171', '213e0f5f8fa1f5b83ee850ebfadc2368fd5611f8'),
    previousVersion: '0.123.170', previousCommit: 'ded3e4e2e9d74a7085624e538ef04a4d6dfc0d0a',
    improvements: ['Feathered flame roots, broader ground glow and staggered fire animation phases.'],
    todoIds: { improvements: { 0: ['IMP-00560dbd7c7e4c26b74d02db41d9a977'] } } },
  // Netlify 6b2a4446c0dd83bbe6ab9f20
  { ...emptyNote('0.123.170', 'ded3e4e2e9d74a7085624e538ef04a4d6dfc0d0a'),
    previousVersion: '0.123.169', previousCommit: '311aa3b0aabf393191ac56fe1116b786bffb26da',
    improvements: ['Fire now has soft irregular bases and fewer per-flame Canvas state operations.'],
    todoIds: { improvements: { 0: ['IMP-00560dbd7c7e4c26b74d02db41d9a977'] } } },
  // Netlify 6b2855de34492a8aee8129e6
  { ...emptyNote('0.123.169', '311aa3b0aabf393191ac56fe1116b786bffb26da'), historyUnavailable: true }
]

function validRelease(entry) {
  return entry && validVersion(entry.version) && RELEASE_CATEGORIES.every(category =>
    Array.isArray(entry[category]) && entry[category].every(text => typeof text === 'string'))
}

function validManifest(manifest) {
  return manifest?.liveUpdate === true && validCommit(manifest.commit) &&
    validVersion(manifest.version) && Array.isArray(manifest.releases) &&
    manifest.releases.every(entry => entry && validRelease(entry))
}

export function devDeploymentDelta(previous, current) {
  const result = emptyNote(current.version, current.commit)
  if (!validManifest(previous)) return { ...result, historyUnavailable: true }
  result.previousVersion = previous.version
  result.previousCommit = previous.commit
  for (const category of RELEASE_CATEGORIES) {
    const seen = new Map()
    for (const entry of previous.releases) {
      for (const text of entry[category]) seen.set(text, (seen.get(text) || 0) + 1)
    }
    for (const entry of current.releases) {
      for (const [index, text] of entry[category].entries()) {
        const remaining = seen.get(text) || 0
        if (remaining) seen.set(text, remaining - 1)
        else appendReleaseNote(result, category, text, entry.todoIds?.[category]?.[index])
      }
    }
  }
  return result
}

export function buildDevHistory(previous, current, bootstrap = seed, qualifies = () => null) {
  let older = bootstrap
  if (validManifest(previous)) {
    if (Array.isArray(previous.devReleaseHistory) &&
        previous.devReleaseHistory.every(entry => validRelease(entry) && validCommit(entry.commit)) &&
        (sameCommit(previous.devReleaseHistoryHead, previous.commit) || sameCommit(previous.devReleaseHistory[0]?.commit, previous.commit))) {
      older = previous.devReleaseHistory
    } else {
      const known = older.findIndex(entry => sameCommit(entry.commit, previous.commit))
      older = known >= 0 ? older.slice(known) : [
        { ...emptyNote(previous.version, previous.commit), historyUnavailable: true }, ...older
      ]
    }
    if (sameCommit(previous.commit, current.commit)) return older.filter(entry => qualifies(entry.previousCommit,entry.commit) !== false)
  }
  // A skipped release can have been deployed (e.g. public documentation);
  // the manifest still records the actual deployment head independently.
  // Retain order and the actual previous-deployment provenance for game entries.
  return [devDeploymentDelta(previous, current), ...older.filter(entry => !sameCommit(entry.commit, current.commit))]
    .filter(entry => qualifies(entry.previousCommit, entry.commit) !== false)
}

// For the last verified migration deployment only, a matching cached or parent commit can be
// reconstructed from Git when outbound HTTP is unavailable. Never guess a
// previous deployed build from an arbitrary parent or Git tag.
function readVerifiedBootstrap(env, root) {
  const known = seed[0]
  try {
    const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
    // The first new build can directly follow the verified migration deployment
    // even if Netlify does not provide the cached commit for that build.
    if (!sameCommit(env.CACHED_COMMIT_REF, known.commit)) {
      const exactVerifiedParent = validCommit(env.COMMIT_REF) &&
        sameCommit(git(['rev-parse', `${env.COMMIT_REF}^`]).trim(), known.commit)
      if (!exactVerifiedParent) return null
    }
    const files = git(['ls-tree', '-r', '--name-only', known.commit, '--', 'features']).trim().split('\n')
    const released = []
    const unreleased = {}
    for (const file of files) {
      if (!/^features\/(?:\d+\.\d+\.\d+|unreleased\/(?:features|improvements|bugfixes)\/[^/]+)\.json$/.test(file)) continue
      const data = JSON.parse(git(['show', `${known.commit}:${file}`]))
      if (file.startsWith('features/unreleased/')) unreleased[file] = data
      else released.push(data)
    }
    return { liveUpdate: true, commit: known.commit, version: known.version,
      releases: mergeReleaseEntries(released, buildUnreleasedRelease(unreleased, known.version)),
      devReleaseHistory: seed }
  } catch {
    return null
  }
}

export async function prepareDevReleaseHistory(current, env = process.env, fetchManifest = fetch, root = process.cwd()) {
  if (env.CONTEXT !== 'branch-deploy' || env.BRANCH !== 'dev') return null
  let previous
  try {
    const response = await fetchManifest(DEV_MANIFEST + '?history=' + Date.now(), {
      cache: 'no-store', signal: AbortSignal.timeout(8000), redirect: 'error'
    })
    if (response.ok) previous = await response.json()
  } catch {
    // Do not block a build or pretend that another branch is the predecessor.
    // The next successful build can resume history from this deployed snapshot.
  }
  if (!validManifest(previous)) previous = readVerifiedBootstrap(env, root)
  if (!validManifest(previous)) console.warn('Dev release history: previous deployment could not be verified; delta unavailable.')
  const history = buildDevHistory(previous, current, seed, (base, head) => {
    // A cached commit is sufficient for path classification, never for
    // inventing a historical release delta or claiming it was deployed.
    const comparisonBase = base || (sameCommit(head, current.commit) ? env.CACHED_COMMIT_REF : null)
    return qualifyRelease(comparisonBase, head, root, historicalExclusions)
  })
  return fillMissingDeploymentDescriptions(history, commit => {
    if (!validCommit(commit)) return null
    try {
      const subject = execFileSync('git', ['show', '-s', '--format=%s', commit], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
      const text = subject.replace(/^[a-z]+(?:\([^)]*\))?!?:\s*/i, '').replace(/\s+/g, ' ').slice(0, 240)
      return text ? `Deployment commit: ${text[0].toUpperCase()}${text.slice(1)}` : null
    } catch { return null }
  })
}

// The release-history payload changes independently of runtime logic. Give it
// a features/*.json-like virtual module ID so the existing JS-signature
// policy excludes only this data, just as it excludes ordinary release notes.
export function devReleaseHistoryPlugin(history = null) {
  const virtual = 'virtual:dev-release-history'
  const resolved = '\0/features/dev-release-history.json'
  return {
    name: 'cfb-dev-release-history',
    resolveId(id) { return id === virtual ? resolved : null },
    load(id) { return id === resolved ? JSON.stringify(history) : null }
  }
}

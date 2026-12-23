// FEAT-5b52d56964764a528e7786591b3ebace — presentation-only protocol foundation. No transport is installed here: an
// integration must supply authenticated session references, independent local
// build manifests, staged reversible styles, and a shared paused safe point.
// Peers transmit only a proposal id and its digest, never asset URLs or code.
const SHA = /^[a-f0-9]{64}$/
const COMMIT = /^[a-f0-9]{7,40}$/
const SIGNATURE = /^[a-f0-9]{32}$/
const MODULE_SIGNATURE = /^[a-f0-9]{16}$/
const CSS_ASSET = /^\/assets\/[\w.-]+-[\w-]{8,}\.css$/
const JS_ASSET = /^\/assets\/[\w.-]+-[\w-]{8,}\.js$/
const ID = /^[a-f0-9]{32}$/
const MAX_PEERS = 32
const MAX_STYLES = 256
const VERSION = /^\d{1,8}\.\d{1,8}\.\d{1,8}$/
const PROTOCOL = 1

const plainObject = value => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const sortedEntries = value => Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)

function versionIsOlder(previous, next) {
  const a = previous.split('.').map(Number)
  const b = next.split('.').map(Number)
  return b.some((component, index) => component < a[index] && b.slice(0, index).every((part, i) => part === a[i]))
}

function manifestIdentity(info) {
  if (!info || info.manifestVersion !== 1 || info.liveUpdate !== true || !COMMIT.test(info.commit || '') ||
    !VERSION.test(info.version || '') || !SIGNATURE.test(info.jsSignature || '') ||
    !SIGNATURE.test(info.coreJsSignature || '') || !Number.isSafeInteger(info.stateSchemaVersion) || info.stateSchemaVersion < 1 ||
    !Number.isFinite(Date.parse(info.builtAt)) || !['auto', 'safe', 'breaking'].includes(info.update?.kind) ||
    !plainObject(info.css) || !plainObject(info.modules)) return null
  const css = sortedEntries(info.css)
  if (css.length > MAX_STYLES || css.some(([key, url]) => !key || key.length > 512 || typeof url !== 'string' || !CSS_ASSET.test(url))) return null
  const modules = sortedEntries(info.modules)
  // Initial foundation allows no executable module change, even if a future
  // module is marked hot-swappable in single-player.
  if (modules.length > 1 || modules.some(([key, entry]) => key !== 'update-notice' ||
      !MODULE_SIGNATURE.test(entry?.signature || '') || !JS_ASSET.test(entry?.url || ''))) return null
  return {
    commit: info.commit,
    version: info.version,
    builtAt: info.builtAt,
    schema: info.stateSchemaVersion,
    js: info.jsSignature,
    core: info.coreJsSignature,
    css,
    modules: modules.map(([key, entry]) => [key, entry.signature, entry.url])
  }
}

async function sha256(value) {
  const buffer = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('')
}

// Both inputs are obtained independently from this browser's running build
// and trusted same-origin deployment; never pass a manifest supplied by a peer.
export async function planMultiplayerPresentationUpdate(previous, next, { digest = sha256 } = {}) {
  const before = manifestIdentity(previous)
  const after = manifestIdentity(next)
  if (!before || !after || next.update.kind === 'breaking' || before.commit === after.commit ||
      Date.parse(after.builtAt) <= Date.parse(before.builtAt) || versionIsOlder(before.version, after.version) ||
      before.schema !== after.schema || before.js !== after.js || before.core !== after.core ||
      JSON.stringify(before.modules) !== JSON.stringify(after.modules) ||
      JSON.stringify(before.css.map(([key]) => key)) !== JSON.stringify(after.css.map(([key]) => key))) return null
  const nextCss = new Map(after.css)
  const changes = new Map()
  for (const [key, oldPath] of before.css) {
    const newPath = nextCss.get(key)
    if (newPath !== oldPath) {
      if (changes.has(oldPath) && changes.get(oldPath) !== newPath) return null
      changes.set(oldPath, newPath)
    }
  }
  // A shared physical stylesheet cannot be changed for only some of its keys.
  if (before.css.some(([key, oldPath]) => changes.has(oldPath) && changes.get(oldPath) !== nextCss.get(key))) return null
  try {
    const proof = await digest(JSON.stringify([PROTOCOL, before, after]))
    if (!SHA.test(proof)) return null
    return Object.freeze({ proof, from: before.commit, to: after.commit, changes: Object.freeze([...changes].map(entry => Object.freeze(entry))) })
  } catch {
    // WebCrypto may be unavailable on an insecure origin. Defer, never use a
    // weak or peer-provided digest in its place.
    return null
  }
}

function message(type, id, proof) {
  return Object.freeze({ protocol: PROTOCOL, type, id, proof })
}

function validRoundMessage(payload, id, proof) {
  return plainObject(payload) && Object.keys(payload).length === 4 && payload.protocol === PROTOCOL &&
    payload.id === id && ID.test(id) && payload.proof === proof && SHA.test(proof) && typeof payload.type === 'string'
}

const terminal = phase => ['deferred', 'complete', 'recovery-required'].includes(phase)
const activeStatus = phase => !terminal(phase)

// The host roster consists of the exact approved transport session objects,
// not party IDs from a message. The caller must observe joins/disconnects and
// checkRoster before each phase; replacing a session is a roster change.
export function createPresentationUpdateHost(plan, roster, { id, now = Date.now, timeoutMs = 60000 } = {}) {
  const peers = new Map(roster.map(peer => [peer, 'offered']))
  if (!plan || !SHA.test(plan.proof || '') || !ID.test(id || '') || roster.length < 1 || roster.length > MAX_PEERS || peers.size !== roster.length ||
      roster.some(peer => !peer || typeof peer !== 'object') || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('Invalid presentation update round')
  }
  let phase = 'offered'
  let local = 'offered'
  const deadline = now() + timeoutMs
  let rollback = false
  const packet = type => message(type, id, plan.proof)
  function abort() {
    if (terminal(phase)) return null
    if (phase === 'decided') {
      phase = 'recovery-required'
      return null
    }
    rollback = ['committing', 'installed'].includes(local)
    phase = 'deferred'
    return packet('abort')
  }
  function checkRoster(current) {
    if (!activeStatus(phase)) return false
    if (now() >= deadline || current.length !== peers.size || new Set(current).size !== peers.size || current.some(peer => !peers.has(peer))) {
      abort()
      return false
    }
    return true
  }
  function receive(peer, payload) {
    if (!activeStatus(phase) || !peers.has(peer) || !validRoundMessage(payload, id, plan.proof)) return false
    if (now() >= deadline) { abort(); return false }
    if (payload.type === 'reject' && ['offered', 'committing', 'decided'].includes(phase)) { abort(); return true }
    if (payload.type === 'ready' && phase === 'offered' && peers.get(peer) === 'offered') {
      peers.set(peer, 'ready')
      return true
    }
    if (payload.type === 'installed' && phase === 'committing' && peers.get(peer) === 'ready') {
      peers.set(peer, 'installed')
      return true
    }
    if (payload.type === 'finalized' && phase === 'decided' && peers.get(peer) === 'installed') {
      peers.set(peer, 'finalized')
      return true
    }
    return false
  }
  return {
    offer: () => packet('offer'),
    checkRoster,
    receive,
    abort,
    markLocalReady() {
      if (phase !== 'offered' || now() >= deadline) return false
      local = 'ready'
      return true
    },
    beginCommit(current) {
      if (!checkRoster(current) || phase !== 'offered' || local !== 'ready' || [...peers.values()].some(value => value !== 'ready')) return null
      phase = 'committing'
      local = 'committing'
      return packet('commit')
    },
    markLocalInstalled() {
      if (phase !== 'committing' || local !== 'committing' || now() >= deadline) return false
      local = 'installed'
      return true
    },
    finalize(current) {
      if (!checkRoster(current) || phase !== 'committing' || local !== 'installed' || [...peers.values()].some(value => value !== 'installed')) return null
      phase = 'decided'
      return packet('finalize')
    },
    markLocalFinalized() {
      if (phase !== 'decided' || local !== 'installed' || now() >= deadline) return false
      local = 'finalized'
      return true
    },
    // The adapter must keep simulation paused until all finalization receipts
    // and its own authoritative state/version checks are complete.
    release(current) {
      if (!checkRoster(current) || phase !== 'decided' || local !== 'finalized' || [...peers.values()].some(value => value !== 'finalized')) return null
      phase = 'complete'
      return packet('release')
    },
    // When a timeout or changed roster deferred the round, the integration can
    // send the same abort packet to surviving approved sessions.
    deferredPacket: () => phase === 'deferred' ? packet('abort') : null,
    status: () => ({ phase, local, rollback })
  }
}

// The integration must accept an offer only from the current authenticated
// host transport, and must require the user's explicit consent before ready().
export function createPresentationUpdateParticipant(plan, offer, { now = Date.now, timeoutMs = 60000 } = {}) {
  if (!plan || !validRoundMessage(offer, offer?.id, plan.proof) || offer.type !== 'offer' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return null
  let phase = 'offered'
  let rollback = false
  const deadline = now() + timeoutMs
  const packet = type => message(type, offer.id, plan.proof)
  function defer() {
    if (terminal(phase)) return null
    if (['finalizing', 'finalized'].includes(phase)) {
      phase = 'recovery-required'
      return packet('reject')
    }
    rollback = ['committing', 'installed'].includes(phase)
    phase = 'deferred'
    return packet('reject')
  }
  function expire() {
    if (activeStatus(phase) && now() >= deadline) defer()
    return terminal(phase)
  }
  return {
    ready() {
      if (expire() || phase !== 'offered') return null
      phase = 'ready'
      return packet('ready')
    },
    receive(payload) {
      if (expire() || terminal(phase) || !validRoundMessage(payload, offer.id, plan.proof)) return false
      if (payload.type === 'abort') { defer(); return true }
      if (payload.type === 'commit' && phase === 'ready') { phase = 'committing'; return true }
      if (payload.type === 'finalize' && phase === 'installed') { phase = 'finalizing'; return true }
      if (payload.type === 'release' && phase === 'finalized') { phase = 'complete'; return true }
      return false
    },
    installed() {
      if (expire() || phase !== 'committing') return null
      phase = 'installed'
      return packet('installed')
    },
    finalized() {
      if (expire() || phase !== 'finalizing') return null
      phase = 'finalized'
      return packet('finalized')
    },
    defer,
    expire,
    status: () => ({ phase, rollback })
  }
}

// Stage only the independently planned immutable same-origin stylesheet paths.
// Retain the old links until all peers' installation receipts are resolved, so
// rollback restores existing resources without another network request.
export async function prepareMultiplayerPresentationStyles(doc, plan, { timeoutMs = 10000 } = {}) {
  if (!plan || !SHA.test(plan.proof || '') || !Array.isArray(plan.changes) || plan.changes.length > MAX_STYLES ||
      !Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid presentation styles plan')
  const origin = new URL(doc.location.href).origin
  if (origin === 'null' || origin !== new URL(doc.baseURI).origin) throw new Error('Stylesheets require the document origin')
  const links = Array.from(doc.querySelectorAll('link[rel="stylesheet"]'))
  const staged = []
  const originals = new Set()
  const setMedia = (link, media) => {
    if (media === null) link.removeAttribute('media')
    else link.setAttribute('media', media)
  }
  function restore() {
    for (const { old, fresh, media } of staged) {
      setMedia(old, media)
      fresh.remove()
    }
  }
  let phase = 'staging'
  try {
    // Reject partial application when the changed stylesheet is lazy-loaded,
    // missing, duplicated, or no longer the active registered link.
    for (const entry of plan.changes) {
      if (!Array.isArray(entry) || entry.length !== 2 || !entry.every(path => typeof path === 'string' && CSS_ASSET.test(path)) || entry[0] === entry[1]) throw new Error('Invalid stylesheet paths')
      const [oldPath, newPath] = entry
      const matches = links.filter(link => {
        const url = new URL(link.href, doc.baseURI)
        return url.origin === origin && !url.search && !url.hash && url.pathname === oldPath
      })
      if (matches.length !== 1 || originals.has(matches[0])) throw new Error('Stylesheet is not uniquely active')
      const old = matches[0]
      originals.add(old)
      const fresh = doc.createElement('link')
      fresh.rel = 'stylesheet'
      fresh.media = 'not all'
      fresh.href = newPath
      if (old.crossOrigin != null) fresh.crossOrigin = old.crossOrigin
      if (old.referrerPolicy) fresh.referrerPolicy = old.referrerPolicy
      const item = { old, fresh, media: old.getAttribute('media'), disabled: old.disabled, href: old.href }
      staged.push(item)
    }
    const results = await Promise.all(staged.map(({ old, fresh }) => new Promise(resolve => {
      const finish = loaded => {
        clearTimeout(timer)
        fresh.removeEventListener('load', onLoad)
        fresh.removeEventListener('error', onError)
        resolve(loaded)
      }
      const onLoad = () => finish(true)
      const onError = () => finish(false)
      fresh.addEventListener('load', onLoad, { once: true })
      fresh.addEventListener('error', onError, { once: true })
      const timer = setTimeout(onError, timeoutMs)
      old.after(fresh)
    })))
    if (results.some(loaded => !loaded)) throw new Error('A stylesheet failed to stage')
    phase = 'ready'
  } catch (error) {
    // Staging did not modify old links. Discard new links without overwriting
    // any concurrent unrelated changes to the originals.
    staged.forEach(({ fresh }) => fresh.remove())
    throw error
  }
  return {
    status: () => phase,
    install() {
      if (phase !== 'ready') throw new Error('Styles are not ready for installation')
      if (staged.some(({ old, fresh, href, media, disabled }) => !old.isConnected || !fresh.isConnected || old.href !== href ||
        old.getAttribute('media') !== media || old.disabled !== disabled)) {
        staged.forEach(({ fresh }) => fresh.remove())
        phase = 'rolled-back'
        throw new Error('Active styles changed before installation')
      }
      try {
        for (const { old, fresh, media, disabled } of staged) {
          fresh.disabled = disabled
          setMedia(fresh, media)
          setMedia(old, 'not all')
        }
        phase = 'installed'
      } catch (error) {
        restore()
        phase = 'rolled-back'
        throw error
      }
    },
    rollback() {
      if (phase === 'installed') restore()
      else if (phase === 'ready') staged.forEach(({ fresh }) => fresh.remove())
      else return false
      phase = 'rolled-back'
      return true
    },
    finalize() {
      if (phase !== 'installed') return false
      staged.forEach(({ old }) => old.remove())
      phase = 'finalized'
      return true
    }
  }
}

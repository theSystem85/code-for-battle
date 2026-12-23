import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

// FEAT-ad5a2cdb7e87491ca337bc8b618381fd: prospective resumable-session
// protocol. It does not read or write legacy invite/signalling records.
// A stable public locator is not a credential. Capabilities are 256-bit,
// stored server-side as digests, and scoped to one owner or one guest seat.
export const RESUME_ROUTE = '/signalling/resume/v1'
const DAY = 24 * 60 * 60 * 1000
const SESSION_TTL = 30 * DAY
const CLAIM_TTL = 15 * 60 * 1000
const MAX_SDP_BYTES = 48 * 1024
const MAX_CANDIDATE_BYTES = 2 * 1024
const MAX_CANDIDATES = 32
const MAX_REQUEST_BYTES = 64 * 1024
const CAP_PATTERN = /^[a-f0-9]{64}$/
const LOCATOR_PATTERN = /^[a-f0-9]{48}$/
const CONNECTION_PATTERN = /^[a-f0-9]{32}$/
const WORLD_PATTERN = /^[a-f0-9]{64}$/
const PARTY_PATTERN = /^player[1-4]$/
const token = bytes => randomBytes(bytes).toString('hex')
const digest = value => createHash('sha256').update(value).digest('hex')
const valid = (pattern, value) => typeof value === 'string' && pattern.test(value)
const equalsDigest = (stored, value) => valid(CAP_PATTERN, value) && valid(CAP_PATTERN, stored) && timingSafeEqual(Buffer.from(stored, 'hex'), Buffer.from(digest(value), 'hex'))
const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }
const respond = (status, data) => new Response(JSON.stringify(data), { status, headers })
const bad = () => respond(400, { error: 'invalid-request' })
const unauthorized = () => respond(401, { error: 'unauthorized' })
const conflict = () => respond(409, { error: 'state-conflict' })
const unavailable = () => respond(503, { error: 'storage-unavailable' })
const asKey = locator => `resume:v1:${locator}`
const candidateKey = value => digest(value)

function boundedString(value, max) {
  return typeof value === 'string' && value.length > 0 && Buffer.byteLength(value, 'utf8') <= max
}

function validSdp(value, expectedType) {
  if (!boundedString(value, MAX_SDP_BYTES)) return false
  try {
    const parsed = JSON.parse(value)
    return parsed?.type === expectedType && boundedString(parsed.sdp, MAX_SDP_BYTES)
  } catch { return false }
}

function validCandidate(value) {
  if (!boundedString(value, MAX_CANDIDATE_BYTES)) return false
  try {
    const parsed = JSON.parse(value)
    return typeof parsed?.candidate === 'string' && parsed.candidate.length > 0
  } catch { return false }
}

function freshSeat(partyId, now) {
  const claim = token(32)
  return { claim, record: { partyId, claimDigest: digest(claim), claimExpiresAt: now + CLAIM_TTL, guestDigest: null, released: false, peer: null, ready: false } }
}

function seatView(seat) {
  return { partyId: seat.partyId, claimed: Boolean(seat.guestDigest), released: seat.released, ready: seat.ready, peer: seat.peer ? {
    connectionId: seat.peer.connectionId, offer: seat.peer.offer, alias: seat.peer.alias, answer: seat.peer.answer, revision: seat.peer.revision,
    candidates: seat.peer.candidates.map(({ origin, candidate }) => ({ origin, candidate }))
  } : null }
}

function publicState(record, role, partyId) {
  return {
    locator: record.locator, generation: record.generation, revision: record.lifecycleRevision, world: record.world, state: record.state,
    hostReady: record.hostReady, expiresAt: record.expiresAt, hostParty: record.hostParty,
    seats: record.seats.filter(seat => role === 'owner' || seat.partyId === partyId).map(seatView)
  }
}

function ownerOf(record, capability) { return equalsDigest(record.ownerDigest, capability) }
function guestOf(record, partyId, capability) {
  const seat = record.seats.find(item => item.partyId === partyId)
  return seat && !seat.released && equalsDigest(seat.guestDigest, capability) ? seat : null
}

const fields = {
  create: ['action', 'hostParty', 'partyIds', 'world'],
  claim: ['action', 'locator', 'partyId'],
  poll: ['action', 'locator', 'partyId'],
  begin: ['action', 'locator', 'generation', 'world'],
  offer: ['action', 'locator', 'generation', 'partyId', 'connectionId', 'revision', 'offer', 'alias'],
  answer: ['action', 'locator', 'generation', 'partyId', 'connectionId', 'revision', 'answer'],
  candidate: ['action', 'locator', 'generation', 'partyId', 'connectionId', 'revision', 'candidate'],
  ready: ['action', 'locator', 'generation', 'partyId', 'connectionId', 'world'],
  hostReady: ['action', 'locator', 'generation', 'world'],
  start: ['action', 'locator', 'generation'],
  leave: ['action', 'locator', 'generation', 'partyId', 'connectionId'],
  disconnect: ['action', 'locator', 'generation', 'partyId', 'connectionId'],
  release: ['action', 'locator', 'generation', 'partyId'],
  reissue: ['action', 'locator', 'generation', 'partyId'],
  revoke: ['action', 'locator', 'generation']
}

async function create(store, body, now) {
  const { hostParty, partyIds, world } = body
  if (!valid(PARTY_PATTERN, hostParty) || !Array.isArray(partyIds) || partyIds.length < 1 || partyIds.length > 3 || new Set(partyIds).size !== partyIds.length || partyIds.some(party => !valid(PARTY_PATTERN, party) || party === hostParty) || !valid(WORLD_PATTERN, world)) return bad()
  if (store.allowCreate && !(await store.allowCreate())) return respond(429, { error: 'creation-rate-limited' })
  const locator = token(24)
  const ownerCapability = token(32)
  const seats = partyIds.map(party => freshSeat(party, now))
  const record = { version: 1, locator, hostParty, ownerDigest: digest(ownerCapability), expiresAt: now + SESSION_TTL, generation: 1, lifecycleRevision: 1, world, state: 'waiting', hostReady: false, revoked: false, seats: seats.map(seat => seat.record) }
  const result = await store.setJSON(asKey(locator), record, { onlyIfNew: true })
  if (result?.modified !== true || !result.etag) return unavailable()
  return respond(201, { locator, ownerCapability, generation: 1, expiresAt: record.expiresAt, invitations: seats.map(({ claim, record }) => ({ partyId: record.partyId, claim, expiresAt: record.claimExpiresAt })) })
}

function reduce(record, body, capability, now) {
  const owner = ownerOf(record, capability)
  const guest = guestOf(record, body.partyId, capability)
  const seat = record.seats.find(item => item.partyId === body.partyId)
  if (body.action === 'claim') {
    if (!seat || seat.released || seat.guestDigest || seat.claimExpiresAt <= now || !equalsDigest(seat.claimDigest, capability)) return { response: unauthorized() }
    const guestCapability = token(32)
    seat.guestDigest = digest(guestCapability)
    seat.claimDigest = null
    seat.claimExpiresAt = null
    return { change: true, data: { locator: record.locator, partyId: seat.partyId, guestCapability, generation: record.generation, expiresAt: record.expiresAt } }
  }
  if (!owner && !guest) return { response: unauthorized() }
  if (body.action === 'poll') return { response: respond(200, publicState(record, owner ? 'owner' : 'guest', body.partyId)) }
  if (!Number.isSafeInteger(body.generation) || body.generation !== record.generation) return { response: conflict() }
  const ownerAction = ['begin', 'answer', 'hostReady', 'start', 'release', 'reissue', 'revoke', 'disconnect'].includes(body.action)
  const guestAction = ['offer', 'ready', 'leave'].includes(body.action)
  if ((ownerAction && !owner) || (guestAction && !guest)) return { response: unauthorized() }
  const result = () => ({ change: true, data: publicState(record, owner ? 'owner' : 'guest', body.partyId) })
  switch (body.action) {
    case 'begin':
      if (!valid(WORLD_PATTERN, body.world) || record.generation >= Number.MAX_SAFE_INTEGER) return { response: bad() }
      record.generation++
      record.world = body.world
      record.state = 'waiting'
      record.hostReady = false
      for (const item of record.seats) { item.peer = null; item.ready = false }
      return result()
    case 'offer':
      if (record.state !== 'waiting' || !valid(CONNECTION_PATTERN, body.connectionId) || !Number.isSafeInteger(body.revision) || body.revision < 1 || !validSdp(body.offer, 'offer')) return { response: bad() }
      if (guest.peer?.connectionId === body.connectionId && body.revision <= guest.peer.revision) return { response: conflict() }
      if (body.alias !== undefined && (typeof body.alias !== 'string' || body.alias.length > 80 || /[\u0000-\u001f\u007f]/.test(body.alias))) return { response: bad() }
      guest.peer = { connectionId: body.connectionId, revision: body.revision, offer: body.offer, alias: body.alias?.trim() || guest.partyId, answer: null, candidates: [] }
      guest.ready = false
      return result()
    case 'answer':
      if (record.state !== 'waiting' || !seat || seat.released || !seat.peer || seat.peer.connectionId !== body.connectionId || seat.peer.revision !== body.revision || !validSdp(body.answer, 'answer')) return { response: conflict() }
      seat.peer.answer = body.answer
      return result()
    case 'candidate': {
      if (record.state !== 'waiting' || !seat || seat.released || !seat.peer || seat.peer.connectionId !== body.connectionId || seat.peer.revision !== body.revision || !validCandidate(body.candidate)) return { response: conflict() }
      if (!owner && guest !== seat) return { response: unauthorized() }
      const origin = owner ? 'host' : 'peer'
      const key = candidateKey(body.candidate)
      if (seat.peer.candidates.some(item => item.origin === origin && item.key === key)) return { response: respond(200, publicState(record, owner ? 'owner' : 'guest', body.partyId)) }
      if (seat.peer.candidates.filter(item => item.origin === origin).length >= MAX_CANDIDATES) return { response: conflict() }
      seat.peer.candidates.push({ origin, candidate: body.candidate, key })
      return result()
    }
    case 'ready':
      if (record.state !== 'waiting' || body.world !== record.world || !guest.peer?.answer || guest.peer.connectionId !== body.connectionId) return { response: conflict() }
      guest.ready = true
      return result()
    case 'hostReady':
      if (record.state !== 'waiting' || body.world !== record.world) return { response: conflict() }
      record.hostReady = true
      return result()
    case 'start':
      if (record.state !== 'waiting' || !record.hostReady || record.seats.some(item => !item.released && !item.ready)) return { response: conflict() }
      record.state = 'running'
      return result()
    case 'leave':
      if (!guest.peer || guest.peer.connectionId !== body.connectionId) return { response: conflict() }
      guest.peer = null
      guest.ready = false
      record.state = 'waiting'
      record.hostReady = false
      return result()
    case 'disconnect':
      if (!seat?.peer || seat.peer.connectionId !== body.connectionId) return { response: conflict() }
      seat.peer = null
      seat.ready = false
      record.state = 'waiting'
      record.hostReady = false
      return result()
    case 'release':
      if (record.state !== 'waiting' || !seat || seat.released) return { response: conflict() }
      Object.assign(seat, { released: true, claimDigest: null, claimExpiresAt: null, guestDigest: null, peer: null, ready: false })
      return result()
    case 'reissue': {
      // Explicit owner action invalidates the previous claimant before issuing a new one.
      if (record.state !== 'waiting' || !seat) return { response: conflict() }
      const replacement = freshSeat(seat.partyId, now)
      Object.assign(seat, replacement.record)
      return { change: true, data: { locator: record.locator, partyId: seat.partyId, claim: replacement.claim, expiresAt: seat.claimExpiresAt } }
    }
    case 'revoke':
      record.revoked = true
      record.ownerDigest = null
      record.hostReady = false
      record.world = null
      record.seats = []
      record.state = 'revoked'
      return { change: true, data: { revoked: true } }
    default: return { response: bad() }
  }
}

export async function handleResumableSessionRequest(request, store, now = Date.now()) {
  try {
    if (request.method !== 'POST') return respond(405, { error: 'method-not-allowed' })
    const origin = request.headers.get('Origin')
    if (origin && origin !== new URL(request.url).origin) return unauthorized()
    if (!store?.getWithMetadata || !store?.setJSON) return unavailable()
    if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) return bad()
    if (Number(request.headers.get('Content-Length') || 0) > MAX_REQUEST_BYTES) return bad()
    const raw = await request.text()
    if (Buffer.byteLength(raw, 'utf8') > MAX_REQUEST_BYTES) return bad()
    let body
    try { body = JSON.parse(raw) } catch { return bad() }
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.action !== 'string' || !Object.hasOwn(fields, body.action) || Object.keys(body).some(key => !fields[body.action].includes(key))) return bad()
    if (body.action === 'create') return await create(store, body, now)
    if (!valid(LOCATOR_PATTERN, body.locator)) return bad()
    const authorization = request.headers.get('Authorization') || ''
    const capability = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
    if (!valid(CAP_PATTERN, capability)) return unauthorized()
    const key = asKey(body.locator)
    // All operations, including claim/reissue/revoke, use one compare-and-swap
    // record so concurrent requests cannot restore replaced grants or lose updates.
    for (let attempt = 0; attempt < 4; attempt++) {
      const saved = await store.getWithMetadata(key, { type: 'json', consistency: 'strong' })
      if (saved?.data && !saved.etag) return unavailable()
      if (!saved?.data || saved.data.version !== 1 || saved.data.locator !== body.locator || saved.data.revoked || saved.data.expiresAt <= now) return unauthorized()
      const record = structuredClone(saved.data)
      const outcome = reduce(record, body, capability, now)
      if (outcome.response) return outcome.response
      if (!outcome.change) return conflict()
      record.lifecycleRevision = (record.lifecycleRevision || 0) + 1
      if (Object.hasOwn(outcome.data || {}, 'revision')) outcome.data.revision = record.lifecycleRevision
      const result = await store.setJSON(key, record, { onlyIfMatch: saved.etag })
      if (result?.modified === true) return result.etag ? respond(200, outcome.data) : unavailable()
    }
    return conflict()
  } catch {
    // Do not log request content, capabilities, SDP, or raw storage errors.
    return unavailable()
  }
}

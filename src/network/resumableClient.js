// Prospective authenticated UI/transport client. Stable public invitation
// locators never authorize calls. Claim capabilities are one-use; durable
// credentials live only in the prospective private browser vault.
const LOCATOR = /^[a-f0-9]{48}$/
const CAPABILITY = /^[a-f0-9]{64}$/
const PARTY = /^player[1-4]$/
const WORLD = /^[a-f0-9]{64}$/
const valid = (pattern, value) => typeof value === 'string' && pattern.test(value)
const route = '/api/signalling/resume/v1'

export async function savedWorldFingerprint(serializedSave, crypto = globalThis.crypto) {
  if (typeof serializedSave !== 'string' || !crypto?.subtle) throw new Error('Secure saved-world fingerprint unavailable')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serializedSave)))
  return [...hash].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

// The fragment is a one-time initial handoff (not sent to the web server).
// Return visits use the same locator with an already authorized local vault.
export function resumableInviteUrl(origin, locator, partyId, claim = null) {
  if (!valid(LOCATOR, locator) || !valid(PARTY, partyId) || (claim !== null && !valid(CAPABILITY, claim))) throw new Error('Invalid invitation')
  const url = new URL('/', origin)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) throw new Error('Secure transport required for resumable invitations')
  url.searchParams.set('resume', locator)
  url.searchParams.set('party', partyId)
  if (claim !== null) url.hash = new URLSearchParams({ claim }).toString()
  return url.href
}

export function parseResumableInvite(href) {
  try {
    const url = new URL(href)
    const locator = url.searchParams.get('resume')
    const partyId = url.searchParams.get('party')
    const claim = new URLSearchParams(url.hash.slice(1)).get('claim')
    if (!valid(LOCATOR, locator) || !valid(PARTY, partyId) || (claim !== null && !valid(CAPABILITY, claim))) return null
    return { locator, partyId, claim }
  } catch { return null }
}

export function createResumableClient({ vault, fetchImpl = globalThis.fetch, secureContext = globalThis.isSecureContext, origin = globalThis.location?.origin } = {}) {
  if (!vault || typeof fetchImpl !== 'function' || secureContext !== true) throw new Error('Secure private resumable sessions unavailable')
  async function send(body, capability = null) {
    if (capability !== null && !valid(CAPABILITY, capability)) throw new Error('Invalid private capability')
    const response = await fetchImpl(route, { method: 'POST', cache: 'no-store', credentials: 'same-origin', referrerPolicy: 'no-referrer', redirect: 'error', headers: {
      'Content-Type': 'application/json', ...(capability === null ? {} : { Authorization: `Bearer ${capability}` })
    }, body: JSON.stringify(body) })
    if (!response.ok) throw new Error(`Resumable session request failed (${response.status})`)
    return response.json()
  }
  async function credential(locator, role, partyId) {
    const result = await vault.getCredential(locator, role, partyId)
    if (!result) throw new Error('This browser has no current authorization for the saved multiplayer session')
    return result
  }
  const call = async(binding, action, fields = {}) => {
    const grant = await credential(binding.locator, binding.role, binding.partyId)
    return send({ ...fields, action, locator: grant.locator, ...(grant.role === 'guest' ? { partyId: grant.partyId } : {}) }, grant.capability)
  }
  return {
    async create(hostParty, partyIds, world) {
      if (!valid(PARTY, hostParty) || !valid(WORLD, world)) throw new Error('Invalid host session')
      const result = await send({ action: 'create', hostParty, partyIds, world })
      const { locator, ownerCapability, expiresAt, generation, invitations } = result
      try { await vault.putCredential({ locator, role: 'owner', partyId: hostParty, capability: ownerCapability, expiresAt }) }
      catch {
        // Do not hand out invitations if their owner credential could not be saved.
        try { await send({ action: 'revoke', locator, generation }, ownerCapability) } catch { /* server expiry still bounds the orphaned record */ }
        throw new Error('Could not protect owner authorization')
      }
      return { binding: { locator, role: 'owner', partyId: hostParty }, generation, invitations: invitations.map(invitation => ({ partyId: invitation.partyId, url: resumableInviteUrl(origin, locator, invitation.partyId, invitation.claim), expiresAt: invitation.expiresAt })) }
    },
    async claim(invitation) {
      const { locator, partyId, claim } = invitation || {}
      if (!valid(LOCATOR, locator) || !valid(PARTY, partyId) || !valid(CAPABILITY, claim)) throw new Error('A new host-approved claim is required')
      const result = await send({ action: 'claim', locator, partyId }, claim)
      if (result.locator !== locator || result.partyId !== partyId) throw new Error('Invitation does not match the authorized seat')
      await vault.putCredential({ locator, role: 'guest', partyId, capability: result.guestCapability, expiresAt: result.expiresAt })
      return { locator, role: 'guest', partyId }
    },
    async existingGuest(locator, partyId) {
      const binding = { locator, role: 'guest', partyId }
      await call(binding, 'poll') // revoked/expired capability cannot silently reconnect
      return binding
    },
    async poll(binding) { return call(binding, 'poll') },
    async beginSaved(saveKey, saveTime, saveHash) {
      const saved = await vault.readSaveBinding(saveKey, saveTime, saveHash)
      if (!saved) throw new Error('No matching owner-authorized saved session; create a fresh invitation instead')
      const binding = { locator: saved.locator, role: 'owner', partyId: saved.hostParty }
      const status = await call(binding, 'poll')
      const next = await call(binding, 'begin', { generation: status.generation, world: saved.world })
      return { binding, status: next }
    },
    async guestOffer(binding, generation, connectionId, revision, offer, alias) { return call(binding, 'offer', { generation, connectionId, revision, offer, ...(alias === undefined ? {} : { alias }) }) },
    async hostAnswer(binding, generation, partyId, connectionId, revision, answer) { return call(binding, 'answer', { generation, partyId, connectionId, revision, answer }) },
    async candidate(binding, generation, partyId, connectionId, revision, candidate) { return call(binding, 'candidate', { generation, partyId, connectionId, revision, candidate }) },
    async guestReady(binding, generation, connectionId, world) { return call(binding, 'ready', { generation, connectionId, world }) },
    async hostReady(binding, generation, world) { return call(binding, 'hostReady', { generation, world }) },
    async start(binding, generation) { return call(binding, 'start', { generation }) },
    async leave(binding, generation, connectionId) { return call(binding, 'leave', { generation, connectionId }) },
    async disconnect(binding, generation, partyId, connectionId) { return call(binding, 'disconnect', { generation, partyId, connectionId }) },
    async release(binding, generation, partyId) { return call(binding, 'release', { generation, partyId }) },
    async reissue(binding, generation, partyId) {
      const result = await call(binding, 'reissue', { generation, partyId })
      return { partyId, url: resumableInviteUrl(origin, binding.locator, partyId, result.claim), expiresAt: result.expiresAt }
    },
    async revoke(binding, generation) {
      await call(binding, 'revoke', { generation })
      await vault.removeCredential(binding.locator, binding.role, binding.partyId)
    }
  }
}

// FEAT-5b52d56964764a528e7786591b3ebace. A scoped transport adapter for the
// authorized, currently running resumable session, not legacy invite bearers.
// Not installed by the live runtime. A durable, authoritative decision service
// must recheck the same identity at its transactional boundary before activation.
const ID = /^[a-f0-9]{32}$/
const HASH = /^[a-f0-9]{64}$/
const LOCATOR = /^[a-f0-9]{48}$/
const PARTY = /^player[1-4]$/
const HOST_TYPES = new Set(['offer', 'commit', 'finalize', 'release', 'abort'])
const GUEST_TYPES = new Set(['ready', 'installed', 'finalized', 'reject'])
const positive = value => Number.isSafeInteger(value) && value > 0
const isPacket = (payload, types) => payload && typeof payload === 'object' && !Array.isArray(payload) &&
  Object.keys(payload).length === 4 && payload.protocol === 1 && types.has(payload.type) &&
  typeof payload.id === 'string' && ID.test(payload.id) && typeof payload.proof === 'string' && HASH.test(payload.proof)

export function createPresentationTransport({ enabled = false, role, binding, generation, world,
  pollAuthorizedStatus, currentEndpoints, authorizeBoundary, onMessage } = {}) {
  // Default off; integration must explicitly supply the authenticated authority
  // and a durable current-generation transaction guard, never a peer assertion.
  if (enabled !== true || !['owner', 'guest'].includes(role) || binding?.role !== role ||
    !LOCATOR.test(binding?.locator || '') || !PARTY.test(binding?.partyId || '') || !positive(generation) ||
    !HASH.test(world || '') || [pollAuthorizedStatus, currentEndpoints, authorizeBoundary, onMessage].some(value => typeof value !== 'function')) return null
  const locator = binding.locator
  const partyId = binding.partyId
  const outgoing = role === 'owner' ? HOST_TYPES : GUEST_TYPES
  const incoming = role === 'owner' ? GUEST_TYPES : HOST_TYPES
  let closed = false
  let greatestRevision = 0

  const activeEndpoints = () => {
    const endpoints = currentEndpoints()
    if (!Array.isArray(endpoints) || endpoints.length < 1 || endpoints.length > 3) return null
    if (role === 'guest' && endpoints.length !== 1) return null
    if (endpoints.some(endpoint => !endpoint) || new Set(endpoints.map(endpoint => endpoint.partyId)).size !== endpoints.length ||
      new Set(endpoints.map(endpoint => endpoint.connectionId)).size !== endpoints.length) return null
    for (const endpoint of endpoints) {
      // Exact channel object returned by approved current runtime; no
      // payload-provided seat or public session identifier is an authority.
      if (!endpoint?.session || !endpoint.channel || endpoint.session.dataChannel !== endpoint.channel ||
        endpoint.channel.readyState !== 'open' || !ID.test(endpoint.connectionId || '') ||
        !positive(endpoint.connectionRevision) || !PARTY.test(endpoint.partyId || '')) return null
      if (role === 'guest' && endpoint.partyId !== partyId) return null
      if (role === 'owner' && endpoint.partyId === partyId) return null
    }
    return endpoints.map(({ session, channel, partyId, connectionId, connectionRevision }) => ({ session, channel, partyId, connectionId, connectionRevision }))
  }
  const matches = (left, right) => left?.session === right?.session && left?.channel === right?.channel &&
    left?.partyId === right?.partyId && left?.connectionId === right?.connectionId && left?.connectionRevision === right?.connectionRevision

  async function allowed(session, channel, packet, direction) {
    if (closed || !isPacket(packet, direction === 'out' ? outgoing : incoming)) return null
    // Freeze a copy before awaiting I/O. No extra fields or secret can travel.
    const wire = Object.freeze({ protocol: 1, type: packet.type, id: packet.id, proof: packet.proof })
    try {
      const before = activeEndpoints()
      const endpoint = before?.find(item => item.session === session && item.channel === channel)
      if (!endpoint) return null
      const status = await pollAuthorizedStatus()
      if (closed || status?.locator !== locator || status?.world !== world || status?.generation !== generation ||
        !positive(status.revision) || status.revision < greatestRevision || status.state !== 'running' ||
        status.hostReady !== true || !Array.isArray(status.seats)) return null
      greatestRevision = status.revision
      if (role === 'owner' && status.hostParty !== partyId) return null
      if (role === 'guest' && (!PARTY.test(status.hostParty || '') || status.hostParty === partyId || status.seats.length !== 1)) return null
      const statusRevision = status.revision
      if (status.seats.some(seat => !seat)) return null
      const seats = status.seats.filter(seat => !seat.released)
      if (seats.length !== before.length || new Set(seats.map(seat => seat.partyId)).size !== seats.length || seats.some(seat => !seat.claimed || !seat.ready || !seat.peer?.answer ||
        !before.some(item => item.partyId === seat.partyId && seat.peer.connectionId === item.connectionId && seat.peer.revision === item.connectionRevision))) return null
      // Validate the entire roster's exact references again after every await.
      const unchanged = () => {
        if (closed || greatestRevision !== statusRevision) return false
        const current = activeEndpoints()
        return current?.length === before.length && before.every(old => current.some(now => matches(old, now)))
      }
      if (!unchanged()) return null
      // Only public transaction and connection identity metadata is provided to
      // the trusted local decision service, never private vault credentials.
      if (await authorizeBoundary(Object.freeze({ locator, world, generation, statusRevision,
        role, partyId: endpoint.partyId, connectionId: endpoint.connectionId,
        connectionRevision: endpoint.connectionRevision, direction, packet: wire })) !== true || !unchanged()) return null
      return { wire, unchanged }
    } catch { return null }
  }
  return {
    close() { closed = true },
    async send(session, channel, payload) {
      const permit = await allowed(session, channel, payload, 'out')
      if (!permit?.unchanged() || closed || channel.readyState !== 'open') return false
      try { channel.send(JSON.stringify(permit.wire)); return true } catch { return false }
    },
    async receive(session, channel, payload) {
      const permit = await allowed(session, channel, payload, 'in')
      if (!permit?.unchanged() || closed || channel.readyState !== 'open') return false
      try { return (await onMessage(session, permit.wire)) === true } catch { return false }
    }
  }
}

// Pure preparation for a durable multiplayer resume barrier. The network
// adapter must authenticate each binding, then acknowledge the exact loaded
// world before calling ready(). This module neither authorizes a connection
// nor starts a simulation; only a verified future adapter may do that.
export function createResumeReadiness(expectedPartyIds) {
  const expected = new Set(expectedPartyIds)
  const connections = new Map()
  const readiness = new Set()
  let hostReady = false

  return {
    connected(partyId, authenticatedConnectionId) {
      if (!expected.has(partyId) || typeof authenticatedConnectionId !== 'string' || !authenticatedConnectionId) return false
      for (const [otherParty, connection] of connections) {
        if (otherParty !== partyId && connection === authenticatedConnectionId) return false
      }
      if (connections.get(partyId) !== authenticatedConnectionId) readiness.delete(partyId)
      connections.set(partyId, authenticatedConnectionId)
      return true
    },
    disconnected(partyId, authenticatedConnectionId) {
      if (!connections.has(partyId) || connections.get(partyId) !== authenticatedConnectionId) return false
      connections.delete(partyId)
      readiness.delete(partyId)
      return true
    },
    ready(partyId, authenticatedConnectionId) {
      if (!connections.has(partyId) || connections.get(partyId) !== authenticatedConnectionId) return false
      readiness.add(partyId)
      return true
    },
    setHostReady(value) { hostReady = value === true },
    // Deliberate host action only. Leaving/disconnecting never releases a seat.
    releaseSeat(partyId) {
      if (!expected.delete(partyId)) return false
      connections.delete(partyId)
      readiness.delete(partyId)
      return true
    },
    canResume() { return hostReady && [...expected].every(partyId => readiness.has(partyId)) },
    waitingFor() { return [...expected].filter(partyId => !readiness.has(partyId)) }
  }
}

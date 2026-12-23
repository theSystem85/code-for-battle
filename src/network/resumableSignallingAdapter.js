// Authenticated signalling adapter for the existing CFB WebRTC session code.
// A public transport label is never sent as a legacy raw invite token. The
// prospective runtime supplies this adapter only for an authorized binding.
const MAX_PENDING_CANDIDATES = 32
export function createResumableSignallingAdapter({ api, binding, generation, partyId = binding?.partyId, alias = null, crypto = globalThis.crypto, onStatus = () => {}, onPeerConnected = async() => {}, localOnly = false }) {
  if (!api || !binding || !Number.isSafeInteger(generation) || generation < 1 || !partyId || !crypto?.getRandomValues) throw new Error('Invalid authenticated signalling adapter')
  const owner = binding.role === 'owner'
  if (!owner && (binding.role !== 'guest' || binding.partyId !== partyId)) throw new Error('Invalid signalling seat binding')
  const peers = new Map()
  let running = false
  let latestStatus = null
  const status = async() => {
    const result = await api.poll(binding)
    if (result.generation !== generation || result.locator !== binding.locator) throw new Error('Resumable session generation changed')
    if (latestStatus && Number.isSafeInteger(result.revision) && result.revision < latestStatus.revision) return latestStatus
    latestStatus = result
    running = result.state === 'running'
    onStatus(result)
    return result
  }
  function expectPeer(peerId, revision) {
    if (typeof peerId !== 'string' || !Number.isSafeInteger(revision) || revision < 1) throw new Error('Invalid connection revision')
    let entry = peers.get(peerId)
    if (!entry || entry.revision !== revision) {
      entry = { revision, published: false, candidates: [] }
      peers.set(peerId, entry)
    }
    return entry
  }
  async function publishPending(peerId, entry) {
    entry.published = true
    for (const candidate of entry.candidates.splice(0)) await api.candidate(binding, generation, partyId, peerId, entry.revision, candidate)
  }
  return {
    isResumable: true,
    localOnly: localOnly === true,
    get isRunning() { return running },
    createPeerId() { return [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('') },
    beforeDescription(peerId, revision) { expectPeer(peerId, revision) },
    async postOffer(payload) {
      if (owner) throw new Error('Only the authorized guest can offer')
      const entry = expectPeer(payload.peerId, payload.offerRevision)
      await api.guestOffer(binding, generation, payload.peerId, entry.revision, payload.offer, payload.alias)
      await publishPending(payload.peerId, entry)
    },
    async postAnswer(payload) {
      if (!owner) throw new Error('Only the authorized host can answer')
      const entry = expectPeer(payload.peerId, payload.offerRevision)
      await api.hostAnswer(binding, generation, partyId, payload.peerId, entry.revision, payload.answer)
      await publishPending(payload.peerId, entry)
    },
    async postCandidate(payload) {
      const entry = peers.get(payload.peerId)
      if (!entry) throw new Error('Candidate has no authorized connection revision')
      if (!entry.published) {
        if (entry.candidates.length >= MAX_PENDING_CANDIDATES) throw new Error('Too many pending connection candidates')
        entry.candidates.push(payload.candidate)
        return
      }
      await api.candidate(binding, generation, partyId, payload.peerId, entry.revision, payload.candidate)
    },
    async fetchPendingSessions() {
      if (!owner) throw new Error('Host authorization required')
      const seat = (await status()).seats.find(item => item.partyId === partyId)
      if (!seat || seat.released || !seat.peer) return []
      const peer = seat.peer
      for (const id of peers.keys()) if (id !== peer.connectionId) peers.delete(id)
      expectPeer(peer.connectionId, peer.revision)
      return [{ peerId: peer.connectionId, alias: peer.alias || alias || partyId, offer: peer.offer, offerRevision: peer.revision, answer: peer.answer, candidates: peer.candidates }]
    },
    async fetchSessionStatus(_publicLabel, peerId) {
      if (owner) throw new Error('Guest authorization required')
      const seat = (await status()).seats.find(item => item.partyId === partyId)
      if (!seat?.peer || seat.peer.connectionId !== peerId) throw new Error('Resumable connection replaced or released')
      return { answer: seat.peer.answer, answerRevision: seat.peer.revision, offer: seat.peer.offer, offerRevision: seat.peer.revision, candidates: seat.peer.candidates }
    },
    async onPeerConnected(session) { if (owner) await onPeerConnected(session) },
    async onConnectionLost(peerId) {
      running = false
      if (owner) await api.disconnect(binding, generation, partyId, peerId)
      else await api.leave(binding, generation, peerId)
    }
  }
}

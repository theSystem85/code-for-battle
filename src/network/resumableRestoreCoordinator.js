import { buildResumeWorldTransfer, createResumeWorldReceiver } from './resumeWorldTransfer.js'

// Host/guest UI adapter boundary. The caller must supply the actual normal-save
// restoration/graphics preparation callbacks. No gameplay clock can start simply
// because the server accepted ICE, the save was parsed, or a peer sent a string.
function assertProof(proof, transfer) {
  const { manifest, world } = transfer
  if (!proof || proof.prepared !== true || proof.world !== world || proof.mapHash !== manifest.mapHash || proof.simulationTime !== manifest.simulationTime || proof.gameTime !== manifest.gameTime) throw new Error('Exact restored world has not been applied and prepared')
}

export function createResumableRestoreCoordinator({ api, vault, game, crypto = globalThis.crypto }) {
  if (!api || !vault || !game || !['pause', 'restoreHost', 'reserveSeats', 'connectHost', 'applyGuestWorld', 'resume', 'releaseSeat', 'leaveGuest'].every(name => typeof game[name] === 'function')) throw new Error('Exact game restore lifecycle adapter required')
  let host = null
  let guest = null
  return {
    async rememberSave(saveKey, saveTime, serializedSave, binding) {
      if (binding?.role !== 'owner') throw new Error('Only an authorized host may bind a saved match')
      const transfer = await buildResumeWorldTransfer(serializedSave, crypto)
      await vault.bindSave(saveKey, { locator: binding.locator, hostParty: binding.partyId, world: transfer.world, saveHash: transfer.manifest.saveHash, saveTime })
      return { world: transfer.world, manifest: transfer.manifest }
    },
    async restoreHost(saveKey, saveTime, serializedSave) {
      const transfer = await buildResumeWorldTransfer(serializedSave, crypto)
      const binding = await vault.readSaveBinding(saveKey, saveTime, transfer.manifest.saveHash)
      if (!binding || binding.world !== transfer.world) throw new Error('No matching owner-authorized saved world')
      game.pause()
      const restored = await api.beginSaved(saveKey, saveTime, transfer.manifest.saveHash)
      if (restored.status.world !== transfer.world || restored.status.state !== 'waiting') throw new Error('Host restore authorization does not match the saved world')
      host = { binding: restored.binding, generation: restored.status.generation, transfer, status: restored.status, ready: false }
      const proof = await game.restoreHost(serializedSave, transfer, restored.status)
      assertProof(proof, transfer)
      // Reserving is explicit and must precede starting any monitored peer.
      await game.reserveSeats(restored.status.seats.filter(seat => !seat.released))
      await game.connectHost(host.binding, host.generation, transfer)
      host.status = await api.hostReady(host.binding, host.generation, transfer.world)
      host.ready = true
      return host.status
    },
    async bindGuest(binding) {
      if (binding?.role !== 'guest') throw new Error('Authenticated guest binding required')
      game.pause()
      const status = await api.poll(binding)
      if (status.state !== 'waiting' || status.seats.length !== 1 || status.seats[0].partyId !== binding.partyId || status.seats[0].released) throw new Error('Original guest seat is not waiting for rejoin')
      guest = { binding, generation: status.generation, world: status.world, receiver: null, prepared: false, peerId: null }
      return { generation: guest.generation, world: guest.world, partyId: binding.partyId }
    },
    async acceptGuestManifest(peerId, manifest) {
      if (!guest || guest.receiver || typeof peerId !== 'string' || !peerId) throw new Error('No current authorized guest map transfer')
      guest.peerId = peerId
      guest.receiver = await createResumeWorldReceiver(guest.world, manifest, crypto)
    },
    acceptGuestChunk(peerId, chunk) {
      if (!guest?.receiver || guest.peerId !== peerId) throw new Error('Map chunk is not from the bound host connection')
      return guest.receiver.accept(chunk)
    },
    async guestPrepared(peerId) {
      if (!guest?.receiver || guest.peerId !== peerId || guest.prepared) throw new Error('No current exact guest map transfer')
      const transfer = await guest.receiver.finish()
      const proof = await game.applyGuestWorld(transfer, { generation: guest.generation, partyId: guest.binding.partyId })
      assertProof(proof, transfer)
      const status = await api.guestReady(guest.binding, guest.generation, peerId, guest.world)
      guest.prepared = true
      return status
    },
    async pollHost() {
      if (!host) throw new Error('No restored host session')
      host.status = await api.poll(host.binding)
      if (host.status.generation !== host.generation || host.status.world !== host.transfer.world || host.status.state !== 'running') game.pause()
      return host.status
    },
    async startHost() {
      if (!host?.ready) throw new Error('Host world is not prepared')
      const status = await this.pollHost()
      if (status.generation !== host.generation || status.world !== host.transfer.world || !status.hostReady || status.seats.some(seat => !seat.released && !seat.ready)) throw new Error('Waiting for original participants')
      const started = await api.start(host.binding, host.generation)
      if (started.state !== 'running' || started.generation !== host.generation || started.world !== host.transfer.world) throw new Error('Resume authorization changed')
      game.resume()
      return started
    },
    async releaseHostSeat(partyId, confirmed) {
      if (!host || confirmed !== true) throw new Error('Explicit host opt-out required')
      game.pause()
      await api.release(host.binding, host.generation, partyId)
      await game.releaseSeat(partyId)
      // Explicitly continuing without a disconnected seat is a host decision.
      // Other reservations still need readiness, and no new world is loaded.
      return api.hostReady(host.binding, host.generation, host.transfer.world)
    },
    async leaveGuest(confirmed, peerId = guest?.peerId) {
      if (!guest || confirmed !== true) throw new Error('Explicit guest leave required')
      game.pause()
      try { if (peerId) await api.leave(guest.binding, guest.generation, peerId) }
      finally { await game.leaveGuest(); guest = null }
    }
  }
}

import { gameState } from '../gameState.js'
import { createResumableVault } from './resumableVault.js'
import { createResumableClient } from './resumableClient.js'
import { buildResumeWorldTransfer } from './resumeWorldTransfer.js'
import { createResumableRestoreCoordinator } from './resumableRestoreCoordinator.js'
import { createResumableSignallingAdapter } from './resumableSignallingAdapter.js'
import { setResumableHostProof } from './resumableContext.js'
import { decodeSaveObject } from '../saveFormat.js'
import { showNotification } from '../ui/notifications.js'

// Disabled unless both the prospective frontend build and server are explicitly
// enabled by the operator. Existing multiplayer remains entirely legacy.
export function resumableFeatureEnabled() { return import.meta.env?.VITE_CFB_RESUMABLE_MULTIPLAYER === '1' }
function localOnly() { return import.meta.env?.VITE_CFB_RESUMABLE_LOCAL_ONLY === '1' }
let host = null
let guest = null
let services = null
let pendingBinding = null

function requireServices() {
  if (!resumableFeatureEnabled()) throw new Error('Resumable multiplayer is not enabled')
  if (!services) {
    const vault = createResumableVault()
    services = { vault, api: createResumableClient({ vault }) }
  }
  return services
}
function pause() {
  gameState.gamePaused = true
  const icon = document.getElementById('pauseBtn')?.querySelector('.play-pause-icon')
  if (icon) icon.textContent = '▶'
}
function resume() {
  gameState.gamePaused = false
  const icon = document.getElementById('pauseBtn')?.querySelector('.play-pause-icon')
  if (icon) icon.textContent = '⏸'
  void import('../productionQueue.js').then(({ productionQueue }) => productionQueue.resumeProductionAfterUnpause())
  window.gameInstance?.gameLoop?.resumeFromPause?.()
}
function notifyView() { document.dispatchEvent(new CustomEvent('cfb-resumable-status')) }
export function isResumableHostActive() { return Boolean(host) }
export function isResumableGuestActive() { return Boolean(guest) }
export function resumableHostView() { return host ? { status: host.status, coordinator: host.coordinator, invitations: host.invitations } : null }
export function updateResumableHostStatus(status) { if (host && status) { host.status = status; notifyView() } }
export function clearResumableRuntimeForFreshLoad() { host = null; guest = null; setResumableHostProof(null) }
export async function reissueResumableHostSeat(partyId) {
  if (!host) throw new Error('No authorized host session')
  pause()
  const replacement = await services.api.reissue(host.binding, host.generation, partyId)
  host.invitations = [...host.invitations.filter(invite => invite.partyId !== partyId), replacement]
  host.status = await services.api.poll(host.binding)
  notifyView()
  return replacement
}

async function sendMap(session, transfer, generation) {
  const channel = session.dataChannel
  if (!channel || channel.readyState !== 'open') throw new Error('Guest data channel is not open')
  const deadline = Date.now() + 60000
  const send = async(payload) => {
    if (Date.now() >= deadline) throw new Error('Guest map transfer timed out')
    while (channel.bufferedAmount > 192 * 1024) {
      if (Date.now() >= deadline || channel.readyState !== 'open') throw new Error('Guest map transfer interrupted')
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    if (channel.readyState !== 'open') throw new Error('Guest map transfer closed')
    channel.send(JSON.stringify(payload))
  }
  await send({ type: 'resumable-world-manifest', generation, world: transfer.world, manifest: transfer.manifest })
  for (let index = 0; index < transfer.manifest.chunks; index++) await send({ type: 'resumable-world-chunk', generation, world: transfer.world, ...transfer.getChunk(index) })
}

function lifecycle() {
  return {
    pause, resume,
    async restoreHost(serialized, transfer, status) {
      const { restoreAuthorizedMultiplayerHost } = await import('../saveGame.js')
      return restoreAuthorizedMultiplayerHost(serialized, transfer, status)
    },
    async reserveSeats(seats) {
      if (seats.some(reservation => gameState.partyStates?.find(seat => seat.partyId === reservation.partyId)?.aiActive !== false)) throw new Error('Original human seat could not be reserved')
    },
    async connectHost(binding, generation, transfer) {
      const { watchHostInvite } = await import('./webrtcSession.js')
      host.binding = binding
      host.generation = generation
      host.transfer = transfer
      host.status = await services.api.poll(binding)
      setResumableHostProof({ world: transfer.world, mapHash: transfer.manifest.mapHash, generation })
      for (const seat of host.status.seats.filter(item => !item.released)) {
        const signalling = createResumableSignallingAdapter({ api: services.api, binding, generation, partyId: seat.partyId, localOnly: localOnly(), onStatus: status => {
          if (host?.generation !== status.generation || host.binding?.locator !== status.locator) return
          const previous = host.status
          if (previous?.generation === status.generation && Number.isSafeInteger(status.revision) && status.revision < previous.revision) return
          host.status = status
          const seatKey = current => JSON.stringify([current?.state, current?.hostReady, current?.seats.map(({ partyId, claimed, ready, released }) => [partyId, claimed, ready, released])])
          if (seatKey(previous) !== seatKey(status)) notifyView()
        }, onPeerConnected: session => sendMap(session, transfer, generation) })
        watchHostInvite({ partyId: seat.partyId, inviteToken: `resume:${binding.locator}:${seat.partyId}`, signalling })
      }
      notifyView()
    },
    async applyGuestWorld(verified, info) {
      if (!guest || guest.generation !== info.generation || !guest.snapshot) throw new Error('Matching paused snapshot not available')
      // Only the existing authenticated host command path applies the snapshot.
      guest.applySnapshot(guest.snapshot)
      const { waitForClientMapPreparation } = await import('./stateSync.js')
      await waitForClientMapPreparation()
      const { prepareAuthorizedMultiplayerGuestMap } = await import('../saveGame.js')
      return prepareAuthorizedMultiplayerGuestMap(verified, guest.snapshot.payload)
    },
    async releaseSeat(partyId) {
      const { stopHostInvite } = await import('./webrtcSession.js')
      const { markPartyControlledByAi } = await import('./multiplayerStore.js')
      stopHostInvite(partyId)
      markPartyControlledByAi(partyId)
    },
    async leaveGuest() {
      const { getActiveRemoteConnection } = await import('./remoteConnection.js')
      await getActiveRemoteConnection()?.stop()
      guest = null
      notifyView()
    }
  }
}

export async function beginResumableHostFromSave(saveKey, serializedSave, partyIds = null) {
  const { api, vault } = requireServices()
  if (gameState.multiplayerSession?.localRole === 'client' || (!host && gameState.multiplayerSession?.isRemote)) throw new Error('Leave the existing multiplayer session before starting a resumable match')
  const save = decodeSaveObject(serializedSave)
  const transfer = await buildResumeWorldTransfer(serializedSave)
  const source = typeof save.state === 'string' ? JSON.parse(save.state) : save.state
  let binding = await vault.readSaveBinding(saveKey, save.time, transfer.manifest.saveHash)
  if (binding && Array.isArray(partyIds) && partyIds.length) { await vault.clearSaveBinding(saveKey); binding = null }
  let invitations = []
  if (!binding) {
    if (!Array.isArray(partyIds) || !partyIds.length) throw new Error('This save has no authorized resume binding; create explicit new invitations instead')
    if (partyIds.some(party => !/^player[1-4]$/.test(party) || party === source.gameState.humanPlayer || Number(party.slice(-1)) > source.gameState.playerCount)) throw new Error('Invalid guest seats')
    pause()
    const created = await api.create(source.gameState.humanPlayer, partyIds, transfer.world)
    invitations = created.invitations
    await vault.bindSave(saveKey, { locator: created.binding.locator, hostParty: created.binding.partyId, world: transfer.world, saveHash: transfer.manifest.saveHash, saveTime: save.time })
    binding = { locator: created.binding.locator, hostParty: created.binding.partyId }
  }
  pause()
  const coordinator = createResumableRestoreCoordinator({ api, vault, game: lifecycle() })
  host = { coordinator, status: null, invitations, binding: { locator: binding.locator, role: 'owner', partyId: binding.hostParty } }
  host.status = await coordinator.restoreHost(saveKey, save.time, serializedSave)
  notifyView()
  return host.status
}

export async function startResumableHost() {
  if (!host) throw new Error('No authorized host session')
  host.status = await host.coordinator.pollHost()
  if (host.status.state === 'running' && host.status.hostReady && host.status.seats.every(seat => seat.released || seat.ready)) { resume(); return host.status }
  host.status = await host.coordinator.startHost()
  notifyView()
  return host.status
}

export function rememberActiveResumableSave(key, saveTime, serializedSave) {
  if (!host?.binding) return
  const owner = host
  pendingBinding = (pendingBinding || Promise.resolve()).then(() => owner.coordinator.rememberSave(key, saveTime, serializedSave, owner.binding)).then(() => true).catch(() => {
    showNotification('Normal save stored, but private multiplayer resume binding failed.')
    return false
  })
}
export function waitForResumableSaveBinding() { return pendingBinding || Promise.resolve(true) }
export async function invalidateResumableSaveBinding(key) {
  // Ordinary deployments have no private resume grant. In experimental mode,
  // imported/edited/deleted saves must not inherit a prior owner binding.
  if (!resumableFeatureEnabled() || !globalThis.isSecureContext || !globalThis.indexedDB) return
  await waitForResumableSaveBinding()
  await requireServices().vault.clearSaveBinding(key)
}

export async function prepareResumableGuest(invitation, applySnapshot) {
  const { api, vault } = requireServices()
  let binding
  try { binding = await api.existingGuest(invitation.locator, invitation.partyId) }
  catch { if (!invitation.claim) throw new Error('An authorized browser or new host-approved invitation is required'); binding = await api.claim(invitation) }
  const coordinator = createResumableRestoreCoordinator({ api, vault, game: lifecycle() })
  const status = await coordinator.bindGuest(binding)
  guest = { binding, coordinator, generation: status.generation, world: status.world, applySnapshot, snapshot: null, manifest: null, count: 0, queue: Promise.resolve(), prepared: false, failed: false, peerId: null }
  const scrubbed = new URL(window.location.href)
  scrubbed.hash = ''
  window.history.replaceState({}, '', scrubbed.href)
  const signalling = createResumableSignallingAdapter({ api, binding, generation: status.generation, localOnly: localOnly() })
  return { signalling, partyId: binding.partyId, label: `resume:${binding.locator}:${binding.partyId}` }
}

// Serialize receipt of bounded map chunks. Keep at most one paused authoritative
// snapshot; do not activate any world until its transfer and proof agree.
export function handleResumableGuestPayload(payload, peerId) {
  if (!guest || guest.prepared) return false
  const isSnapshot = payload?.type === 'game-command' && payload.commandType === 'game-state-snapshot'
  const isManifest = payload?.type === 'resumable-world-manifest'
  const isChunk = payload?.type === 'resumable-world-chunk'
  if (!isSnapshot && !isManifest && !isChunk) return false
  const current = guest
  current.queue = current.queue.then(async() => {
    if (guest !== current || current.failed || current.prepared) return
    if (isManifest || isChunk) {
      if (payload.generation !== current.generation || payload.world !== current.world) throw new Error('Stale restored world transfer')
      if (isManifest) {
        if (current.manifest) throw new Error('Duplicate restored world manifest')
        await current.coordinator.acceptGuestManifest(peerId, payload.manifest)
        current.manifest = payload.manifest
        current.peerId = peerId
      } else if (current.coordinator.acceptGuestChunk(peerId, payload)) current.count++
    } else {
      const proof = payload.payload?.resumeWorldProof
      if (proof?.generation !== current.generation || proof.world !== current.world || payload.payload.gamePaused !== true) return
      current.snapshot = payload
    }
    if (current.manifest && current.count === current.manifest.chunks && current.snapshot) {
      await current.coordinator.guestPrepared(current.peerId)
      current.prepared = true
      notifyView()
      showNotification('Saved world ready. Waiting for the host.')
    }
  }).catch(() => {
    current.failed = true
    pause()
    showNotification('The saved world could not be verified. Match remains paused.')
  })
  return true
}

export async function leaveResumableGuest() {
  if (!guest) return
  const { getActiveRemoteConnection } = await import('./remoteConnection.js')
  await guest.coordinator.leaveGuest(true, getActiveRemoteConnection()?.peerId)
}

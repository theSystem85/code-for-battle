// FEAT-243d554ff3144ef29ad66c5926e1091e — event-driven rematch lifecycle.
import { setRoundTransitionActive } from './roundTransitionGuard.js'
import { gameState } from '../gameState.js'
import { getActiveHostMonitor, kickPlayer } from './webrtcSession.js'
import { broadcastToAllPeers, isHost } from './commandBroadcast.js'
import { disableLockstep, initializeLockstepSession } from './lockstepSync.js'
import { createGameStateSnapshot, stopGameStateSync, startGameStateSync } from './stateSync.js'

let hostRound = null
let clientRound = null

function connectedPeers() {
  return (gameState.partyStates || []).map(p => getActiveHostMonitor(p.partyId)?.activeSession)
    .filter(s => s?.dataChannel?.readyState === 'open')
}

export function canHostProposeRound() { return isHost() && connectedPeers().length > 0 }

function setPaused(paused) {
  gameState.gamePaused = paused
  const icon = document.getElementById('pauseBtn')?.querySelector('.play-pause-icon')
  if (icon) icon.textContent = paused ? '▶' : '⏸'
}

function waitForPeers(round, phase) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      round.wake = null
      reject(new Error('A participant did not respond to the new round.'))
    }, 60000)
    round.wake = () => {
      if ([...round.peers.values()].every(value => value === phase || value === 'left')) {
        clearTimeout(timeout)
        round.wake = null
        resolve()
      }
    }
    round.wake()
  })
}

export function receiveRoundResponse(session, payload) {
  const round = hostRound
  if (!round || payload?.id !== round.id || !round.peers.has(session)) return false
  const current = round.peers.get(session)
  if (payload.type === 'round-accept' && current === 'offered') {
    round.peers.set(session, 'accepted')
  } else if (payload.type === 'round-ready' && current === 'preparing') {
    round.peers.set(session, 'ready')
  } else if (payload.type === 'round-leave' && current === 'offered') {
    // Remove the declined party cleanly rather than treating it as a reconnect.
    round.peers.set(session, 'leaving')
    void kickPlayer(session.partyId, 'You left the new round.').then(() => {
      round.peers.set(session, 'left')
      round.wake?.()
    })
    return true
  } else return false
  round.wake?.()
  return true
}

export async function runHostRoundChange(prepare) {
  if (!isHost() || hostRound) return false
  const peers = connectedPeers()
  if (!peers.length) return prepare(false)
  const before = gameState.gamePaused
  const round = { id: crypto.randomUUID?.() || String(Date.now()), peers: new Map(peers.map(peer => [peer, 'offered'])), wake: null }
  hostRound = round
  setRoundTransitionActive(true)
  let replaced = false
  setPaused(true)
  try {
    broadcastToAllPeers({ type: 'round-offer', id: round.id })
    await waitForPeers(round, 'accepted')
    stopGameStateSync()
    disableLockstep()
    replaced = true
    if (await prepare(true) === false) throw new Error('The map could not be prepared.')
    setPaused(true)
    const snapshot = createGameStateSnapshot()
    console.info('[Round] Host ready to publish new map')
    for (const [peer, decision] of round.peers) {
      if (decision === 'left') continue
      round.peers.set(peer, 'preparing')
      peer.sendHostStatus({ type: 'round-prepare', id: round.id, snapshot })
    }
    await waitForPeers(round, 'ready')
    console.info('[Round] All peers ready')
    if ([...round.peers.values()].some(decision => decision === 'ready')) initializeLockstepSession()
    broadcastToAllPeers({ type: 'round-start', id: round.id })
    setPaused(false)
    return true
  } catch (error) {
    broadcastToAllPeers({ type: 'round-cancel', id: round.id, replaced })
    setPaused(replaced || before)
    console.error('New round failed:', error)
    const { showNotification } = await import('../ui/notifications.js')
    showNotification(replaced ? 'New round remains paused: a player was not ready. Restart to retry.' : 'New round canceled: a player did not respond.')
    return false
  } finally {
    hostRound = null
    setRoundTransitionActive(false)
    if (!replaced || !gameState.gamePaused) startGameStateSync()
  }
}

function dismissPrompt() {
  document.getElementById('roundTransitionPrompt')?.remove()
}

export function clearClientRound() {
  clientRound = null
  setRoundTransitionActive(false)
  dismissPrompt()
}

export function receiveHostRound(payload, { send, prepare }) {
  if (payload.type === 'round-offer' && !clientRound && typeof payload.id === 'string') {
    clientRound = { id: payload.id, phase: 'offered' }
    setRoundTransitionActive(true)
    setPaused(true)
    const dialog = document.createElement('dialog')
    dialog.id = 'roundTransitionPrompt'
    dialog.setAttribute('aria-label', 'New multiplayer round')
    const message = document.createElement('p')
    message.textContent = 'The host wants to start a new round. Stay connected and load the new map?'
    const ok = document.createElement('button')
    ok.textContent = 'OK'
    const leave = document.createElement('button')
    leave.textContent = 'Leave'
    dialog.append(message, ok, leave)
    document.body.append(dialog)
    dialog.addEventListener('cancel', event => event.preventDefault())
    ok.addEventListener('click', () => {
      if (clientRound?.phase !== 'offered') return
      clientRound.phase = 'accepted'
      dismissPrompt()
      send({ type: 'round-accept', id: payload.id })
    })
    leave.addEventListener('click', () => {
      if (clientRound?.phase !== 'offered') return
      clientRound.phase = 'leaving'
      dismissPrompt()
      send({ type: 'round-leave', id: payload.id })
    })
    dialog.showModal()
    return true
  }
  if (!clientRound || payload.id !== clientRound.id) return false
  if (payload.type === 'round-prepare' && clientRound.phase === 'accepted') {
    const round = clientRound
    console.info('[Round] Client received new map')
    round.phase = 'preparing'
    disableLockstep()
    void prepare(payload.snapshot).then(() => {
      if (clientRound !== round) return
      round.phase = 'ready'
      send({ type: 'round-ready', id: payload.id })
    }).catch(error => console.error('Client round preparation failed:', error))
    return true
  }
  if (payload.type === 'round-start' && clientRound.phase === 'ready') {
    clearClientRound()
    setPaused(false)
    return true
  }
  if (payload.type === 'round-cancel') {
    clearClientRound()
    return true
  }
  return false
}

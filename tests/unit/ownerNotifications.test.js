import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOwnerNotificationReceiver, OWNER_NOTIFICATION_TYPE, registerOwnerNotificationTransport, relayOwnerHarvesterWarning, relayOwnerNotification, sendOwnerNotificationToMonitor } from '../../src/network/ownerNotifications.js'
import { showNotification } from '../../src/ui/notifications.js'
import { toggleNotificationPanel } from '../../src/ui/notificationHistory.js'

const host = {
  humanPlayer: 'player1', multiplayerSession: { localRole: 'host', isRemote: true },
  partyStates: [{ partyId: 'player2', aiActive: false }, { partyId: 'player3', aiActive: false }, { partyId: 'player4', aiActive: true }]
}
const guest = party => ({ humanPlayer: party, multiplayerSession: { localRole: 'client', isRemote: true, status: 'connected' } })
const harvester = owner => ({ id: 'private-id', owner, type: 'harvester', x: 55, y: 66 })

afterEach(() => registerOwnerNotificationTransport(null))

describe('owner-scoped multiplayer notification transport', () => {
  it('[U09588] routes an existing civilian promotion to its recipient only and displays it once in the actual history', () => {
    const otherDisplay = vi.fn()
    const first = createOwnerNotificationReceiver('player2', guest('player2'), showNotification)
    const second = createOwnerNotificationReceiver('player3', guest('player3'), otherDisplay)
    const transmitted = []
    const monitor = { partyId: 'player2', activeSession: { partyId: 'player2', dataChannel: { readyState: 'open' }, sendHostStatus(payload) { transmitted.push({ party: 'player2', payload }); first(payload) } } }
    registerOwnerNotificationTransport((party, payload) => sendOwnerNotificationToMonitor(monitor, party, payload))
    expect(relayOwnerNotification(host, harvester('player2'), 'harvesterPromotion', 1)).toBe(true)
    expect(transmitted).toHaveLength(1)
    const { party, payload } = transmitted[0]
    expect(party).toBe('player2')
    expect(payload).toEqual({ type: OWNER_NOTIFICATION_TYPE, partyId: 'player2', kind: 'harvesterPromotion', sequence: expect.any(Number), value: 1 })
    expect(first(payload)).toBe(false)
    expect(second(payload)).toBe(false)
    expect(otherDisplay).not.toHaveBeenCalled()
    expect(relayOwnerNotification(host, harvester('player3'), 'harvesterPromotion', 1)).toBe(false)
    monitor.activeSession.dataChannel.readyState = 'closed'
    expect(relayOwnerNotification(host, harvester('player2'), 'harvesterPromotion', 2)).toBe(false)
    expect(transmitted).toHaveLength(1)
    toggleNotificationPanel(true)
    expect([...document.querySelectorAll('.notif-history__msg')].filter(row => row.textContent === 'Harvester promoted to XP level 1')).toHaveLength(1)
  })

  it('[U09589] rejects invalid source, local/AI/unknown recipient and non-authoritative contexts', () => {
    const sender = vi.fn(() => true)
    registerOwnerNotificationTransport(sender)
    expect(relayOwnerNotification(host, harvester('player1'), 'harvesterPromotion', 1)).toBe(false)
    expect(relayOwnerNotification(host, harvester('player4'), 'harvesterPromotion', 1)).toBe(false)
    expect(relayOwnerNotification(host, harvester('unknown'), 'harvesterPromotion', 1)).toBe(false)
    expect(relayOwnerNotification(guest('player2'), harvester('player3'), 'harvesterPromotion', 1)).toBe(false)
    expect(relayOwnerNotification({ ...host, replayMode: true }, harvester('player2'), 'harvesterPromotion', 1)).toBe(false)
    expect(relayOwnerNotification(host, { ...harvester('player2'), type: 'ambulance' }, 'harvesterPromotion', 1)).toBe(false)
    expect(relayOwnerNotification(host, harvester('player2'), 'harvesterPromotion', 4)).toBe(false)
    expect(relayOwnerNotification(host, harvester('player2'), 'arbitrary-notice', 1)).toBe(false)
    expect(sender).not.toHaveBeenCalled()
  })

  it('[U09590] accepts a second harmless economic notice and rejects malformed, mismatched and stale envelopes', () => {
    const display = vi.fn()
    const state = guest('player2')
    const receive = createOwnerNotificationReceiver('player2', state, display)
    const payload = { type: OWNER_NOTIFICATION_TYPE, sequence: 10, partyId: 'player2', kind: 'repairFunds', value: null }
    expect(receive({ ...payload, message: 'untrusted text' })).toBe(false)
    expect(receive({ ...payload, partyId: 'player3' })).toBe(false)
    expect(receive({ ...payload, kind: '__proto__' })).toBe(false)
    state.multiplayerSession.status = 'disconnected'
    expect(receive(payload)).toBe(false)
    state.multiplayerSession.status = 'connected'
    expect(receive(payload)).toBe(true)
    expect(receive({ ...payload, sequence: 9 })).toBe(false)
    expect(display).toHaveBeenCalledExactlyOnceWith('Repair paused: not enough money.', 3000)
  })

  it('[U09591] relays the fixed generic Harvester warning only per owner and throttles repeat UI events', () => {
    const sender = vi.fn(() => true)
    registerOwnerNotificationTransport(sender)
    const state = { ...host }
    const cooldown = 60000
    expect(relayOwnerHarvesterWarning(state, harvester('player2'), 1000, cooldown)).toBe(true)
    expect(relayOwnerHarvesterWarning(state, harvester('player2'), 1001, cooldown)).toBe(false)
    expect(relayOwnerHarvesterWarning(state, harvester('player3'), 1001, cooldown)).toBe(true)
    expect(relayOwnerHarvesterWarning(state, harvester('player1'), 1001, cooldown)).toBe(false)
    expect(relayOwnerHarvesterWarning(state, harvester('player2'), 61000, cooldown)).toBe(true)
    const display = vi.fn()
    const receiver = createOwnerNotificationReceiver('player2', guest('player2'), display)
    const payload = sender.mock.calls[0][1]
    expect(payload).toEqual({ type: OWNER_NOTIFICATION_TYPE, partyId: 'player2', kind: 'harvesterWarning', sequence: expect.any(Number), value: null })
    expect(receiver(payload)).toBe(true)
    expect(receiver(sender.mock.calls[1][1])).toBe(false)
    expect(display).toHaveBeenCalledExactlyOnceWith('Harvester is under attack!', 4500)
  })

})
